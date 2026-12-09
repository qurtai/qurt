// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  shell: { openExternal: vi.fn() },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`enc:${s}`, "utf8"),
    decryptString: (b: Buffer) => b.toString("utf8").replace(/^enc:/, ""),
  },
}));

import {
  ChatGptOAuthService,
  ChatGptSessionExpiredError,
  type LoopbackServerFactory,
} from "./chatgptOAuth";
import { SecretVault, type SafeStorageAdapter } from "./secretVault";

function createFakeSafeStorage(): SafeStorageAdapter {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc::${s}`, "utf8"),
    decryptString: (b) => b.toString("utf8").replace(/^enc::/, ""),
  };
}

function makeFakeIdToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.sig`;
}

function sha256Base64Url(input: string): string {
  return crypto
    .createHash("sha256")
    .update(input)
    .digest("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

describe("ChatGptOAuthService", () => {
  let tempDir: string;
  const issuerUrl = "https://auth.openai.test";
  let lastAuthChallenge = "";
  let refreshShouldFail = false;
  let refreshCount = 0;

  let capturedListenHost = "";
  let capturedListenPort = -1;
  let serverClosed = false;
  let activeHandler:
    | ((
        req: { url?: string },
        res: {
          writeHead: (status: number, headers?: Record<string, string>) => void;
          end: (body?: string) => void;
        },
      ) => void)
    | null = null;

  const fakeServerFactory: LoopbackServerFactory = (handler) => {
    activeHandler = handler;
    serverClosed = false;
    return {
      listen: (port, host, cb) => {
        capturedListenPort = port;
        capturedListenHost = host;
        cb();
      },
      address: () => ({ address: "127.0.0.1", family: "IPv4", port: 43210 }),
      close: (cb) => {
        serverClosed = true;
        cb?.();
      },
      on: () => {},
    };
  };

  const dispatchCallback = (url: string) => {
    let statusCode = 0;
    let body = "";
    const parsed = new URL(url);
    activeHandler?.(
      { url: `${parsed.pathname}${parsed.search}` },
      {
        writeHead: (status) => {
          statusCode = status;
        },
        end: (chunk) => {
          body += chunk ?? "";
        },
      },
    );
    return { statusCode, body };
  };

  const createMockFetch = (): typeof fetch =>
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `${issuerUrl}/.well-known/openid-configuration`) {
        return new Response(
          JSON.stringify({
            issuer: issuerUrl,
            authorization_endpoint: `${issuerUrl}/api/accounts/authorize`,
            token_endpoint: `${issuerUrl}/api/accounts/oauth/token`,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url === `${issuerUrl}/api/accounts/oauth/token`) {
        const params = new URLSearchParams(String(init?.body ?? ""));
        const grantType = params.get("grant_type");

        if (grantType === "authorization_code") {
          const verifier = params.get("code_verifier") ?? "";
          if (params.get("resource") !== "https://api.openai.com/v1") {
            return new Response(
              JSON.stringify({
                error: "invalid_request",
                error_description: "Missing resource parameter",
              }),
              {
                status: 400,
                headers: { "content-type": "application/json" },
              },
            );
          }
          if (sha256Base64Url(verifier) !== lastAuthChallenge) {
            return new Response(
              JSON.stringify({
                error: "invalid_grant",
                error_description: "PKCE verifier mismatch",
              }),
              {
                status: 400,
                headers: { "content-type": "application/json" },
              },
            );
          }
          return new Response(
            JSON.stringify({
              access_token: "test-access-token-initial-1234",
              refresh_token: "test-refresh-token-1234",
              expires_in: 3600,
              client_id: "oaiapp_issued_client_99",
              id_token: makeFakeIdToken({
                email: "alex@example.com",
                "https://api.openai.com/auth": {
                  chatgpt_plan_type: "plus",
                },
              }),
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }

        if (grantType === "refresh_token") {
          refreshCount += 1;
          if (params.get("resource") !== "https://api.openai.com/v1") {
            return new Response(
              JSON.stringify({ error: "invalid_request" }),
              { status: 400, headers: { "content-type": "application/json" } },
            );
          }
          if (refreshShouldFail) {
            return new Response(JSON.stringify({ error: "invalid_grant" }), {
              status: 401,
              headers: { "content-type": "application/json" },
            });
          }
          return new Response(
            JSON.stringify({
              access_token: `test-access-token-refreshed-${refreshCount}`,
              refresh_token: `test-refresh-token-rotated-${refreshCount}`,
              expires_in: 3600,
              client_id: params.get("client_id"),
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
      }

      return new Response("Not Found", { status: 404 });
    }) as unknown as typeof fetch;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-oauth-"));
    lastAuthChallenge = "";
    refreshShouldFail = false;
    refreshCount = 0;
    capturedListenHost = "";
    capturedListenPort = -1;
    serverClosed = false;
    activeHandler = null;
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("completes full PKCE + dynamic_agent_client loopback flow and stores encrypted session", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });

    const oauth = new ChatGptOAuthService({
      vault,
      issuerUrl,
      fetchImpl: createMockFetch(),
      serverFactory: fakeServerFactory,
      openExternalImpl: async (url) => {
        const parsed = new URL(url);
        lastAuthChallenge = parsed.searchParams.get("code_challenge") ?? "";
        const redirectUri = parsed.searchParams.get("redirect_uri")!;
        const state = parsed.searchParams.get("state")!;

        expect(capturedListenHost).toBe("127.0.0.1");
        expect(capturedListenPort).toBe(0);
        expect(parsed.searchParams.get("client_id")).toBe("dynamic_agent_client");
        expect(parsed.searchParams.get("agent_name_hint")).toBe("Qurt");
        expect(parsed.searchParams.has("ext_agent_host_id")).toBe(false);
        expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
        expect(parsed.searchParams.get("resource")).toBe("https://api.openai.com/v1");

        const cbUrl = new URL(redirectUri);
        cbUrl.searchParams.set("code", "auth-code-xyz");
        cbUrl.searchParams.set("state", state);
        cbUrl.searchParams.set("client_id", "oaiapp_issued_client_99");
        const cbRes = dispatchCallback(cbUrl.toString());
        expect(cbRes.statusCode).toBe(200);
        expect(cbRes.body).toContain("You can close this tab");
      },
    });

    const result = await oauth.signIn();
    expect(result.ok).toBe(true);
    expect(serverClosed).toBe(true);
    expect(result.status?.signedIn).toBe(true);
    expect(result.status?.accountEmail).toBe("alex@example.com");
    expect(result.status?.planLabel).toBe("ChatGPT Plus");

    const token = await oauth.getValidAccessToken();
    expect(token).toBe("test-access-token-initial-1234");
  });

  it("rejects mismatched OAuth state (CSRF protection)", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });

    const oauth = new ChatGptOAuthService({
      vault,
      issuerUrl,
      fetchImpl: createMockFetch(),
      serverFactory: fakeServerFactory,
      openExternalImpl: async (url) => {
        const parsed = new URL(url);
        const redirectUri = parsed.searchParams.get("redirect_uri")!;
        const cbUrl = new URL(redirectUri);
        cbUrl.searchParams.set("code", "auth-code-xyz");
        cbUrl.searchParams.set("state", "tampered-wrong-state");
        const cbRes = dispatchCallback(cbUrl.toString());
        expect(cbRes.statusCode).toBe(400);
      },
    });

    const result = await oauth.signIn();
    expect(result.ok).toBe(false);
    expect(result.error).toContain("state mismatch");
    expect(serverClosed).toBe(true);
    expect(oauth.getStatus().signedIn).toBe(false);
  });

  it("refreshes expiring tokens transparently and clears session on refresh failure", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });

    vault.setJsonSecret("chatgpt-oauth-session", {
      accessToken: "expired-access-token",
      refreshToken: "valid-refresh-token",
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
      clientId: "oaiapp_issued_client_99",
      accountEmail: "alex@example.com",
      planLabel: "ChatGPT Plus",
    });

    const oauth = new ChatGptOAuthService({
      vault,
      issuerUrl,
      fetchImpl: createMockFetch(),
    });
    const refreshed = await oauth.getValidAccessToken();
    expect(refreshed).toBe("test-access-token-refreshed-1");
    expect(refreshCount).toBe(1);

    vault.setJsonSecret("chatgpt-oauth-session", {
      accessToken: "expired-again",
      refreshToken: "revoked-refresh-token",
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
      clientId: "oaiapp_issued_client_99",
    });
    refreshShouldFail = true;

    await expect(oauth.getValidAccessToken()).rejects.toThrow(
      ChatGptSessionExpiredError,
    );
    expect(oauth.getStatus().signedIn).toBe(false);
  });

  it("surfaces OAuth JSON error details on HTTP 400 token exchange failure", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });

    const oauth = new ChatGptOAuthService({
      vault,
      issuerUrl,
      fetchImpl: createMockFetch(),
      serverFactory: fakeServerFactory,
      openExternalImpl: async (url) => {
        const parsed = new URL(url);
        // Deliberately store a mismatched challenge to trigger HTTP 400 invalid_grant
        lastAuthChallenge = "wrong-challenge";
        const redirectUri = parsed.searchParams.get("redirect_uri")!;
        const state = parsed.searchParams.get("state")!;
        const cbUrl = new URL(redirectUri);
        cbUrl.searchParams.set("code", "auth-code-xyz");
        cbUrl.searchParams.set("state", state);
        cbUrl.searchParams.set("issued_client_id", "oaiapp_issued_client_99");
        dispatchCallback(cbUrl.toString());
      },
    });

    const result = await oauth.signIn();
    expect(result.ok).toBe(false);
    expect(result.error).toContain("HTTP 400");
    expect(result.error).toContain("invalid_grant");
    expect(result.error).toContain("PKCE verifier mismatch");
  });

  it("persists issued client_id before token exchange and only sends ext_agent_host_id when sendHostId is enabled", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });

    const seenClientIds: string[] = [];
    const seenHostIds: (string | null)[] = [];
    let failFirstExchange = true;

    const oauth = new ChatGptOAuthService({
      vault,
      issuerUrl,
      sendHostId: true,
      fetchImpl: createMockFetch(),
      serverFactory: fakeServerFactory,
      openExternalImpl: async (url) => {
        const parsed = new URL(url);
        seenClientIds.push(parsed.searchParams.get("client_id") ?? "");
        seenHostIds.push(parsed.searchParams.get("ext_agent_host_id"));
        lastAuthChallenge = failFirstExchange
          ? "force-first-exchange-failure"
          : (parsed.searchParams.get("code_challenge") ?? "");
        failFirstExchange = false;

        const redirectUri = parsed.searchParams.get("redirect_uri")!;
        const state = parsed.searchParams.get("state")!;
        const cbUrl = new URL(redirectUri);
        cbUrl.searchParams.set("code", "auth-code-retry");
        cbUrl.searchParams.set("state", state);
        if (parsed.searchParams.get("client_id") === "dynamic_agent_client") {
          cbUrl.searchParams.set("client_id", "oaiapp_persisted_client_42");
        }
        dispatchCallback(cbUrl.toString());
      },
    });

    const first = await oauth.signIn();
    expect(first.ok).toBe(false);

    const second = await oauth.signIn();
    expect(second.ok).toBe(true);
    expect(seenClientIds).toEqual([
      "dynamic_agent_client",
      "oaiapp_persisted_client_42",
    ]);
    expect(seenHostIds[0]).toMatch(/^urn:uuid:/);
    expect(seenHostIds[1]).toBe(seenHostIds[0]);
  });
});

import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { shell } from "electron";
import log from "../logger";
import type { ChatGptAuthStatus, ChatGptSignInResult } from "../../shared/auth/types";
import type { SecretVault } from "./secretVault";

const DEFAULT_ISSUER_URL = "https://auth.openai.com";
const DEFAULT_RESOURCE = "https://api.openai.com/v1";
const DEFAULT_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "resource.invoke",
  "chatgpt.tokens.use.direct",
].join(" ");
const DEFAULT_CALLBACK_TIMEOUT_MS = 5 * 60 * 1000;
const REFRESH_LEEWAY_MS = 60 * 1000;

const SESSION_VAULT_KEY = "chatgpt-oauth-session";
const HOST_ID_VAULT_KEY = "chatgpt-host-id";
const CLIENT_ID_VAULT_KEY = "chatgpt-client-id";

interface OidcDiscoveryMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
}

interface StoredChatGptSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
  clientId: string;
  accountEmail?: string;
  planLabel?: string;
}

interface TokenEndpointResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  id_token?: string;
  client_id?: string;
  token_type?: string;
}

export class ChatGptSessionExpiredError extends Error {
  constructor(message = "Your ChatGPT session expired — sign in again.") {
    super(message);
    this.name = "ChatGptSessionExpiredError";
  }
}

export interface LoopbackServerHandle {
  listen(port: number, host: string, cb: () => void): void;
  address(): AddressInfo | string | null;
  close(cb?: () => void): void;
  on(event: "error", listener: (err: Error) => void): void;
}

export type LoopbackServerFactory = (
  handler: (
    req: Pick<http.IncomingMessage, "url">,
    res: {
      writeHead(status: number, headers?: Record<string, string>): void;
      end(body?: string): void;
    },
  ) => void,
) => LoopbackServerHandle;

export interface ChatGptOAuthOptions {
  vault: SecretVault;
  issuerUrl?: string;
  resource?: string;
  sendHostId?: boolean;
  callbackTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  openExternalImpl?: (url: string) => Promise<void> | void;
  serverFactory?: LoopbackServerFactory;
}

function randomBase64Url(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBase64Url();
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  return { verifier, challenge };
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function decodeJwtPayload(jwt?: string): Record<string, unknown> | null {
  if (!jwt) return null;
  const parts = jwt.split(".");
  if (parts.length < 2) return null;
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function extractIssuedClientId(searchParams: URLSearchParams): string | undefined {
  for (const key of [
    "client_id",
    "issued_client_id",
    "agent_client_id",
    "app_client_id",
  ]) {
    const val = searchParams.get(key)?.trim();
    if (val) return val;
  }
  for (const [key, value] of searchParams.entries()) {
    if (key === "code" || key === "state") continue;
    const trimmed = value.trim();
    if (trimmed.startsWith("oaiapp_")) {
      return trimmed;
    }
  }
  return undefined;
}

async function readOAuthErrorDetails(
  response: Response,
): Promise<{ detail: string; raw: string }> {
  try {
    const raw = (await response.text()).trim();
    if (!raw) return { detail: "", raw: "" };
    try {
      const parsed = JSON.parse(raw) as {
        error?: string | { message?: string; code?: string };
        error_description?: string;
        message?: string;
        detail?: string;
      };
      const parts: string[] = [];
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        parts.push(parsed.error.trim());
      } else if (parsed.error && typeof parsed.error === "object") {
        if (parsed.error.code) parts.push(parsed.error.code);
        if (parsed.error.message) parts.push(parsed.error.message);
      }
      if (
        typeof parsed.error_description === "string" &&
        parsed.error_description.trim()
      ) {
        parts.push(parsed.error_description.trim());
      } else if (typeof parsed.message === "string" && parsed.message.trim()) {
        parts.push(parsed.message.trim());
      } else if (typeof parsed.detail === "string" && parsed.detail.trim()) {
        parts.push(parsed.detail.trim());
      }
      if (parts.length > 0) {
        return { detail: parts.join(": "), raw };
      }
    } catch {
      // Not JSON — fall back to a short plain snippet
    }
    const snippet = raw.length > 200 ? `${raw.slice(0, 200)}...` : raw;
    return { detail: snippet, raw };
  } catch {
    return { detail: "", raw: "" };
  }
}

function extractAccountInfo(idToken?: string): {
  accountEmail?: string;
  planLabel: string;
} {
  const claims = decodeJwtPayload(idToken);
  const email =
    claims && typeof claims.email === "string" && claims.email.trim()
      ? claims.email.trim()
      : undefined;
  const authClaims = claims?.["https://api.openai.com/auth"] as
    | Record<string, unknown>
    | undefined;
  const rawPlan =
    authClaims && typeof authClaims.chatgpt_plan_type === "string"
      ? authClaims.chatgpt_plan_type
      : undefined;
  const planLabel = rawPlan
    ? `ChatGPT ${rawPlan.charAt(0).toUpperCase()}${rawPlan.slice(1)}`
    : "ChatGPT Plan";
  return { accountEmail: email, planLabel };
}

const SUCCESS_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Signed in to Qurt</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#111;color:#f5f5f5;margin:0;">
  <div style="text-align:center;max-width:420px;padding:32px;border-radius:16px;background:#1c1c1e;border:1px solid #2c2c2e;">
    <h1 style="margin:0 0 12px;font-size:20px;">You're signed in to Qurt</h1>
    <p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.5;">You can close this tab and return to Qurt.</p>
  </div>
</body>
</html>`;

const ERROR_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sign-in did not complete</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#111;color:#f5f5f5;margin:0;">
  <div style="text-align:center;max-width:420px;padding:32px;border-radius:16px;background:#1c1c1e;border:1px solid #2c2c2e;">
    <h1 style="margin:0 0 12px;font-size:20px;">Sign-in could not be completed</h1>
    <p style="margin:0;color:#a1a1aa;font-size:14px;line-height:1.5;">Please return to Qurt and try signing in again.</p>
  </div>
</body>
</html>`;

export class ChatGptOAuthService {
  private readonly vault: SecretVault;
  private readonly issuerUrl: string;
  private readonly resource: string;
  private readonly sendHostId: boolean;
  private readonly callbackTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly openExternalImpl: (url: string) => Promise<void> | void;
  private readonly serverFactory: LoopbackServerFactory;

  private discoveryCache: OidcDiscoveryMetadata | null = null;
  private refreshInFlight: Promise<string> | null = null;

  constructor(options: ChatGptOAuthOptions) {
    this.vault = options.vault;
    this.issuerUrl = (options.issuerUrl ?? DEFAULT_ISSUER_URL).replace(/\/+$/, "");
    this.resource = options.resource ?? DEFAULT_RESOURCE;
    this.sendHostId = options.sendHostId ?? false;
    this.callbackTimeoutMs =
      options.callbackTimeoutMs ?? DEFAULT_CALLBACK_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.openExternalImpl =
      options.openExternalImpl ?? ((url: string) => shell.openExternal(url));
    this.serverFactory =
      options.serverFactory ?? ((handler) => http.createServer(handler));
  }

  getStatus(): ChatGptAuthStatus {
    const session = this.vault.getJsonSecret<StoredChatGptSession>(SESSION_VAULT_KEY);
    if (!session?.accessToken) {
      return { signedIn: false };
    }
    return {
      signedIn: true,
      accountEmail: session.accountEmail,
      planLabel: session.planLabel ?? "ChatGPT Plan",
      expiresAt: session.expiresAt,
    };
  }

  signOut(): void {
    this.vault.deleteSecret(SESSION_VAULT_KEY);
  }

  async signIn(): Promise<ChatGptSignInResult> {
    try {
      if (!this.vault.isEncryptionAvailable()) {
        return {
          ok: false,
          error:
            "Secure OS credential storage is unavailable on this device, so ChatGPT sign-in cannot be stored safely.",
        };
      }

      const discovery = await this.getDiscoveryMetadata();
      const existing = this.vault.getJsonSecret<StoredChatGptSession>(SESSION_VAULT_KEY);
      const savedClientId =
        existing?.clientId || this.vault.getSecret(CLIENT_ID_VAULT_KEY) || "";
      const clientId = savedClientId || "dynamic_agent_client";
      const hostId = this.sendHostId ? this.getOrCreateHostId() : undefined;

      const state = randomBase64Url();
      const nonce = randomBase64Url();
      const { verifier, challenge } = createPkcePair();

      const callbackResult = await this.runLoopbackAuth({
        discovery,
        clientId,
        hostId,
        state,
        nonce,
        challenge,
      });

      const resolvedClientId = callbackResult.clientId || clientId;
      if (resolvedClientId && resolvedClientId !== "dynamic_agent_client") {
        // Persist issued registration before the one-time code exchange so a failed
        // or expired code does not register a duplicate app on OpenAI.
        this.vault.setSecret(CLIENT_ID_VAULT_KEY, resolvedClientId);
      }

      const includeResource =
        !callbackResult.scope ||
        callbackResult.scope.includes("resource.invoke") ||
        callbackResult.scope.includes("chatgpt.tokens.use.direct");

      let tokenPayload: TokenEndpointResponse;
      try {
        tokenPayload = await this.exchangeAuthorizationCode({
          tokenEndpoint: discovery.token_endpoint,
          code: callbackResult.code,
          redirectUri: callbackResult.redirectUri,
          codeVerifier: verifier,
          expectedChallenge: challenge,
          clientId: resolvedClientId,
          includeResource,
        });
      } catch (err) {
        if (
          savedClientId &&
          err instanceof Error &&
          err.message.includes("invalid_client")
        ) {
          this.vault.deleteSecret(CLIENT_ID_VAULT_KEY);
        }
        throw err;
      }

      const finalClientId = tokenPayload.client_id || resolvedClientId;
      if (finalClientId && finalClientId !== "dynamic_agent_client") {
        this.vault.setSecret(CLIENT_ID_VAULT_KEY, finalClientId);
      }
      const expiresInSec = tokenPayload.expires_in ?? 3600;
      const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
      const { accountEmail, planLabel } = extractAccountInfo(tokenPayload.id_token);

      const session: StoredChatGptSession = {
        accessToken: tokenPayload.access_token,
        refreshToken: tokenPayload.refresh_token,
        expiresAt,
        clientId: finalClientId,
        accountEmail,
        planLabel,
      };
      this.vault.setJsonSecret(SESSION_VAULT_KEY, session);

      return {
        ok: true,
        status: this.getStatus(),
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not complete ChatGPT sign-in.";
      log.warn("ChatGptOAuth: sign-in failed:", message);
      return { ok: false, error: message };
    }
  }

  async getValidAccessToken(): Promise<string> {
    const session = this.vault.getJsonSecret<StoredChatGptSession>(SESSION_VAULT_KEY);
    if (!session?.accessToken) {
      throw new ChatGptSessionExpiredError(
        "Sign in with ChatGPT in Settings to use ChatGPT Plan models.",
      );
    }

    const expiresAtMs = Date.parse(session.expiresAt);
    const needsRefresh =
      !Number.isFinite(expiresAtMs) || Date.now() + REFRESH_LEEWAY_MS >= expiresAtMs;

    if (!needsRefresh) {
      return session.accessToken;
    }

    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = this.refreshSession(session).finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private async refreshSession(session: StoredChatGptSession): Promise<string> {
    if (!session.refreshToken) {
      this.signOut();
      throw new ChatGptSessionExpiredError();
    }

    try {
      const discovery = await this.getDiscoveryMetadata();
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: session.refreshToken,
        client_id: session.clientId,
        resource: this.resource,
      });

      const response = await this.fetchImpl(discovery.token_endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
        },
        body: body.toString(),
      });

      if (!response.ok) {
        throw new Error(`Token refresh returned HTTP ${response.status}`);
      }

      const data = (await response.json()) as Partial<TokenEndpointResponse>;
      if (!data.access_token) {
        throw new Error("Token refresh response did not contain an access token.");
      }

      const expiresInSec = data.expires_in ?? 3600;
      const updatedInfo = data.id_token ? extractAccountInfo(data.id_token) : null;
      const updated: StoredChatGptSession = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? session.refreshToken,
        expiresAt: new Date(Date.now() + expiresInSec * 1000).toISOString(),
        clientId: data.client_id ?? session.clientId,
        accountEmail: updatedInfo?.accountEmail ?? session.accountEmail,
        planLabel: updatedInfo?.planLabel ?? session.planLabel ?? "ChatGPT Plan",
      };
      this.vault.setJsonSecret(SESSION_VAULT_KEY, updated);
      return updated.accessToken;
    } catch (err) {
      log.warn("ChatGptOAuth: refresh failed; clearing session.", err);
      this.signOut();
      throw new ChatGptSessionExpiredError();
    }
  }

  private async getDiscoveryMetadata(): Promise<OidcDiscoveryMetadata> {
    if (this.discoveryCache) return this.discoveryCache;
    const url = `${this.issuerUrl}/.well-known/openid-configuration`;
    const response = await this.fetchImpl(url, {
      headers: { accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(
        `Unable to reach OpenAI sign-in service (HTTP ${response.status}).`,
      );
    }
    const json = (await response.json()) as Partial<OidcDiscoveryMetadata>;
    if (!json.authorization_endpoint || !json.token_endpoint) {
      throw new Error("OpenAI sign-in discovery response was incomplete.");
    }
    this.discoveryCache = {
      issuer: json.issuer ?? this.issuerUrl,
      authorization_endpoint: json.authorization_endpoint,
      token_endpoint: json.token_endpoint,
    };
    log.info(
      "ChatGptOAuth: discovery loaded",
      `auth=${this.discoveryCache.authorization_endpoint}`,
      `token=${this.discoveryCache.token_endpoint}`,
    );
    return this.discoveryCache;
  }

  private getOrCreateHostId(): string {
    const existing = this.vault.getSecret(HOST_ID_VAULT_KEY);
    if (existing) return existing;
    const hostId = `urn:uuid:${crypto.randomUUID()}`;
    this.vault.setSecret(HOST_ID_VAULT_KEY, hostId);
    return hostId;
  }

  private async runLoopbackAuth(params: {
    discovery: OidcDiscoveryMetadata;
    clientId: string;
    hostId?: string;
    state: string;
    nonce: string;
    challenge: string;
  }): Promise<{
    code: string;
    redirectUri: string;
    clientId?: string;
    scope?: string;
    iss?: string;
  }> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let boundRedirectUri = "";

      const server = this.serverFactory((req, res) => {
        if (!req.url) {
          res.writeHead(400, { "content-type": "text/plain" });
          res.end("Bad request");
          return;
        }

        const parsed = new URL(req.url, "http://127.0.0.1");
        if (parsed.pathname !== "/auth/callback") {
          res.writeHead(404, { "content-type": "text/plain" });
          res.end("Not found");
          return;
        }

        const returnedState = parsed.searchParams.get("state") ?? "";
        const errorParam = parsed.searchParams.get("error");
        const errorDescription = parsed.searchParams.get("error_description");
        const code = parsed.searchParams.get("code") ?? "";
        const scope = parsed.searchParams.get("scope") ?? undefined;
        const iss = parsed.searchParams.get("iss") ?? undefined;
        const issuedClientId = extractIssuedClientId(parsed.searchParams);
        log.info(
          "ChatGptOAuth: callback received params:",
          [...parsed.searchParams.keys()].join(","),
          "issuedClientIdPresent:",
          Boolean(issuedClientId),
          "scope:",
          scope ?? "(none)",
          "iss:",
          iss ?? "(none)",
        );

        const finish = (err?: Error) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          server.close();
          if (err) reject(err);
        };

        if (!timingSafeEqualString(returnedState, params.state)) {
          res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
          res.end(ERROR_HTML);
          finish(new Error("Sign-in verification failed (state mismatch)."));
          return;
        }

        if (errorParam) {
          res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
          res.end(ERROR_HTML);
          finish(
            new Error(
              errorDescription || `Sign-in was declined (${errorParam}).`,
            ),
          );
          return;
        }

        if (!code) {
          res.writeHead(400, { "content-type": "text/html; charset=utf-8" });
          res.end(ERROR_HTML);
          finish(new Error("Sign-in response did not include an authorization code."));
          return;
        }

        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(SUCCESS_HTML);

        const address = server.address() as AddressInfo;
        const redirectUri =
          boundRedirectUri || `http://127.0.0.1:${address.port}/auth/callback`;
        if (!settled) {
          settled = true;
          if (timer) clearTimeout(timer);
          server.close();
          resolve({ code, redirectUri, clientId: issuedClientId, scope, iss });
        }
      });

      server.on("error", (err) => {
        if (!settled) {
          settled = true;
          if (timer) clearTimeout(timer);
          reject(err);
        }
      });

      server.listen(0, "127.0.0.1", () => {
        const address = server.address() as AddressInfo;
        const redirectUri = `http://127.0.0.1:${address.port}/auth/callback`;
        boundRedirectUri = redirectUri;

        const authUrl = new URL(params.discovery.authorization_endpoint);
        authUrl.search = new URLSearchParams({
          client_id: params.clientId,
          response_type: "code",
          redirect_uri: redirectUri,
          scope: DEFAULT_SCOPES,
          resource: this.resource,
          state: params.state,
          nonce: params.nonce,
          code_challenge_method: "S256",
          code_challenge: params.challenge,
        }).toString();

        if (this.sendHostId && params.hostId) {
          authUrl.searchParams.set("ext_agent_host_id", params.hostId);
        }
        if (params.clientId === "dynamic_agent_client") {
          authUrl.searchParams.set("agent_name_hint", "Qurt");
        }

        log.info(
          "ChatGptOAuth: opening browser",
          `clientIdMode=${params.clientId === "dynamic_agent_client" ? "dynamic" : "saved"}`,
          `redirectUri=${redirectUri}`,
          `authKeys=${[...authUrl.searchParams.keys()].join(",")}`,
        );

        timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            server.close();
            reject(
              new Error("ChatGPT sign-in timed out. Please try signing in again."),
            );
          }
        }, this.callbackTimeoutMs);

        Promise.resolve(this.openExternalImpl(authUrl.toString())).catch((err) => {
          if (!settled) {
            settled = true;
            if (timer) clearTimeout(timer);
            server.close();
            reject(err);
          }
        });
      });
    });
  }

  private async exchangeAuthorizationCode(params: {
    tokenEndpoint: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    expectedChallenge: string;
    clientId: string;
    includeResource: boolean;
  }): Promise<TokenEndpointResponse> {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: params.clientId,
      code: params.code,
      code_verifier: params.codeVerifier,
      redirect_uri: params.redirectUri,
    });
    if (params.includeResource) {
      body.set("resource", this.resource);
    }

    const pkceMatches =
      crypto
        .createHash("sha256")
        .update(params.codeVerifier)
        .digest("base64url") === params.expectedChallenge;

    log.info(
      "ChatGptOAuth: exchanging code",
      `endpoint=${params.tokenEndpoint}`,
      `clientId=${params.clientId}`,
      `redirectUri=${params.redirectUri}`,
      `includeResource=${params.includeResource}`,
      `pkceOk=${pkceMatches}`,
    );

    const response = await this.fetchImpl(params.tokenEndpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: body.toString(),
      redirect: "error",
    });

    if (!response.ok) {
      const requestId = response.headers.get("x-request-id") ?? "(none)";
      const { detail, raw } = await readOAuthErrorDetails(response);
      log.warn(
        "ChatGptOAuth: token exchange failed",
        `HTTP ${response.status}`,
        `requestId=${requestId}`,
        `clientId=${params.clientId}`,
        `raw=${raw || "(empty)"}`,
      );
      throw new Error(
        detail
          ? `Could not exchange ChatGPT sign-in code (HTTP ${response.status}): ${detail}`
          : `Could not exchange ChatGPT sign-in code (HTTP ${response.status}).`,
      );
    }

    const json = (await response.json()) as Partial<TokenEndpointResponse>;
    if (!json.access_token) {
      throw new Error("OpenAI sign-in did not return an access token.");
    }
    return json as TokenEndpointResponse;
  }
}

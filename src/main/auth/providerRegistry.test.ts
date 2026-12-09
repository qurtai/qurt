// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

import { ChatGptOAuthService } from "./chatgptOAuth";
import { LocalDiscoveryService } from "./localDiscovery";
import { ProviderRegistry } from "./providerRegistry";
import { SecretVault, type SafeStorageAdapter } from "./secretVault";

function createFakeSafeStorage(): SafeStorageAdapter {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc::${s}`, "utf8"),
    decryptString: (b) => b.toString("utf8").replace(/^enc::/, ""),
  };
}

function createMemoryStore() {
  const data = new Map<string, unknown>();
  return {
    get: (k: string, def?: unknown) => (data.has(k) ? data.get(k) : def),
    set: (k: string, v: unknown) => data.set(k, v),
  };
}

describe("ProviderRegistry", () => {
  let tempDir: string;
  let vault: SecretVault;
  let chatgptOAuth: ChatGptOAuthService;
  let localDiscovery: LocalDiscoveryService;
  let registry: ProviderRegistry;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-registry-"));
    vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });
    chatgptOAuth = new ChatGptOAuthService({ vault });
    localDiscovery = new LocalDiscoveryService({
      store: createMemoryStore(),
      vault,
    });
    registry = new ProviderRegistry({ vault, chatgptOAuth, localDiscovery });
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("wires native web search for openai, openai-chatgpt, anthropic, google, and xai", async () => {
    vault.setSecret("openai", "test-openai-key-12345678");
    vault.setSecret("anthropic", "test-anthropic-key-12345678");
    vault.setSecret("google", "test-google-key-12345678");
    vault.setSecret("xai", "test-xai-key-12345678");
    vault.setJsonSecret("chatgpt-oauth-session", {
      accessToken: "oauth-token-valid-1234",
      refreshToken: "oauth-refresh-1234",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      clientId: "oaiapp_test",
      accountEmail: "dev@example.com",
      planLabel: "ChatGPT Plus",
    });

    const openaiChatGpt = await registry.resolveModel({
      providerId: "openai-chatgpt",
      modelId: "gpt-5.4-medium",
    });
    expect(openaiChatGpt.hasNativeWebSearch).toBe(true);
    expect(openaiChatGpt.nativeTools.web_search).toBeDefined();
    expect(openaiChatGpt.billingKind).toBe("subscription");
    expect(openaiChatGpt.billingLabel).toBe("ChatGPT Plus");
    expect(openaiChatGpt.providerOptions?.openai?.store).toBe(false);

    const openai = await registry.resolveModel({
      providerId: "openai",
      modelId: "gpt-5.4-medium",
    });
    expect(openai.hasNativeWebSearch).toBe(true);
    expect(openai.nativeTools.web_search).toBeDefined();
    expect(openai.billingKind).toBe("api-key");

    const anthropic = await registry.resolveModel({
      providerId: "anthropic",
      modelId: "claude-sonnet-4-6-thinking",
    });
    expect(anthropic.hasNativeWebSearch).toBe(true);
    expect(anthropic.nativeTools.web_search).toBeDefined();
    expect(anthropic.providerOptions?.anthropic).toBeDefined();

    const google = await registry.resolveModel({
      providerId: "google",
      modelId: "gemini-3.1-pro-preview-high",
    });
    expect(google.hasNativeWebSearch).toBe(true);
    expect(google.nativeTools.google_search).toBeDefined();

    const xai = await registry.resolveModel({
      providerId: "xai",
      modelId: "grok-4-1-fast-reasoning-high",
    });
    expect(xai.hasNativeWebSearch).toBe(true);
    expect(xai.nativeTools.web_search).toBeDefined();
  });

  it("disables native web search for local, openrouter, and moonshotai so local fallback engages", async () => {
    vault.setSecret("moonshotai", "test-moonshot-key-12345678");
    vault.setSecret("openrouter", "test-openrouter-key-12345678");
    localDiscovery.saveEndpoint({
      id: "ollama-1",
      name: "Ollama",
      kind: "ollama",
      baseUrl: "http://127.0.0.1:11434/v1",
      enabled: true,
    });

    const moonshot = await registry.resolveModel({
      providerId: "moonshotai",
      modelId: "kimi-k2.5",
    });
    expect(moonshot.hasNativeWebSearch).toBe(false);
    expect(Object.keys(moonshot.nativeTools)).toEqual([]);

    const openrouter = await registry.resolveModel({
      providerId: "openrouter",
      modelId: "openai/gpt-5.4",
    });
    expect(openrouter.hasNativeWebSearch).toBe(false);

    const local = await registry.resolveModel({
      providerId: "local",
      modelId: "llama3.2",
      endpointId: "ollama-1",
    });
    expect(local.hasNativeWebSearch).toBe(false);
    expect(local.billingKind).toBe("local");
    expect(local.recommendedHarnessMode).toBe("guided");
  });

  it("never exposes raw secrets in getAuthStatus()", () => {
    vault.setSecret("openai", "secret-openai-value-9999");
    const status = registry.getAuthStatus();
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("secret-openai-value-9999");
    expect(status.apiKeyProviders.openai).toEqual({
      configured: true,
      keyHint: "...9999",
    });
  });

  it("throws a clear error when a BYOK key is missing", async () => {
    await expect(
      registry.resolveModel({
        providerId: "anthropic",
        modelId: "claude-sonnet-4-6-non-thinking",
      }),
    ).rejects.toThrow("Anthropic API key is not configured");
  });
});

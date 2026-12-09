// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`enc:${s}`, "utf8"),
    decryptString: (b: Buffer) => b.toString("utf8").replace(/^enc:/, ""),
  },
}));

import { LocalDiscoveryService } from "./localDiscovery";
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

describe("LocalDiscoveryService", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-local-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("discovers Ollama models via /api/tags and caches them on the endpoint", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe("http://127.0.0.1:11434/api/tags");
      return new Response(
        JSON.stringify({
          models: [{ name: "qwen2.5-coder:7b" }, { name: "llama3.2:latest" }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const service = new LocalDiscoveryService({
      store: createMemoryStore(),
      vault,
      fetchImpl: fetchMock,
    });

    const ep = service.saveEndpoint({
      id: "ollama-local",
      name: "Ollama",
      kind: "ollama",
      baseUrl: "http://127.0.0.1:11434/v1",
      enabled: true,
    });

    const result = await service.discoverModels(ep.id);
    expect(result.error).toBeUndefined();
    expect(result.models).toEqual([
      { id: "qwen2.5-coder:7b", displayName: "qwen2.5-coder:7b" },
      { id: "llama3.2:latest", displayName: "llama3.2:latest" },
    ]);
    expect(service.getEndpoint(ep.id)?.discoveredModels).toHaveLength(2);
  });

  it("discovers OpenAI-compatible models via /v1/models with optional encrypted bearer key", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });
    let capturedAuth: string | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("http://127.0.0.1:1234/v1/models");
      capturedAuth = (init?.headers as Record<string, string>)?.authorization;
      return new Response(
        JSON.stringify({
          data: [{ id: "deepseek-r1-distill-qwen-14b" }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const service = new LocalDiscoveryService({
      store: createMemoryStore(),
      vault,
      fetchImpl: fetchMock,
    });

    const ep = service.saveEndpoint({
      id: "lmstudio-local",
      name: "LM Studio",
      kind: "lmstudio",
      baseUrl: "http://127.0.0.1:1234/v1",
      apiKey: "local-bearer-token-1234",
      enabled: true,
    });
    expect(ep.hasApiKey).toBe(true);

    const result = await service.discoverModels(ep.id);
    expect(result.error).toBeUndefined();
    expect(result.models).toEqual([
      {
        id: "deepseek-r1-distill-qwen-14b",
        displayName: "deepseek-r1-distill-qwen-14b",
      },
    ]);
    expect(capturedAuth).toBe("Bearer local-bearer-token-1234");
  });

  it("returns a calm user-facing error for unreachable local servers", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });
    const service = new LocalDiscoveryService({
      store: createMemoryStore(),
      vault,
      fetchImpl: vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")),
    });

    const ep = service.saveEndpoint({
      id: "ollama-down",
      name: "Ollama",
      kind: "ollama",
      baseUrl: "http://127.0.0.1:11434/v1",
      enabled: true,
    });

    const result = await service.discoverModels(ep.id);
    expect(result.models).toEqual([]);
    expect(result.error).toContain("Couldn't reach Ollama at 127.0.0.1:11434");
  });

  it("handles malformed JSON responses cleanly", async () => {
    const vault = new SecretVault({
      vaultPath: path.join(tempDir, "vault.json"),
      safeStorageAdapter: createFakeSafeStorage(),
    });
    const service = new LocalDiscoveryService({
      store: createMemoryStore(),
      vault,
      fetchImpl: vi.fn().mockResolvedValue(
        new Response("{not json", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ) as unknown as typeof fetch,
    });

    const ep = service.saveEndpoint({
      id: "bad-json",
      name: "Custom",
      kind: "openai-compatible",
      baseUrl: "http://127.0.0.1:8080/v1",
      enabled: true,
    });

    const result = await service.discoverModels(ep.id);
    expect(result.models).toEqual([]);
    expect(result.error).toContain("unexpected model list format");
  });
});

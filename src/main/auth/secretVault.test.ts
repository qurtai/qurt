// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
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

import {
  EncryptionUnavailableError,
  formatKeyHint,
  SecretVault,
  type SafeStorageAdapter,
} from "./secretVault";

function createFakeSafeStorage(available = true): SafeStorageAdapter {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) =>
      Buffer.from(
        Buffer.from(`sealed::${plain}`, "utf8").toString("hex"),
        "utf8",
      ),
    decryptString: (buf) => {
      const decoded = Buffer.from(buf.toString("utf8"), "hex").toString("utf8");
      if (!decoded.startsWith("sealed::")) {
        throw new Error("corrupt ciphertext");
      }
      return decoded.slice("sealed::".length);
    },
  };
}

describe("SecretVault", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-vault-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("encrypts secrets at rest and decrypts them cleanly", () => {
    const vaultPath = path.join(tempDir, "secret-vault.json");
    const vault = new SecretVault({
      vaultPath,
      safeStorageAdapter: createFakeSafeStorage(true),
    });

    const sampleSecret = "test-openai-secret-9988774f9a";
    vault.setSecret("openai", sampleSecret);

    const onDisk = fs.readFileSync(vaultPath, "utf8");
    expect(onDisk).not.toContain(sampleSecret);
    expect(vault.getSecret("openai")).toBe(sampleSecret);

    // Reload from disk in a fresh instance
    const reloaded = new SecretVault({
      vaultPath,
      safeStorageAdapter: createFakeSafeStorage(true),
    });
    expect(reloaded.getSecret("openai")).toBe(sampleSecret);
    expect(reloaded.getSecretStatus("openai")).toEqual({
      configured: true,
      keyHint: "...4f9a",
    });
  });

  it("masks key hints to last 4 characters and omits short secrets", () => {
    expect(formatKeyHint("abcdef1234")).toBe("...1234");
    expect(formatKeyHint("short")).toBeUndefined();
  });

  it("refuses unencrypted persistence when safeStorage is unavailable", () => {
    const vaultPath = path.join(tempDir, "secret-vault.json");
    const vault = new SecretVault({
      vaultPath,
      safeStorageAdapter: createFakeSafeStorage(false),
    });

    expect(vault.isEncryptionAvailable()).toBe(false);
    expect(() => vault.setSecret("openai", "test-secret-12345678")).toThrow(
      EncryptionUnavailableError,
    );
    expect(fs.existsSync(vaultPath)).toBe(false);
  });

  it("migrates legacy plaintext apiKeys from electron-store and wipes plaintext field", () => {
    const vaultPath = path.join(tempDir, "secret-vault.json");
    const vault = new SecretVault({
      vaultPath,
      safeStorageAdapter: createFakeSafeStorage(true),
    });

    const backing = new Map<string, unknown>([
      [
        "apiKeys",
        {
          openai: "legacy-openai-key-1111aaaa",
          anthropic: "legacy-anthropic-key-2222bbbb",
          "search-brave": "obsolete-search-key-3333cccc",
          google: "",
        },
      ],
    ]);

    const result = vault.migrateLegacyPlaintextKeys({
      get: (k) => backing.get(k),
      delete: (k) => backing.delete(k),
    });

    expect(result).toEqual({ migratedCount: 2, wiped: true });
    expect(backing.has("apiKeys")).toBe(false);
    expect(vault.getSecret("openai")).toBe("legacy-openai-key-1111aaaa");
    expect(vault.getSecret("anthropic")).toBe("legacy-anthropic-key-2222bbbb");
    expect(vault.getSecret("search-brave")).toBeNull();
  });

  it("does not wipe legacy keys if encryption is unavailable", () => {
    const vaultPath = path.join(tempDir, "secret-vault.json");
    const vault = new SecretVault({
      vaultPath,
      safeStorageAdapter: createFakeSafeStorage(false),
    });

    const backing = new Map<string, unknown>([
      ["apiKeys", { openai: "legacy-openai-key-1111aaaa" }],
    ]);

    const result = vault.migrateLegacyPlaintextKeys({
      get: (k) => backing.get(k),
      delete: (k) => backing.delete(k),
    });

    expect(result).toEqual({
      migratedCount: 0,
      wiped: false,
      skippedReason: "encryption-unavailable",
    });
    expect(backing.has("apiKeys")).toBe(true);
  });

  it("recovers cleanly from a corrupt vault file", () => {
    const vaultPath = path.join(tempDir, "secret-vault.json");
    fs.writeFileSync(vaultPath, "{not valid json", "utf8");
    const vault = new SecretVault({
      vaultPath,
      safeStorageAdapter: createFakeSafeStorage(true),
    });

    expect(vault.getSecret("openai")).toBeNull();
    vault.setSecret("openai", "recovered-secret-5555dddd");
    expect(vault.getSecret("openai")).toBe("recovered-secret-5555dddd");
  });
});

import fs from "node:fs";
import path from "node:path";
import { app, safeStorage } from "electron";
import log from "../logger";
import { API_KEY_PROVIDER_IDS } from "../../shared/auth/types";

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface LegacyKeyStoreAdapter {
  get(key: string, defaultValue?: unknown): unknown;
  delete(key: string): void;
}

export class EncryptionUnavailableError extends Error {
  constructor() {
    super(
      "Secure OS credential storage is unavailable on this device. Keys cannot be saved unencrypted.",
    );
    this.name = "EncryptionUnavailableError";
  }
}

interface VaultFilePayload {
  version: 1;
  entries: Record<string, string>;
}

const VALID_MIGRATION_KEYS = new Set<string>(API_KEY_PROVIDER_IDS);

export function formatKeyHint(secret: string): string | undefined {
  const trimmed = secret.trim();
  if (trimmed.length < 8) return undefined;
  return `...${trimmed.slice(-4)}`;
}

export class SecretVault {
  private readonly vaultPath: string;
  private readonly cryptoAdapter: SafeStorageAdapter;
  private cache: Record<string, string> | null = null;

  constructor(options?: {
    vaultPath?: string;
    safeStorageAdapter?: SafeStorageAdapter;
  }) {
    this.vaultPath =
      options?.vaultPath ?? path.join(app.getPath("userData"), "secret-vault.json");
    this.cryptoAdapter = options?.safeStorageAdapter ?? safeStorage;
  }

  isEncryptionAvailable(): boolean {
    try {
      return this.cryptoAdapter.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  setSecret(key: string, plainText: string): void {
    const trimmedKey = key.trim();
    const trimmedVal = plainText.trim();
    if (!trimmedKey) {
      throw new Error("Secret key name cannot be empty.");
    }
    if (!trimmedVal) {
      this.deleteSecret(trimmedKey);
      return;
    }
    if (!this.isEncryptionAvailable()) {
      throw new EncryptionUnavailableError();
    }
    const entries = this.loadEntries();
    const encrypted = this.cryptoAdapter.encryptString(trimmedVal);
    entries[trimmedKey] = encrypted.toString("base64");
    this.persistEntries(entries);
  }

  getSecret(key: string): string | null {
    const entries = this.loadEntries();
    const encoded = entries[key];
    if (!encoded) return null;
    if (!this.isEncryptionAvailable()) {
      return null;
    }
    try {
      const buf = Buffer.from(encoded, "base64");
      return this.cryptoAdapter.decryptString(buf);
    } catch (err) {
      log.warn("SecretVault: failed to decrypt key", key, err);
      return null;
    }
  }

  deleteSecret(key: string): void {
    const entries = this.loadEntries();
    if (!(key in entries)) return;
    delete entries[key];
    this.persistEntries(entries);
  }

  hasSecret(key: string): boolean {
    const entries = this.loadEntries();
    return Boolean(entries[key]);
  }

  getSecretStatus(key: string): { configured: boolean; keyHint?: string } {
    const value = this.getSecret(key);
    if (!value) {
      return { configured: false };
    }
    return {
      configured: true,
      keyHint: formatKeyHint(value),
    };
  }

  setJsonSecret<T>(key: string, value: T): void {
    this.setSecret(key, JSON.stringify(value));
  }

  getJsonSecret<T>(key: string): T | null {
    const raw = this.getSecret(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch (err) {
      log.warn("SecretVault: failed to parse JSON secret", key, err);
      return null;
    }
  }

  /**
   * Returns all currently stored plaintext secret strings (length >= 8)
   * so logs and tool outputs can defensively redact accidental echoes.
   */
  listSecretValuesForRedaction(): string[] {
    if (!this.isEncryptionAvailable()) return [];
    const entries = this.loadEntries();
    const values: string[] = [];
    for (const key of Object.keys(entries)) {
      const raw = this.getSecret(key);
      if (!raw) continue;
      if (raw.startsWith("{")) {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          for (const field of ["accessToken", "refreshToken"]) {
            const v = parsed[field];
            if (typeof v === "string" && v.length >= 8) {
              values.push(v);
            }
          }
          continue;
        } catch {
          // Fall through to raw string redaction
        }
      }
      if (raw.length >= 8) {
        values.push(raw);
      }
    }
    return values;
  }

  /**
   * One-time startup migration: moves legacy plaintext `apiKeys` from
   * electron-store into SecretVault and deletes the plaintext field.
   */
  migrateLegacyPlaintextKeys(store: LegacyKeyStoreAdapter): {
    migratedCount: number;
    wiped: boolean;
    skippedReason?: string;
  } {
    const legacy = store.get("apiKeys") as Record<string, unknown> | undefined;
    if (!legacy || typeof legacy !== "object" || Object.keys(legacy).length === 0) {
      return { migratedCount: 0, wiped: false };
    }

    if (!this.isEncryptionAvailable()) {
      log.warn(
        "SecretVault: encryption unavailable; skipping legacy plaintext apiKeys migration.",
      );
      return {
        migratedCount: 0,
        wiped: false,
        skippedReason: "encryption-unavailable",
      };
    }

    let migratedCount = 0;
    for (const [providerId, rawKey] of Object.entries(legacy)) {
      if (!VALID_MIGRATION_KEYS.has(providerId)) continue;
      if (typeof rawKey !== "string" || !rawKey.trim()) continue;
      if (!this.hasSecret(providerId)) {
        this.setSecret(providerId, rawKey);
        migratedCount += 1;
      }
    }

    store.delete("apiKeys");
    log.info(
      `SecretVault: migrated ${migratedCount} legacy API key(s) and wiped plaintext storage.`,
    );
    return { migratedCount, wiped: true };
  }

  private loadEntries(): Record<string, string> {
    if (this.cache) return this.cache;
    if (!fs.existsSync(this.vaultPath)) {
      this.cache = {};
      return this.cache;
    }
    try {
      const raw = fs.readFileSync(this.vaultPath, "utf8");
      const parsed = JSON.parse(raw) as Partial<VaultFilePayload>;
      if (parsed && typeof parsed.entries === "object" && parsed.entries !== null) {
        const cleaned: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed.entries)) {
          if (typeof v === "string") cleaned[k] = v;
        }
        this.cache = cleaned;
        return this.cache;
      }
    } catch (err) {
      log.warn("SecretVault: vault file was unreadable or corrupt; starting fresh.", err);
    }
    this.cache = {};
    return this.cache;
  }

  private persistEntries(entries: Record<string, string>): void {
    const dir = path.dirname(this.vaultPath);
    fs.mkdirSync(dir, { recursive: true });
    const payload: VaultFilePayload = {
      version: 1,
      entries,
    };
    const tmpPath = `${this.vaultPath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tmpPath, this.vaultPath);
    this.cache = { ...entries };
  }
}

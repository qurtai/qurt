import crypto from "node:crypto";
import type {
  LocalDiscoveredModel,
  LocalDiscoveryResult,
  LocalEndpointConfig,
  SaveLocalEndpointInput,
} from "../../shared/auth/types";
import type { SecretVault } from "./secretVault";

export interface LocalEndpointStoreAdapter {
  get(key: string, defaultValue?: unknown): unknown;
  set(key: string, value: unknown): void;
}

export const DEFAULT_LOCAL_PRESETS: Array<
  Pick<LocalEndpointConfig, "id" | "name" | "kind" | "baseUrl">
> = [
  {
    id: "preset-ollama",
    name: "Ollama",
    kind: "ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
  },
  {
    id: "preset-lmstudio",
    name: "LM Studio",
    kind: "lmstudio",
    baseUrl: "http://127.0.0.1:1234/v1",
  },
];

const DISCOVERY_TIMEOUT_MS = 4000;
const STORE_KEY = "localEndpoints";

export function localEndpointSecretKey(endpointId: string): string {
  return `local:${endpointId}`;
}

function normalizeBaseUrl(raw: string): string {
  const parsed = new URL(raw.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Local endpoint URL must start with http:// or https://.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function formatHostForMessage(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl);
    return parsed.host;
  } catch {
    return baseUrl;
  }
}

export class LocalDiscoveryService {
  private readonly store: LocalEndpointStoreAdapter;
  private readonly vault: SecretVault;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: {
    store: LocalEndpointStoreAdapter;
    vault: SecretVault;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  }) {
    this.store = options.store;
    this.vault = options.vault;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DISCOVERY_TIMEOUT_MS;
  }

  listEndpoints(): LocalEndpointConfig[] {
    const raw = this.store.get(STORE_KEY, []);
    const list = Array.isArray(raw) ? (raw as LocalEndpointConfig[]) : [];
    return list.map((ep) => ({
      ...ep,
      hasApiKey: this.vault.hasSecret(localEndpointSecretKey(ep.id)),
    }));
  }

  getEndpoint(endpointId: string): LocalEndpointConfig | undefined {
    return this.listEndpoints().find((ep) => ep.id === endpointId);
  }

  getEndpointApiKey(endpointId: string): string | null {
    return this.vault.getSecret(localEndpointSecretKey(endpointId));
  }

  saveEndpoint(input: SaveLocalEndpointInput): LocalEndpointConfig {
    const baseUrl = normalizeBaseUrl(input.baseUrl);
    const endpoints = this.listEndpoints();
    const id = input.id?.trim() || `local-${crypto.randomUUID().slice(0, 8)}`;
    const existing = endpoints.find((ep) => ep.id === id);

    if (input.clearApiKey) {
      this.vault.deleteSecret(localEndpointSecretKey(id));
    } else if (typeof input.apiKey === "string" && input.apiKey.trim()) {
      this.vault.setSecret(localEndpointSecretKey(id), input.apiKey.trim());
    }

    const updated: LocalEndpointConfig = {
      id,
      name: input.name.trim(),
      kind: input.kind,
      baseUrl,
      hasApiKey: this.vault.hasSecret(localEndpointSecretKey(id)),
      enabled: input.enabled ?? true,
      discoveredModels: existing?.discoveredModels,
    };

    const next = existing
      ? endpoints.map((ep) => (ep.id === id ? updated : ep))
      : [...endpoints, updated];
    this.store.set(STORE_KEY, next);
    return updated;
  }

  deleteEndpoint(endpointId: string): boolean {
    const endpoints = this.listEndpoints();
    const filtered = endpoints.filter((ep) => ep.id !== endpointId);
    if (filtered.length === endpoints.length) return false;
    this.vault.deleteSecret(localEndpointSecretKey(endpointId));
    this.store.set(STORE_KEY, filtered);
    return true;
  }

  async discoverModels(endpointId: string): Promise<LocalDiscoveryResult> {
    const endpoint = this.getEndpoint(endpointId);
    if (!endpoint) {
      return {
        endpointId,
        models: [],
        error: "Local model endpoint was not found.",
      };
    }

    const apiKey = this.getEndpointApiKey(endpoint.id) ?? undefined;

    try {
      const models =
        endpoint.kind === "ollama"
          ? await this.discoverOllamaModels(endpoint, apiKey)
          : await this.discoverOpenAiCompatibleModels(endpoint, apiKey);

      this.persistDiscoveredModels(endpoint.id, models);
      return { endpointId: endpoint.id, models };
    } catch (err) {
      const host = formatHostForMessage(endpoint.baseUrl);
      const isFormatError =
        err instanceof Error && err.name === "InvalidDiscoveryResponseError";
      const message = isFormatError
        ? `${endpoint.name} at ${host} returned an unexpected model list format.`
        : `Couldn't reach ${endpoint.name} at ${host} — check that it's running.`;
      return { endpointId: endpoint.id, models: [], error: message };
    }
  }

  private async discoverOllamaModels(
    endpoint: LocalEndpointConfig,
    apiKey?: string,
  ): Promise<LocalDiscoveredModel[]> {
    const parsed = new URL(endpoint.baseUrl);
    const tagsUrl = `${parsed.origin}/api/tags`;
    try {
      const json = await this.fetchJson(tagsUrl, apiKey);
      if (
        json &&
        typeof json === "object" &&
        Array.isArray((json as { models?: unknown }).models)
      ) {
        const models = (
          json as { models: Array<{ name?: string; model?: string }> }
        ).models
          .map((item) => {
            const id = (item.name ?? item.model ?? "").trim();
            return id ? { id, displayName: id } : null;
          })
          .filter((m): m is LocalDiscoveredModel => m !== null);
        return models;
      }
      const err = new Error("Unexpected Ollama /api/tags response");
      err.name = "InvalidDiscoveryResponseError";
      throw err;
    } catch (err) {
      // If Ollama isn't serving /api/tags (e.g. proxy), try OpenAI-compatible /models.
      if (err instanceof Error && err.name === "HttpStatusError") {
        return this.discoverOpenAiCompatibleModels(endpoint, apiKey);
      }
      throw err;
    }
  }

  private async discoverOpenAiCompatibleModels(
    endpoint: LocalEndpointConfig,
    apiKey?: string,
  ): Promise<LocalDiscoveredModel[]> {
    const url = `${endpoint.baseUrl}/models`;
    const json = await this.fetchJson(url, apiKey);
    if (
      json &&
      typeof json === "object" &&
      Array.isArray((json as { data?: unknown }).data)
    ) {
      return (json as { data: Array<{ id?: string }> }).data
        .map((item) => {
          const id = typeof item.id === "string" ? item.id.trim() : "";
          return id ? { id, displayName: id } : null;
        })
        .filter((m): m is LocalDiscoveredModel => m !== null);
    }
    const err = new Error("Unexpected /models response");
    err.name = "InvalidDiscoveryResponseError";
    throw err;
  }

  private async fetchJson(url: string, apiKey?: string): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = { accept: "application/json" };
      if (apiKey) {
        headers.authorization = `Bearer ${apiKey}`;
      }
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers,
        signal: controller.signal,
      });
      if (!response.ok) {
        const err = new Error(`HTTP ${response.status}`);
        err.name = "HttpStatusError";
        throw err;
      }
      const text = await response.text();
      try {
        return JSON.parse(text);
      } catch {
        const err = new Error("Malformed JSON");
        err.name = "InvalidDiscoveryResponseError";
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private persistDiscoveredModels(
    endpointId: string,
    models: LocalDiscoveredModel[],
  ): void {
    const endpoints = this.listEndpoints();
    const updated = endpoints.map((ep) =>
      ep.id === endpointId ? { ...ep, discoveredModels: models } : ep,
    );
    this.store.set(STORE_KEY, updated);
  }
}

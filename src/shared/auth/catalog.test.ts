import { describe, expect, it } from "vitest";
import {
  buildLocalCatalogEntries,
  estimateCostUsd,
  findStaticModelEntry,
  getStaticProviderModels,
  STATIC_PROVIDERS,
} from "./catalog";

describe("shared auth catalog", () => {
  it("marks frontier native-search providers accurately", () => {
    expect(STATIC_PROVIDERS["openai-chatgpt"].nativeWebSearch).toBe(true);
    expect(STATIC_PROVIDERS.openai.nativeWebSearch).toBe(true);
    expect(STATIC_PROVIDERS.anthropic.nativeWebSearch).toBe(true);
    expect(STATIC_PROVIDERS.google.nativeWebSearch).toBe(true);
    expect(STATIC_PROVIDERS.xai.nativeWebSearch).toBe(true);
    expect(STATIC_PROVIDERS.moonshotai.nativeWebSearch).toBe(false);
    expect(STATIC_PROVIDERS.openrouter.nativeWebSearch).toBe(false);
  });

  it("sets subscription billing with zero USD pricing for openai-chatgpt", () => {
    const models = getStaticProviderModels("openai-chatgpt");
    expect(models.length).toBeGreaterThan(0);
    for (const model of models) {
      expect(model.billingKind).toBe("subscription");
      expect(model.pricing).toBeUndefined();
    }
  });

  it("builds local catalog entries with guided recommended harness mode", () => {
    const entries = buildLocalCatalogEntries([
      {
        id: "ollama-1",
        name: "Ollama",
        kind: "ollama",
        baseUrl: "http://127.0.0.1:11434/v1",
        hasApiKey: false,
        enabled: true,
        discoveredModels: [{ id: "llama3.2", displayName: "llama3.2" }],
      },
      {
        id: "disabled-1",
        name: "Disabled",
        kind: "lmstudio",
        baseUrl: "http://127.0.0.1:1234/v1",
        hasApiKey: false,
        enabled: false,
        discoveredModels: [{ id: "qwen", displayName: "qwen" }],
      },
    ]);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      providerId: "local",
      endpointId: "ollama-1",
      modelId: "llama3.2",
      billingKind: "local",
      recommendedHarnessMode: "guided",
      nativeWebSearch: false,
    });
  });

  it("estimates USD cost with cached input discount", () => {
    const cost = estimateCostUsd(
      { inputPer1M: 10, outputPer1M: 20, cachedInputPer1M: 1 },
      { inputTokens: 1_000_000, outputTokens: 500_000, cachedInputTokens: 500_000 },
    );
    // 0.5M * $10 + 0.5M * $1 + 0.5M * $20 = 5 + 0.5 + 10 = $15.5
    expect(cost).toBe(15.5);
  });

  it("resolves models cleanly with explicit providerId", () => {
    const entry = findStaticModelEntry("gpt-5.4-medium", "openai-chatgpt");
    expect(entry?.providerId).toBe("openai-chatgpt");
    expect(entry?.runtimeModelId).toBe("gpt-5.4");
  });
});

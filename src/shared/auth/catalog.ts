import type { BillingKind, HarnessMode } from "../engine/types";
import type {
  ApiKeyProviderId,
  LocalEndpointConfig,
  ModelCatalogEntry,
  ModelPricing,
  ProviderId,
} from "./types";

export interface StaticModelDefinition {
  id: string;
  runtimeModelId: string;
  displayName: string;
  description: string;
  contextWindowTokens: number;
  recommendedHarnessMode: HarnessMode;
  pricing?: ModelPricing;
  reasoningEffort?: "low" | "medium" | "high" | "xhigh";
  thinkingBudgetTokens?: number;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
}

export interface StaticProviderMetadata {
  id: Exclude<ProviderId, "local">;
  name: string;
  description: string;
  apiKeyUrl?: string;
  billingKind: BillingKind;
  nativeWebSearch: boolean;
  models: StaticModelDefinition[];
}

const OPENAI_SHARED_MODELS: StaticModelDefinition[] = [
  {
    id: "gpt-5.4-none",
    runtimeModelId: "gpt-5.4",
    displayName: "GPT-5.4",
    description: "OpenAI's most capable frontier model for professional work.",
    contextWindowTokens: 1_050_000,
    recommendedHarnessMode: "freehand",
    pricing: { inputPer1M: 2.5, outputPer1M: 15, cachedInputPer1M: 0.25 },
  },
  {
    id: "gpt-5.4-low",
    runtimeModelId: "gpt-5.4",
    displayName: "GPT-5.4 (Low)",
    description: "Fast reasoning for complex professional tasks.",
    contextWindowTokens: 1_050_000,
    recommendedHarnessMode: "freehand",
    reasoningEffort: "low",
    pricing: { inputPer1M: 2.5, outputPer1M: 15, cachedInputPer1M: 0.25 },
  },
  {
    id: "gpt-5.4-medium",
    runtimeModelId: "gpt-5.4",
    displayName: "GPT-5.4 (Medium)",
    description: "Balanced reasoning depth for strong quality with practical latency.",
    contextWindowTokens: 1_050_000,
    recommendedHarnessMode: "freehand",
    reasoningEffort: "medium",
    pricing: { inputPer1M: 2.5, outputPer1M: 15, cachedInputPer1M: 0.25 },
  },
  {
    id: "gpt-5.4-high",
    runtimeModelId: "gpt-5.4",
    displayName: "GPT-5.4 (High)",
    description: "Deeper reasoning for harder tasks that need extra thought.",
    contextWindowTokens: 1_050_000,
    recommendedHarnessMode: "freehand",
    reasoningEffort: "high",
    pricing: { inputPer1M: 2.5, outputPer1M: 15, cachedInputPer1M: 0.25 },
  },
  {
    id: "gpt-5.4-xhigh",
    runtimeModelId: "gpt-5.4",
    displayName: "GPT-5.4 (XHigh)",
    description: "Maximum reasoning effort for the most complex problem-solving tasks.",
    contextWindowTokens: 1_050_000,
    recommendedHarnessMode: "freehand",
    reasoningEffort: "xhigh",
    pricing: { inputPer1M: 2.5, outputPer1M: 15, cachedInputPer1M: 0.25 },
  },
  {
    id: "gpt-5-mini-medium",
    runtimeModelId: "gpt-5-mini",
    displayName: "GPT-5 mini (Medium)",
    description: "Balanced speed and quality for everyday workflows.",
    contextWindowTokens: 200_000,
    recommendedHarnessMode: "freehand",
    reasoningEffort: "medium",
    pricing: { inputPer1M: 0.25, outputPer1M: 2, cachedInputPer1M: 0.025 },
  },
  {
    id: "gpt-5-nano-medium",
    runtimeModelId: "gpt-5-nano",
    displayName: "GPT-5 nano (Medium)",
    description: "Fastest, most budget-friendly GPT-5 model.",
    contextWindowTokens: 200_000,
    recommendedHarnessMode: "guided",
    reasoningEffort: "medium",
    pricing: { inputPer1M: 0.05, outputPer1M: 0.4, cachedInputPer1M: 0.005 },
  },
];

export const STATIC_PROVIDERS: Record<
  Exclude<ProviderId, "local">,
  StaticProviderMetadata
> = {
  "openai-chatgpt": {
    id: "openai-chatgpt",
    name: "ChatGPT Plan",
    description: "Use your ChatGPT Plus, Pro, Go, or Business subscription via official Sign in with ChatGPT.",
    billingKind: "subscription",
    nativeWebSearch: true,
    models: OPENAI_SHARED_MODELS.map((m) => ({ ...m, pricing: undefined })),
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    description: "GPT-5.4, GPT-5 mini, GPT-5 nano (pay-as-you-go API key)",
    apiKeyUrl: "https://platform.openai.com/api-keys",
    billingKind: "api-key",
    nativeWebSearch: true,
    models: OPENAI_SHARED_MODELS,
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude Opus 4.6, Claude Sonnet 4.6, Claude Haiku 4.5",
    apiKeyUrl: "https://console.anthropic.com/settings/keys",
    billingKind: "api-key",
    nativeWebSearch: true,
    models: [
      {
        id: "claude-opus-4-6-non-thinking",
        runtimeModelId: "claude-opus-4-6",
        displayName: "Claude Opus 4.6",
        description: "Most intelligent Claude model for agents and complex work.",
        contextWindowTokens: 200_000,
        recommendedHarnessMode: "freehand",
        pricing: { inputPer1M: 15, outputPer1M: 75, cachedInputPer1M: 1.5 },
      },
      {
        id: "claude-opus-4-6-thinking",
        runtimeModelId: "claude-opus-4-6",
        displayName: "Claude Opus 4.6 (Thinking)",
        description: "Extended thinking for harder multi-step tasks.",
        contextWindowTokens: 200_000,
        recommendedHarnessMode: "freehand",
        thinkingBudgetTokens: 16_000,
        pricing: { inputPer1M: 15, outputPer1M: 75, cachedInputPer1M: 1.5 },
      },
      {
        id: "claude-sonnet-4-6-non-thinking",
        runtimeModelId: "claude-sonnet-4-6",
        displayName: "Claude Sonnet 4.6",
        description: "Best balance of speed and intelligence.",
        contextWindowTokens: 200_000,
        recommendedHarnessMode: "freehand",
        pricing: { inputPer1M: 3, outputPer1M: 15, cachedInputPer1M: 0.3 },
      },
      {
        id: "claude-sonnet-4-6-thinking",
        runtimeModelId: "claude-sonnet-4-6",
        displayName: "Claude Sonnet 4.6 (Thinking)",
        description: "Extended thinking for deeper problem solving.",
        contextWindowTokens: 200_000,
        recommendedHarnessMode: "freehand",
        thinkingBudgetTokens: 16_000,
        pricing: { inputPer1M: 3, outputPer1M: 15, cachedInputPer1M: 0.3 },
      },
      {
        id: "claude-haiku-4-5",
        runtimeModelId: "claude-haiku-4-5",
        displayName: "Claude Haiku 4.5",
        description: "Fastest Claude model with near-frontier quality.",
        contextWindowTokens: 200_000,
        recommendedHarnessMode: "guided",
        pricing: { inputPer1M: 1, outputPer1M: 5, cachedInputPer1M: 0.1 },
      },
    ],
  },
  google: {
    id: "google",
    name: "Google",
    description: "Gemini 3.1 Pro, Gemini 3 Flash",
    apiKeyUrl: "https://aistudio.google.com/app/apikey",
    billingKind: "api-key",
    nativeWebSearch: true,
    models: [
      {
        id: "gemini-3.1-pro-preview-low",
        runtimeModelId: "gemini-3.1-pro-preview",
        displayName: "Gemini 3.1 Pro (Low)",
        description: "Frontier intelligence and agentic reasoning.",
        contextWindowTokens: 2_000_000,
        recommendedHarnessMode: "freehand",
        thinkingLevel: "low",
        pricing: { inputPer1M: 2, outputPer1M: 12, cachedInputPer1M: 0.5 },
      },
      {
        id: "gemini-3.1-pro-preview-high",
        runtimeModelId: "gemini-3.1-pro-preview",
        displayName: "Gemini 3.1 Pro (High)",
        description: "Deeper thinking mode for complex tasks.",
        contextWindowTokens: 2_000_000,
        recommendedHarnessMode: "freehand",
        thinkingLevel: "high",
        pricing: { inputPer1M: 2, outputPer1M: 12, cachedInputPer1M: 0.5 },
      },
      {
        id: "gemini-3-flash-preview-medium",
        runtimeModelId: "gemini-3-flash-preview",
        displayName: "Gemini 3 Flash (Medium)",
        description: "Fast, cost-efficient reasoning model.",
        contextWindowTokens: 1_000_000,
        recommendedHarnessMode: "freehand",
        thinkingLevel: "medium",
        pricing: { inputPer1M: 0.5, outputPer1M: 3, cachedInputPer1M: 0.125 },
      },
      {
        id: "gemini-3-flash-preview-high",
        runtimeModelId: "gemini-3-flash-preview",
        displayName: "Gemini 3 Flash (High)",
        description: "Higher thinking mode for harder prompts.",
        contextWindowTokens: 1_000_000,
        recommendedHarnessMode: "freehand",
        thinkingLevel: "high",
        pricing: { inputPer1M: 0.5, outputPer1M: 3, cachedInputPer1M: 0.125 },
      },
    ],
  },
  xai: {
    id: "xai",
    name: "xAI",
    description: "Grok 4.1 reasoning and vision models",
    apiKeyUrl: "https://console.x.ai",
    billingKind: "api-key",
    nativeWebSearch: true,
    models: [
      {
        id: "grok-4-1-fast-reasoning-high",
        runtimeModelId: "grok-4-1-fast-reasoning",
        displayName: "Grok 4.1 Fast Reasoning (High)",
        description: "Vision and reasoning model with high reasoning effort.",
        contextWindowTokens: 128_000,
        recommendedHarnessMode: "freehand",
        reasoningEffort: "high",
        pricing: { inputPer1M: 3, outputPer1M: 15 },
      },
      {
        id: "grok-4-1-fast-reasoning-low",
        runtimeModelId: "grok-4-1-fast-reasoning",
        displayName: "Grok 4.1 Fast Reasoning (Low)",
        description: "Faster responses with light reasoning effort.",
        contextWindowTokens: 128_000,
        recommendedHarnessMode: "freehand",
        reasoningEffort: "low",
        pricing: { inputPer1M: 3, outputPer1M: 15 },
      },
    ],
  },
  moonshotai: {
    id: "moonshotai",
    name: "Moonshot AI",
    description: "Kimi K2.5, Kimi K2 Thinking",
    apiKeyUrl: "https://platform.moonshot.ai",
    billingKind: "api-key",
    nativeWebSearch: false,
    models: [
      {
        id: "kimi-k2.5",
        runtimeModelId: "kimi-k2.5",
        displayName: "Kimi K2.5",
        description: "Open model with strong multimodal and agentic capabilities.",
        contextWindowTokens: 256_000,
        recommendedHarnessMode: "freehand",
        pricing: { inputPer1M: 0.6, outputPer1M: 2.5 },
      },
      {
        id: "kimi-k2-thinking",
        runtimeModelId: "kimi-k2-thinking",
        displayName: "Kimi K2 Thinking",
        description: "Step-by-step reasoning for complex multi-step tasks.",
        contextWindowTokens: 256_000,
        recommendedHarnessMode: "freehand",
        thinkingBudgetTokens: 2048,
        pricing: { inputPer1M: 0.6, outputPer1M: 2.5 },
      },
    ],
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    description: "Unified gateway for 100+ frontier and open-weight models",
    apiKeyUrl: "https://openrouter.ai/keys",
    billingKind: "api-key",
    nativeWebSearch: false,
    models: [
      {
        id: "anthropic/claude-sonnet-4.6",
        runtimeModelId: "anthropic/claude-sonnet-4.6",
        displayName: "Claude Sonnet 4.6 (OpenRouter)",
        description: "Anthropic Claude Sonnet 4.6 via OpenRouter.",
        contextWindowTokens: 200_000,
        recommendedHarnessMode: "freehand",
        pricing: { inputPer1M: 3, outputPer1M: 15 },
      },
      {
        id: "openai/gpt-5.4",
        runtimeModelId: "openai/gpt-5.4",
        displayName: "GPT-5.4 (OpenRouter)",
        description: "OpenAI GPT-5.4 via OpenRouter.",
        contextWindowTokens: 1_050_000,
        recommendedHarnessMode: "freehand",
        pricing: { inputPer1M: 2.5, outputPer1M: 15 },
      },
      {
        id: "deepseek/deepseek-r1",
        runtimeModelId: "deepseek/deepseek-r1",
        displayName: "DeepSeek R1 (OpenRouter)",
        description: "Open-weight reasoning model via OpenRouter.",
        contextWindowTokens: 128_000,
        recommendedHarnessMode: "freehand",
        pricing: { inputPer1M: 0.55, outputPer1M: 2.19 },
      },
    ],
  },
};

export const BYOK_PROVIDER_ORDER: ApiKeyProviderId[] = [
  "openai",
  "anthropic",
  "google",
  "xai",
  "openrouter",
  "moonshotai",
];

export function makeModelCatalogKey(
  providerId: ProviderId,
  modelId: string,
  endpointId?: string,
): string {
  return endpointId
    ? `${providerId}::${endpointId}::${modelId}`
    : `${providerId}::${modelId}`;
}

export function getStaticProviderModels(
  providerId: Exclude<ProviderId, "local">,
): ModelCatalogEntry[] {
  const provider = STATIC_PROVIDERS[providerId];
  return provider.models.map((m) => ({
    key: makeModelCatalogKey(providerId, m.id),
    providerId,
    providerName: provider.name,
    modelId: m.id,
    runtimeModelId: m.runtimeModelId,
    displayName: m.displayName,
    description: m.description,
    contextWindowTokens: m.contextWindowTokens,
    billingKind: provider.billingKind,
    recommendedHarnessMode: m.recommendedHarnessMode,
    nativeWebSearch: provider.nativeWebSearch,
    pricing: m.pricing,
  }));
}

export function getStaticModelDefinition(
  providerId: Exclude<ProviderId, "local">,
  modelId: string,
): StaticModelDefinition | undefined {
  return STATIC_PROVIDERS[providerId].models.find((m) => m.id === modelId);
}

export function buildLocalCatalogEntries(
  endpoints: LocalEndpointConfig[],
): ModelCatalogEntry[] {
  const entries: ModelCatalogEntry[] = [];
  for (const endpoint of endpoints) {
    if (!endpoint.enabled) continue;
    for (const model of endpoint.discoveredModels ?? []) {
      entries.push({
        key: makeModelCatalogKey("local", model.id, endpoint.id),
        providerId: "local",
        providerName: endpoint.name,
        modelId: model.id,
        runtimeModelId: model.id,
        displayName: model.displayName,
        description: `Local model via ${endpoint.name}`,
        endpointId: endpoint.id,
        contextWindowTokens: 128_000,
        billingKind: "local",
        recommendedHarnessMode: "guided",
        nativeWebSearch: false,
      });
    }
  }
  return entries;
}

export function estimateCostUsd(
  pricing: ModelPricing | undefined,
  usage: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
  },
): number {
  if (!pricing) return 0;
  const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens);
  const uncachedInput = Math.max(0, usage.inputTokens - cached);
  const cachedRate = pricing.cachedInputPer1M ?? pricing.inputPer1M;
  const cost =
    (uncachedInput * pricing.inputPer1M +
      cached * cachedRate +
      usage.outputTokens * pricing.outputPer1M) /
    1_000_000;
  return Number(cost.toFixed(6));
}

export function getVisibleByokProviders(): Array<
  Omit<StaticProviderMetadata, "id"> & { id: ApiKeyProviderId }
> {
  return BYOK_PROVIDER_ORDER.map((id) => ({
    ...STATIC_PROVIDERS[id],
    id,
  }));
}

export function findStaticModelEntry(
  modelId: string,
  providerId?: ProviderId,
): ModelCatalogEntry | undefined {
  if (providerId && providerId !== "local") {
    return getStaticProviderModels(providerId).find((m) => m.modelId === modelId);
  }
  for (const id of Object.keys(STATIC_PROVIDERS) as Array<Exclude<ProviderId, "local">>) {
    const match = getStaticProviderModels(id).find((m) => m.modelId === modelId);
    if (match) return match;
  }
  return undefined;
}

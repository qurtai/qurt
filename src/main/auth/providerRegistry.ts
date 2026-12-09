import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createMoonshotAI } from "@ai-sdk/moonshotai";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel, ToolSet } from "ai";
import type { BillingKind, HarnessMode } from "../../shared/engine/types";
import type {
  ApiKeyProviderId,
  AuthStatusSnapshot,
  ModelCatalogEntry,
  ModelPricing,
  ProviderId,
} from "../../shared/auth/types";
import {
  API_KEY_PROVIDER_IDS,
} from "../../shared/auth/types";
import {
  buildLocalCatalogEntries,
  getStaticModelDefinition,
  getStaticProviderModels,
  STATIC_PROVIDERS,
} from "../../shared/auth/catalog";
import type { ChatGptOAuthService } from "./chatgptOAuth";
import type { LocalDiscoveryService } from "./localDiscovery";
import type { SecretVault } from "./secretVault";

export interface ResolvedProviderModel {
  providerId: ProviderId;
  modelId: string;
  runtimeModelId: string;
  model: LanguageModel;
  nativeTools: ToolSet;
  hasNativeWebSearch: boolean;
  providerOptions?: Record<string, Record<string, unknown>>;
  billingKind: BillingKind;
  billingLabel: string;
  contextWindowTokens: number;
  recommendedHarnessMode: HarnessMode;
  pricing?: ModelPricing;
}

export class ProviderRegistry {
  private readonly vault: SecretVault;
  private readonly chatgptOAuth: ChatGptOAuthService;
  private readonly localDiscovery: LocalDiscoveryService;

  constructor(options: {
    vault: SecretVault;
    chatgptOAuth: ChatGptOAuthService;
    localDiscovery: LocalDiscoveryService;
  }) {
    this.vault = options.vault;
    this.chatgptOAuth = options.chatgptOAuth;
    this.localDiscovery = options.localDiscovery;
  }

  getAuthStatus(): AuthStatusSnapshot {
    const apiKeyProviders = {} as AuthStatusSnapshot["apiKeyProviders"];
    for (const providerId of API_KEY_PROVIDER_IDS) {
      apiKeyProviders[providerId] = this.vault.getSecretStatus(providerId);
    }
    return {
      encryptionAvailable: this.vault.isEncryptionAvailable(),
      chatgpt: this.chatgptOAuth.getStatus(),
      apiKeyProviders,
      localEndpoints: this.localDiscovery.listEndpoints(),
    };
  }

  listAvailableModels(): ModelCatalogEntry[] {
    const models: ModelCatalogEntry[] = [];
    const status = this.getAuthStatus();

    if (status.chatgpt.signedIn) {
      models.push(...getStaticProviderModels("openai-chatgpt"));
    }

    for (const providerId of API_KEY_PROVIDER_IDS) {
      if (status.apiKeyProviders[providerId].configured) {
        models.push(...getStaticProviderModels(providerId));
      }
    }

    models.push(...buildLocalCatalogEntries(status.localEndpoints));
    return models;
  }

  async resolveModel(params: {
    providerId: ProviderId;
    modelId: string;
    endpointId?: string;
  }): Promise<ResolvedProviderModel> {
    const { providerId, modelId, endpointId } = params;

    if (providerId === "openai-chatgpt") {
      const def = getStaticModelDefinition("openai-chatgpt", modelId);
      const runtimeModelId = def?.runtimeModelId ?? modelId;
      const accessToken = await this.chatgptOAuth.getValidAccessToken();
      const openai = createOpenAI({
        apiKey: accessToken,
        baseURL: "https://api.openai.com/v1",
      });
      const status = this.chatgptOAuth.getStatus();

      return {
        providerId,
        modelId,
        runtimeModelId,
        model: openai.responses(runtimeModelId),
        nativeTools: {
          web_search: openai.tools.webSearch(),
        } as unknown as ToolSet,
        hasNativeWebSearch: true,
        providerOptions: {
          openai: {
            store: false,
            ...(def?.reasoningEffort
              ? {
                  reasoningEffort: def.reasoningEffort,
                  reasoningSummary: "auto",
                }
              : {}),
          },
        },
        billingKind: "subscription",
        billingLabel: status.planLabel ?? "ChatGPT Plan",
        contextWindowTokens: def?.contextWindowTokens ?? 200_000,
        recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
      };
    }

    if (providerId === "local") {
      const endpoints = this.localDiscovery.listEndpoints();
      const endpoint = endpointId
        ? endpoints.find((ep) => ep.id === endpointId)
        : endpoints.find(
            (ep) =>
              ep.enabled &&
              ep.discoveredModels?.some((m) => m.id === modelId),
          ) ?? endpoints.find((ep) => ep.enabled);

      if (!endpoint) {
        throw new Error(
          "No local model server is configured. Add Ollama or LM Studio in Settings.",
        );
      }

      const apiKey = this.localDiscovery.getEndpointApiKey(endpoint.id) ?? "local";
      const provider = createOpenAICompatible({
        name: endpoint.name.toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "local",
        baseURL: endpoint.baseUrl,
        apiKey,
      });

      return {
        providerId: "local",
        modelId,
        runtimeModelId: modelId,
        model: provider.chatModel(modelId),
        nativeTools: {},
        hasNativeWebSearch: false,
        billingKind: "local",
        billingLabel: `Local (${endpoint.name})`,
        contextWindowTokens: 128_000,
        recommendedHarnessMode: "guided",
      };
    }

    const apiKey = this.requireApiKey(providerId);
    const def = getStaticModelDefinition(providerId, modelId);
    const runtimeModelId = def?.runtimeModelId ?? modelId;

    switch (providerId) {
      case "openai": {
        const openai = createOpenAI({ apiKey });
        return {
          providerId,
          modelId,
          runtimeModelId,
          model: openai.responses(runtimeModelId),
          nativeTools: {
            web_search: openai.tools.webSearch(),
          } as unknown as ToolSet,
          hasNativeWebSearch: true,
          providerOptions: def?.reasoningEffort
            ? {
                openai: {
                  reasoningEffort: def.reasoningEffort,
                  reasoningSummary: "auto",
                },
              }
            : undefined,
          billingKind: "api-key",
          billingLabel: "$0.000",
          contextWindowTokens: def?.contextWindowTokens ?? 200_000,
          recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
          pricing: def?.pricing,
        };
      }
      case "anthropic": {
        const anthropic = createAnthropic({ apiKey });
        return {
          providerId,
          modelId,
          runtimeModelId,
          model: anthropic(runtimeModelId),
          nativeTools: {
            web_search: anthropic.tools.webSearch_20250305(),
          } as unknown as ToolSet,
          hasNativeWebSearch: true,
          providerOptions: def?.thinkingBudgetTokens
            ? {
                anthropic: {
                  thinking: {
                    type: "enabled",
                    budgetTokens: def.thinkingBudgetTokens,
                  },
                },
              }
            : undefined,
          billingKind: "api-key",
          billingLabel: "$0.000",
          contextWindowTokens: def?.contextWindowTokens ?? 200_000,
          recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
          pricing: def?.pricing,
        };
      }
      case "google": {
        const google = createGoogleGenerativeAI({ apiKey });
        return {
          providerId,
          modelId,
          runtimeModelId,
          model: google(runtimeModelId),
          nativeTools: {
            google_search: google.tools.googleSearch({}),
          } as unknown as ToolSet,
          hasNativeWebSearch: true,
          providerOptions: def?.thinkingLevel
            ? {
                google: {
                  thinkingConfig: {
                    includeThoughts: true,
                    thinkingLevel: def.thinkingLevel,
                  },
                },
              }
            : undefined,
          billingKind: "api-key",
          billingLabel: "$0.000",
          contextWindowTokens: def?.contextWindowTokens ?? 1_000_000,
          recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
          pricing: def?.pricing,
        };
      }
      case "xai": {
        const xai = createXai({ apiKey });
        return {
          providerId,
          modelId,
          runtimeModelId,
          model: xai.responses(runtimeModelId),
          nativeTools: {
            web_search: xai.tools.webSearch(),
          } as unknown as ToolSet,
          hasNativeWebSearch: true,
          providerOptions: def?.reasoningEffort
            ? {
                xai: {
                  reasoningEffort: def.reasoningEffort,
                },
              }
            : undefined,
          billingKind: "api-key",
          billingLabel: "$0.000",
          contextWindowTokens: def?.contextWindowTokens ?? 128_000,
          recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
          pricing: def?.pricing,
        };
      }
      case "moonshotai": {
        const moonshot = createMoonshotAI({ apiKey });
        return {
          providerId,
          modelId,
          runtimeModelId,
          model: moonshot(runtimeModelId),
          nativeTools: {},
          hasNativeWebSearch: false,
          providerOptions: def?.thinkingBudgetTokens
            ? {
                moonshotai: {
                  thinking: {
                    type: "enabled",
                    budgetTokens: def.thinkingBudgetTokens,
                  },
                  reasoningHistory: "interleaved",
                },
              }
            : undefined,
          billingKind: "api-key",
          billingLabel: "$0.000",
          contextWindowTokens: def?.contextWindowTokens ?? 256_000,
          recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
          pricing: def?.pricing,
        };
      }
      case "openrouter": {
        const openrouter = createOpenAICompatible({
          name: "openrouter",
          baseURL: "https://openrouter.ai/api/v1",
          apiKey,
        });
        return {
          providerId,
          modelId,
          runtimeModelId,
          model: openrouter.chatModel(runtimeModelId),
          nativeTools: {},
          hasNativeWebSearch: false,
          billingKind: "api-key",
          billingLabel: "$0.000",
          contextWindowTokens: def?.contextWindowTokens ?? 200_000,
          recommendedHarnessMode: def?.recommendedHarnessMode ?? "freehand",
          pricing: def?.pricing,
        };
      }
    }
  }

  private requireApiKey(providerId: ApiKeyProviderId): string {
    const key = this.vault.getSecret(providerId);
    if (!key?.trim()) {
      const name = STATIC_PROVIDERS[providerId].name;
      throw new Error(
        `${name} API key is not configured. Add it in Settings → AI Providers.`,
      );
    }
    return key.trim();
  }
}

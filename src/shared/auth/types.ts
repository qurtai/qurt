import { z } from "zod";
import type { BillingKind, HarnessMode } from "../engine/types";

export const API_KEY_PROVIDER_IDS = [
  "openai",
  "anthropic",
  "google",
  "xai",
  "moonshotai",
  "openrouter",
] as const;

export const ApiKeyProviderIdSchema = z.enum(API_KEY_PROVIDER_IDS);
export type ApiKeyProviderId = z.infer<typeof ApiKeyProviderIdSchema>;

export const PROVIDER_IDS = [
  "openai-chatgpt",
  ...API_KEY_PROVIDER_IDS,
  "local",
] as const;

export const ProviderIdSchema = z.enum(PROVIDER_IDS);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const LocalEndpointKindSchema = z.enum([
  "ollama",
  "lmstudio",
  "openai-compatible",
]);
export type LocalEndpointKind = z.infer<typeof LocalEndpointKindSchema>;

export const LocalEndpointConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: LocalEndpointKindSchema,
  baseUrl: z.string().url(),
  hasApiKey: z.boolean(),
  enabled: z.boolean(),
  discoveredModels: z
    .array(
      z.object({
        id: z.string().min(1),
        displayName: z.string().min(1),
      }),
    )
    .optional(),
});
export type LocalEndpointConfig = z.infer<typeof LocalEndpointConfigSchema>;

export const SaveLocalEndpointInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  kind: LocalEndpointKindSchema,
  baseUrl: z.string().url(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  enabled: z.boolean().default(true),
});
export type SaveLocalEndpointInput = z.input<typeof SaveLocalEndpointInputSchema>;

export const SaveApiKeyInputSchema = z.object({
  providerId: ApiKeyProviderIdSchema,
  apiKey: z.string().min(1),
});
export type SaveApiKeyInput = z.infer<typeof SaveApiKeyInputSchema>;

export const DeleteApiKeyInputSchema = z.object({
  providerId: ApiKeyProviderIdSchema,
});
export type DeleteApiKeyInput = z.infer<typeof DeleteApiKeyInputSchema>;

export const ApiKeyProviderStatusSchema = z.object({
  configured: z.boolean(),
  keyHint: z.string().optional(),
});
export type ApiKeyProviderStatus = z.infer<typeof ApiKeyProviderStatusSchema>;

export const ChatGptAuthStatusSchema = z.object({
  signedIn: z.boolean(),
  accountEmail: z.string().optional(),
  planLabel: z.string().optional(),
  expiresAt: z.string().optional(),
});
export type ChatGptAuthStatus = z.infer<typeof ChatGptAuthStatusSchema>;

export const AuthStatusSnapshotSchema = z.object({
  encryptionAvailable: z.boolean(),
  chatgpt: ChatGptAuthStatusSchema,
  apiKeyProviders: z.object({
    openai: ApiKeyProviderStatusSchema,
    anthropic: ApiKeyProviderStatusSchema,
    google: ApiKeyProviderStatusSchema,
    xai: ApiKeyProviderStatusSchema,
    moonshotai: ApiKeyProviderStatusSchema,
    openrouter: ApiKeyProviderStatusSchema,
  }),
  localEndpoints: z.array(LocalEndpointConfigSchema),
});
export type AuthStatusSnapshot = z.infer<typeof AuthStatusSnapshotSchema>;

export interface ModelPricing {
  /** USD per 1M input tokens */
  inputPer1M: number;
  /** USD per 1M output tokens */
  outputPer1M: number;
  /** USD per 1M cached input tokens (optional) */
  cachedInputPer1M?: number;
}

export interface ModelCatalogEntry {
  /** Globally unique key across providers, e.g. "openai-chatgpt::gpt-5.4-medium" */
  key: string;
  providerId: ProviderId;
  providerName: string;
  modelId: string;
  /** Runtime model ID sent to the provider API */
  runtimeModelId: string;
  displayName: string;
  description?: string;
  endpointId?: string;
  contextWindowTokens: number;
  billingKind: BillingKind;
  recommendedHarnessMode: HarnessMode;
  nativeWebSearch: boolean;
  pricing?: ModelPricing;
}

export interface LocalDiscoveredModel {
  id: string;
  displayName: string;
}

export interface LocalDiscoveryResult {
  endpointId: string;
  models: LocalDiscoveredModel[];
  error?: string;
}

export interface ChatGptSignInResult {
  ok: boolean;
  status?: ChatGptAuthStatus;
  error?: string;
}

import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "./useAuthStore";

describe("useAuthStore", () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: null,
      availableModels: [],
      isLoading: false,
      isSigningInChatGpt: false,
      discoveringEndpointId: null,
      error: null,
    });
  });

  it("loads zero-secret status and available models from window.qurt.auth", async () => {
    const mockStatus = {
      encryptionAvailable: true,
      chatgpt: { signedIn: false },
      apiKeyProviders: {
        openai: { configured: true, keyHint: "...1234" },
        anthropic: { configured: false },
        google: { configured: false },
        xai: { configured: false },
        moonshotai: { configured: false },
        openrouter: { configured: false },
      },
      localEndpoints: [],
    };
    const mockModels = [
      {
        key: "openai::gpt-5.4-medium",
        providerId: "openai" as const,
        providerName: "OpenAI",
        modelId: "gpt-5.4-medium",
        runtimeModelId: "gpt-5.4",
        displayName: "GPT-5.4 (Medium)",
        contextWindowTokens: 1_050_000,
        billingKind: "api-key" as const,
        recommendedHarnessMode: "freehand" as const,
        nativeWebSearch: true,
      },
    ];

    (window as unknown as { qurt: Record<string, unknown> }).qurt = {
      auth: {
        getStatus: vi.fn().mockResolvedValue(mockStatus),
        listAvailableModels: vi.fn().mockResolvedValue(mockModels),
      },
    };

    await useAuthStore.getState().refresh();
    expect(useAuthStore.getState().status?.apiKeyProviders.openai.keyHint).toBe(
      "...1234",
    );
    expect(useAuthStore.getState().availableModels).toHaveLength(1);
  });
});

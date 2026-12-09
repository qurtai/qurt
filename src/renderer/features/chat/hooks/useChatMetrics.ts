import { useMemo } from "react";
import { findStaticModelEntry } from "@/shared/auth/catalog";
import { useAppStore } from "@/stores/useAppStore";
import { useAuthStore } from "@/stores/useAuthStore";
import type { QurtUIMessage } from "@/types/ui-message";
import type { ProviderId } from "@/shared/auth/types";

export interface TokenUsageSummary {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cachedInputTokens: number;
}

export function calculateTokenUsage(
  messages: QurtUIMessage[],
): TokenUsageSummary {
  const result: TokenUsageSummary = {
    totalTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cachedInputTokens: 0,
  };

  for (const msg of messages) {
    const usage = msg.metadata?.totalUsage;
    if (!usage) continue;

    if (usage.totalTokens) result.totalTokens = usage.totalTokens;
    if (usage.inputTokens) result.inputTokens = usage.inputTokens;
    if (usage.outputTokens) result.outputTokens = usage.outputTokens;
    if (usage.reasoningTokens) result.reasoningTokens = usage.reasoningTokens;
    if (usage.cachedInputTokens) {
      result.cachedInputTokens = usage.cachedInputTokens;
    }

    if (
      result.reasoningTokens === 0 &&
      usage.outputTokenDetails?.reasoningTokens
    ) {
      result.reasoningTokens = usage.outputTokenDetails.reasoningTokens;
    }
    if (
      result.cachedInputTokens === 0 &&
      usage.inputTokenDetails?.cacheReadTokens
    ) {
      result.cachedInputTokens = usage.inputTokenDetails.cacheReadTokens;
    }
  }

  return result;
}

type UseChatMetricsOptions = {
  model: string;
  messages: QurtUIMessage[];
};

export function useChatMetrics({ model, messages }: UseChatMetricsOptions) {
  const activeProviderId = useAppStore((s) => s.settings.activeProviderId);
  const availableModels = useAuthStore((s) => s.availableModels);

  const modelEntry = useMemo(() => {
    if (!model) return undefined;
    return (
      availableModels.find(
        (m) =>
          m.modelId === model &&
          (!activeProviderId || m.providerId === activeProviderId),
      ) ??
      findStaticModelEntry(
        model,
        (activeProviderId || undefined) as ProviderId | undefined,
      )
    );
  }, [activeProviderId, availableModels, model]);

  const tokenUsage = useMemo(() => calculateTokenUsage(messages), [messages]);

  return {
    isReasoningModel: false,
    tokenUsage,
    maxTokens: modelEntry?.contextWindowTokens ?? 0,
    resolvedModelId: modelEntry?.runtimeModelId ?? model,
  };
}

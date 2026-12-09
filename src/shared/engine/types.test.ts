import { describe, expect, it } from "vitest";
import {
  DEFAULT_SOFT_LIMIT,
  ResolveCheckpointRequestSchema,
  StartRunRequestSchema,
  UsageMeterSnapshotSchema,
} from "./types";

describe("shared engine schemas", () => {
  it("validates a StartRunRequest", () => {
    const parsed = StartRunRequestSchema.parse({
      chatId: "chat-1",
      prompt: "Summarize Q3 invoices",
      workspaceRoot: "/tmp/work",
      modelId: "gpt-5.4-medium",
      providerId: "openai-chatgpt",
      harnessMode: "freehand",
      softLimit: { maxTurnsPerCheckpoint: 15 },
    });
    expect(parsed.chatId).toBe("chat-1");
    expect(parsed.providerId).toBe("openai-chatgpt");
  });

  it("rejects StartRunRequest with invalid soft limit or empty chatId", () => {
    expect(() =>
      StartRunRequestSchema.parse({
        chatId: "",
        prompt: "hi",
        modelId: "gpt-5.4-medium",
        providerId: "openai",
      }),
    ).toThrow();
    expect(() =>
      StartRunRequestSchema.parse({
        chatId: "chat-1",
        prompt: "hi",
        modelId: "gpt-5.4-medium",
        providerId: "openai",
        softLimit: { maxTurnsPerCheckpoint: 0 },
      }),
    ).toThrow();
  });

  it("validates UsageMeterSnapshot for subscription (null USD cost)", () => {
    const meter = UsageMeterSnapshotSchema.parse({
      turn: 3,
      elapsedMs: 4200,
      inputTokens: 1200,
      outputTokens: 400,
      cachedInputTokens: 200,
      contextWindowTokens: 200_000,
      estimatedCostUsd: null,
      billingLabel: "ChatGPT Plan",
      softLimit: DEFAULT_SOFT_LIMIT,
    });
    expect(meter.estimatedCostUsd).toBeNull();
  });

  it("validates ResolveCheckpointRequest", () => {
    expect(
      ResolveCheckpointRequestSchema.parse({
        runId: "run-1",
        checkpointId: "cp-1",
        action: "continue",
      }).action,
    ).toBe("continue");
  });
});

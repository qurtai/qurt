import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineEvent, RunStateSnapshot } from "@/shared/engine/types";
import { DEFAULT_SOFT_LIMIT } from "@/shared/engine/types";
import { isRunStatusActive, useEngineStore } from "./useEngineStore";

vi.mock("@/services/chat-service", () => ({
  chatService: {
    getChat: vi.fn().mockResolvedValue(null),
    saveMessages: vi.fn().mockResolvedValue(null),
  },
}));

describe("useEngineStore", () => {
  beforeEach(() => {
    useEngineStore.setState({
      runsByChatId: {},
      persistedRunIds: {},
      initialized: false,
    });
  });

  it("tracks streaming deltas, checkpoints, and completion across background runs", async () => {
    let emitEvent!: (event: EngineEvent) => void;
    const initialSnap: RunStateSnapshot = {
      runId: "run-1",
      chatId: "chat-1",
      status: "running",
      harnessMode: "freehand",
      startedAt: "2026-12-09T00:00:00Z",
      prompt: "Analyze files",
      meter: {
        turn: 0,
        elapsedMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        contextWindowTokens: 200_000,
        estimatedCostUsd: null,
        billingLabel: "ChatGPT Plan",
        softLimit: DEFAULT_SOFT_LIMIT,
      },
      text: "",
      reasoning: "",
      toolSteps: [],
      steeringNotes: [],
      pendingApproval: null,
      pendingCheckpoint: null,
    };

    (window as unknown as { qurt: Record<string, unknown> }).qurt = {
      engine: {
        onEvent: (cb: (e: EngineEvent) => void) => {
          emitEvent = cb;
          return () => {};
        },
        listActiveRuns: vi.fn().mockResolvedValue([]),
        startRun: vi.fn().mockResolvedValue({ runId: "run-1" }),
        getRunState: vi.fn().mockResolvedValue(initialSnap),
        steerRun: vi.fn().mockResolvedValue(true),
        abortRun: vi.fn().mockResolvedValue(true),
        resolveApproval: vi.fn().mockResolvedValue(true),
        resolveCheckpoint: vi.fn().mockResolvedValue(true),
      },
    };

    const unsub = useEngineStore.getState().startListening();
    await useEngineStore.getState().startRun({
      chatId: "chat-1",
      prompt: "Analyze files",
      modelId: "gpt-5.4-medium",
      providerId: "openai-chatgpt",
    });

    expect(isRunStatusActive(useEngineStore.getState().runsByChatId["chat-1"]?.status)).toBe(true);

    emitEvent({
      type: "text:delta",
      runId: "run-1",
      chatId: "chat-1",
      delta: "Hello ",
    });
    emitEvent({
      type: "text:delta",
      runId: "run-1",
      chatId: "chat-1",
      delta: "world",
    });
    expect(useEngineStore.getState().runsByChatId["chat-1"]?.text).toBe(
      "Hello world",
    );

    emitEvent({
      type: "checkpoint:soft-limit",
      runId: "run-1",
      chatId: "chat-1",
      checkpointId: "cp-1",
      reason: "turns",
      meter: { ...initialSnap.meter, turn: 25 },
    });
    expect(useEngineStore.getState().runsByChatId["chat-1"]?.status).toBe(
      "waiting-checkpoint",
    );

    await useEngineStore.getState().resolveCheckpoint("chat-1", "continue");
    expect(useEngineStore.getState().runsByChatId["chat-1"]?.pendingCheckpoint).toBeNull();

    emitEvent({
      type: "run:completed",
      runId: "run-1",
      chatId: "chat-1",
      finalText: "Hello world",
      meter: { ...initialSnap.meter, turn: 26 },
    });
    expect(isRunStatusActive(useEngineStore.getState().runsByChatId["chat-1"]?.status)).toBe(false);
    unsub();
  });
});

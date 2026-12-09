// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { LanguageModel } from "ai";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import type { EngineEvent } from "../../shared/engine/types";
import type { ResolvedProviderModel } from "../auth/providerRegistry";
import { EngineManager } from "./engineManager";
import { AgentEventBus } from "./eventBus";
import type { StepStreamDriver } from "./freeHandLoop";

function dummyResolved(): ResolvedProviderModel {
  return {
    providerId: "openai-chatgpt",
    modelId: "gpt-5.4-medium",
    runtimeModelId: "gpt-5.4",
    model: {} as LanguageModel,
    nativeTools: {},
    hasNativeWebSearch: true,
    billingKind: "subscription",
    billingLabel: "ChatGPT Plan",
    contextWindowTokens: 200_000,
    recommendedHarnessMode: "freehand",
  };
}

describe("EngineManager", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-mgr-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("supports concurrent runs across different chats and restores live state via getRunState", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const received: EngineEvent[] = [];
    eventBus.subscribe((e) => received.push(e));

    const stepDriver: StepStreamDriver = async ({ messages, onTextDelta }) => {
      await new Promise((r) => setTimeout(r, 30));
      const text = `Reply for ${JSON.stringify(messages[0]?.content)}`;
      onTextDelta(text);
      return {
        text,
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 50, outputTokens: 20 },
        responseMessages: [{ role: "assistant", content: text }],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => dummyResolved(),
      fallbackRunsDir: tempDir,
      stepDriver,
    });

    const [runA, runB] = await Promise.all([
      manager.startRun({
        chatId: "chat-a",
        prompt: "Task A",
        modelId: "gpt-5.4-medium",
        providerId: "openai-chatgpt",
      }),
      manager.startRun({
        chatId: "chat-b",
        prompt: "Task B",
        modelId: "gpt-5.4-medium",
        providerId: "openai-chatgpt",
      }),
    ]);

    expect(manager.listActiveRuns()).toHaveLength(2);

    await Promise.all([
      manager.waitForRun(runA.runId),
      manager.waitForRun(runB.runId),
    ]);

    expect(manager.listActiveRuns()).toHaveLength(0);
    expect(manager.getRunState("chat-a")?.status).toBe("completed");
    expect(manager.getRunState("chat-a")?.text).toContain("Task A");
    expect(manager.getRunState("chat-b")?.text).toContain("Task B");
    expect(received.filter((e) => e.type === "run:completed")).toHaveLength(2);
  });

  it("pauses on soft checkpoint, accepts mid-flight steering, and aborts cleanly", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const steeredNotesSeen: string[] = [];

    const stepDriver: StepStreamDriver = async ({
      turn,
      messages,
      onTextDelta,
      onToolStarted,
      onToolOutput,
    }) => {
      const serialized = JSON.stringify(messages);
      if (serialized.includes("Use JSON format")) {
        steeredNotesSeen.push("Use JSON format");
      }

      if (turn <= 2) {
        onToolStarted({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          input: { command: "echo ok" },
          summary: "Step",
        });
        onToolOutput({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          output: { ok: true },
        });
        await new Promise((r) => setTimeout(r, 20));
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 100, outputTokens: 30 },
          responseMessages: [{ role: "assistant", content: `Step ${turn}` }],
        };
      }

      onTextDelta("Finished after checkpoint");
      return {
        text: "Finished after checkpoint",
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 100, outputTokens: 30 },
        responseMessages: [
          { role: "assistant", content: "Finished after checkpoint" },
        ],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => dummyResolved(),
      fallbackRunsDir: tempDir,
      stepDriver,
    });

    let checkpointPromiseResolve!: (cpId: string) => void;
    const checkpointHit = new Promise<string>((r) => {
      checkpointPromiseResolve = r;
    });

    eventBus.subscribe((event) => {
      if (event.type === "checkpoint:soft-limit") {
        checkpointPromiseResolve(event.checkpointId);
      }
    });

    const { runId } = await manager.startRun({
      chatId: "chat-cp",
      prompt: "Multi-step task",
      modelId: "gpt-5.4-medium",
      providerId: "openai-chatgpt",
      softLimit: { maxTurnsPerCheckpoint: 2 },
    });

    // Inject mid-flight steering
    expect(manager.steerRun(runId, "Use JSON format")).toBe(true);

    const checkpointId = await checkpointHit;
    expect(manager.getRunState("chat-cp")?.status).toBe("waiting-checkpoint");
    expect(manager.resolveCheckpoint(runId, checkpointId, "continue")).toBe(true);

    const outcome = await manager.waitForRun(runId);
    expect(outcome?.status).toBe("completed");
    expect(outcome?.finalText).toContain("Finished after checkpoint");
    expect(steeredNotesSeen).toContain("Use JSON format");
  });
});

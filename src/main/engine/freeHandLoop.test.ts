// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { LanguageModel } from "ai";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
}));

import type { EngineEvent } from "../../shared/engine/types";
import type { ResolvedProviderModel } from "../auth/providerRegistry";
import { runFreeHandLoop, type StepStreamDriver } from "./freeHandLoop";

function createDummyResolvedModel(): ResolvedProviderModel {
  return {
    providerId: "openai",
    modelId: "gpt-5.4-medium",
    runtimeModelId: "gpt-5.4",
    model: {} as LanguageModel,
    nativeTools: {},
    hasNativeWebSearch: true,
    billingKind: "api-key",
    billingLabel: "$0.000",
    contextWindowTokens: 200_000,
    recommendedHarnessMode: "freehand",
    pricing: { inputPer1M: 2.5, outputPer1M: 15 },
  };
}

describe("FreeHandLoop", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(path.join(tmpdir(), "qurt-loop-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("injects live meter header and self-managed context.md across turns", async () => {
    const seenSystems: string[] = [];
    const events: EngineEvent[] = [];

    const stepDriver: StepStreamDriver = async ({
      turn,
      system,
      tools,
      onTextDelta,
      onToolStarted,
      onToolOutput,
    }) => {
      seenSystems.push(system);

      if (turn === 1) {
        const execTool = tools.exec as unknown as {
          execute: (input: { command: string }) => Promise<unknown>;
        };
        const cmd = `node -e "require('fs').appendFileSync('.qurt/runs/run-ctx-1/context.md', 'Key Fact: Q3_REVENUE=42000\\n')"`;
        onToolStarted({
          toolCallId: "tc-1",
          toolName: "exec",
          input: { command: cmd },
          summary: "Update context.md",
        });
        const out = await execTool.execute({ command: cmd });
        onToolOutput({
          toolCallId: "tc-1",
          toolName: "exec",
          output: out,
        });
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 200, outputTokens: 50 },
          responseMessages: [{ role: "assistant", content: "Saved context." }],
        };
      }

      onTextDelta("All done with Q3_REVENUE=42000.");
      return {
        text: "All done with Q3_REVENUE=42000.",
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 250, outputTokens: 40 },
        responseMessages: [
          { role: "assistant", content: "All done with Q3_REVENUE=42000." },
        ],
      };
    };

    const outcome = await runFreeHandLoop({
      runId: "run-ctx-1",
      request: {
        chatId: "chat-1",
        prompt: "Record Q3 revenue",
        workspaceRoot: tempDir,
        modelId: "gpt-5.4-medium",
        providerId: "openai",
      },
      resolvedModel: createDummyResolvedModel(),
      harnessMode: "freehand",
      abortSignal: new AbortController().signal,
      stepDriver,
      callbacks: {
        emit: (e) => events.push(e),
        requestApproval: async () => true,
        requestCheckpoint: async () => "continue",
        drainSteeringNotes: () => [],
        hasPendingSteering: () => false,
      },
    });

    expect(outcome.status).toBe("completed");
    expect(outcome.finalText).toContain("Q3_REVENUE=42000");
    expect(seenSystems[0]).toContain("[meter: turn 1/25");
    expect(seenSystems[1]).toContain("[meter: turn 2/25");
    expect(seenSystems[1]).toContain("Key Fact: Q3_REVENUE=42000");
    expect(fs.existsSync(path.join(outcome.runDir, "transcript.jsonl"))).toBe(true);
    expect(events.some((e) => e.type === "run:completed")).toBe(true);
  });

  it("exposes guided helpers (read_file, write_file, search_transcript) only in guided mode", async () => {
    let guidedToolNames: string[] = [];

    const outcome = await runFreeHandLoop({
      runId: "run-guided-1",
      request: {
        chatId: "chat-1",
        prompt: "Use guided tools",
        workspaceRoot: tempDir,
        modelId: "llama3.2",
        providerId: "local",
      },
      resolvedModel: {
        ...createDummyResolvedModel(),
        providerId: "local",
        hasNativeWebSearch: false,
        billingKind: "local",
        billingLabel: "Local",
        recommendedHarnessMode: "guided",
      },
      harnessMode: "guided",
      abortSignal: new AbortController().signal,
      stepDriver: async ({ tools }) => {
        guidedToolNames = Object.keys(tools);
        const writeTool = tools.write_file as unknown as {
          execute: (input: { path: string; content: string }) => Promise<unknown>;
        };
        const res = await writeTool.execute({
          path: "hello.txt",
          content: "guided-ok",
        });
        expect((res as { ok: boolean }).ok).toBe(true);
        return {
          text: "Done",
          reasoning: "",
          toolCallCount: 0,
          usage: { inputTokens: 100, outputTokens: 20 },
          responseMessages: [{ role: "assistant", content: "Done" }],
        };
      },
      callbacks: {
        emit: () => {},
        requestApproval: async () => true,
        requestCheckpoint: async () => "continue",
        drainSteeringNotes: () => [],
        hasPendingSteering: () => false,
      },
    });

    expect(outcome.status).toBe("completed");
    expect(guidedToolNames).toEqual(
      expect.arrayContaining([
        "exec",
        "web_search",
        "web_fetch",
        "read_file",
        "write_file",
        "search_transcript",
      ]),
    );
    expect(fs.readFileSync(path.join(tempDir, "hello.txt"), "utf8")).toBe(
      "guided-ok",
    );
  });
});

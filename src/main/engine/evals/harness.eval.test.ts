// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { LanguageModel } from "ai";

vi.mock("electron", () => ({
  app: { getPath: () => tmpdir() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import type { EngineEvent } from "../../../shared/engine/types";
import type { ResolvedProviderModel } from "../../auth/providerRegistry";
import { EngineManager } from "../engineManager";
import { AgentEventBus } from "../eventBus";
import type { StepStreamDriver } from "../freeHandLoop";

function createEvalModel(): ResolvedProviderModel {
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

describe("Qurt Engine Offline Harness Evals (Phase 1)", () => {
  let workspaceDir: string;

  beforeEach(() => {
    workspaceDir = mkdtempSync(path.join(tmpdir(), "qurt-eval-"));
  });

  afterEach(() => {
    try {
      rmSync(workspaceDir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Ignore transient Windows handle release
    }
  });

  it("Eval 1: Long-Horizon PRO-LONG Recall recovers turn-2 token at turn 28 via code over transcript.jsonl", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const needle = "PROLONG-NEEDLE-84920";
    let sawNeedleMissingFromPromptAtTurn28 = false;
    let recoveredFromShell = "";

    const stepDriver: StepStreamDriver = async ({
      turn,
      messages,
      tools,
      onTextDelta,
      onToolStarted,
      onToolOutput,
    }) => {
      const execTool = tools.exec as unknown as {
        execute: (input: { command: string }) => Promise<{
          ok?: boolean;
          stdout?: string;
        }>;
      };

      if (turn === 2) {
        const cmd = `node -e "console.log('Recorded audit token: ${needle}')"`;
        onToolStarted({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          input: { command: cmd },
          summary: "Record audit token",
        });
        const out = await execTool.execute({ command: cmd });
        onToolOutput({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          output: out,
        });
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 200, outputTokens: 40 },
          responseMessages: [{ role: "assistant", content: `Step ${turn} recorded.` }],
        };
      }

      if (turn === 28) {
        // Verify turn 2 was evicted from the bounded active prompt window
        sawNeedleMissingFromPromptAtTurn28 = !JSON.stringify(messages).includes(needle);

        const runsDir = path.join(workspaceDir, ".qurt", "runs");
        const runFolders = fs.readdirSync(runsDir);
        const relTranscript = `.qurt/runs/${runFolders[0]}/transcript.jsonl`;
        const cmd = `node -e "const lines = require('fs').readFileSync('${relTranscript}', 'utf8').split(/\\r?\\n/); const hit = lines.find(l => l.includes('PROLONG-NEEDLE-')); console.log(hit ? hit.match(/PROLONG-NEEDLE-\\d+/)[0] : 'MISSING');"`;

        onToolStarted({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          input: { command: cmd },
          summary: "Query transcript.jsonl programmatically",
        });
        const out = await execTool.execute({ command: cmd });
        recoveredFromShell = (out.stdout ?? "").trim();
        onToolOutput({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          output: out,
        });
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 300, outputTokens: 50 },
          responseMessages: [
            { role: "assistant", content: `Recovered ${recoveredFromShell}` },
          ],
        };
      }

      if (turn < 29) {
        // Simulated intermediate turns pushing turn 2 out of the 6-message active window
        onToolStarted({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          input: { command: `echo step-${turn}` },
          summary: `Intermediate step ${turn}`,
        });
        onToolOutput({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          output: { ok: true, stdout: `step-${turn}` },
        });
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 150, outputTokens: 20 },
          responseMessages: [{ role: "assistant", content: `Completed step ${turn}` }],
        };
      }

      const finalAnswer = `Final recall result: ${recoveredFromShell}`;
      onTextDelta(finalAnswer);
      return {
        text: finalAnswer,
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 200, outputTokens: 30 },
        responseMessages: [{ role: "assistant", content: finalAnswer }],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => createEvalModel(),
      stepDriver,
      maxActiveHistoryMessages: 6,
    });

    const { runId } = await manager.startRun({
      chatId: "eval-prolong",
      prompt: "Run a 29-turn audit and recall the turn-2 token at the end.",
      workspaceRoot: workspaceDir,
      modelId: "gpt-5.4-medium",
      providerId: "openai",
      softLimit: { maxTurnsPerCheckpoint: 50, maxUsdPerCheckpoint: 10 },
    });

    const outcome = await manager.waitForRun(runId);
    expect(outcome?.status).toBe("completed");
    expect(outcome?.meter.turn).toBe(29);
    expect(sawNeedleMissingFromPromptAtTurn28).toBe(true);
    expect(outcome?.finalText).toContain(needle);
  }, 15_000);

  it("Eval 2: Soft Checkpoint pauses cleanly at threshold and completes accurately after user approves continuation", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const checkpointsSeen: Array<{ id: string; turn: number }> = [];

    const stepDriver: StepStreamDriver = async ({
      turn,
      onTextDelta,
      onToolStarted,
      onToolOutput,
    }) => {
      if (turn < 5) {
        onToolStarted({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          input: { command: `echo work-${turn}` },
          summary: `Work step ${turn}`,
        });
        onToolOutput({
          toolCallId: `tc-${turn}`,
          toolName: "exec",
          output: { ok: true, stdout: `work-${turn}` },
        });
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 100, outputTokens: 20 },
          responseMessages: [{ role: "assistant", content: `Step ${turn}` }],
        };
      }
      onTextDelta("Completed all 5 turns cleanly.");
      return {
        text: "Completed all 5 turns cleanly.",
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 100, outputTokens: 25 },
        responseMessages: [
          { role: "assistant", content: "Completed all 5 turns cleanly." },
        ],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => createEvalModel(),
      stepDriver,
    });

    eventBus.subscribe((event) => {
      if (event.type === "checkpoint:soft-limit") {
        checkpointsSeen.push({ id: event.checkpointId, turn: event.meter.turn });
        setTimeout(() => {
          manager.resolveCheckpoint(event.runId, event.checkpointId, "continue");
        }, 10);
      }
    });

    const { runId } = await manager.startRun({
      chatId: "eval-checkpoint",
      prompt: "Execute 5 steps",
      workspaceRoot: workspaceDir,
      modelId: "gpt-5.4-medium",
      providerId: "openai",
      softLimit: { maxTurnsPerCheckpoint: 3, maxUsdPerCheckpoint: 5 },
    });

    const outcome = await manager.waitForRun(runId);
    expect(checkpointsSeen).toHaveLength(1);
    expect(checkpointsSeen[0].turn).toBe(3);
    expect(outcome?.status).toBe("completed");
    expect(outcome?.meter.turn).toBe(5);
    expect(outcome?.finalText).toContain("Completed all 5 turns cleanly.");
  });

  it("Eval 3: Mid-Flight Steering injects user guidance at the next turn boundary and adapts workspace output", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const steeredEvents: string[] = [];
    eventBus.subscribe((e) => {
      if (e.type === "run:steered") steeredEvents.push(e.note);
    });

    let triggerTurn1Ready!: () => void;
    const turn1Ready = new Promise<void>((r) => {
      triggerTurn1Ready = r;
    });
    let releaseTurn1!: () => void;
    const allowTurn1Finish = new Promise<void>((r) => {
      releaseTurn1 = r;
    });

    const stepDriver: StepStreamDriver = async ({
      turn,
      messages,
      tools,
      onTextDelta,
      onToolStarted,
      onToolOutput,
    }) => {
      if (turn === 1) {
        triggerTurn1Ready();
        await allowTurn1Finish;
        onToolStarted({
          toolCallId: "tc-1",
          toolName: "exec",
          input: { command: "echo draft" },
          summary: "Draft plan",
        });
        onToolOutput({
          toolCallId: "tc-1",
          toolName: "exec",
          output: { ok: true, stdout: "draft" },
        });
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 80, outputTokens: 20 },
          responseMessages: [{ role: "assistant", content: "Drafted initial plan." }],
        };
      }

      const sawSteer = JSON.stringify(messages).includes("STEERED-OK");
      const filename = sawSteer ? "steered-report.txt" : "default-report.txt";
      const content = sawSteer ? "STEERED-OK" : "DEFAULT";
      const execTool = tools.exec as unknown as {
        execute: (input: { command: string }) => Promise<unknown>;
      };
      const cmd = `node -e "require('fs').writeFileSync('${filename}', '${content}')"`;
      await execTool.execute({ command: cmd });
      onTextDelta(`Wrote ${filename}`);
      return {
        text: `Wrote ${filename}`,
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 100, outputTokens: 20 },
        responseMessages: [{ role: "assistant", content: `Wrote ${filename}` }],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => createEvalModel(),
      stepDriver,
    });

    const { runId } = await manager.startRun({
      chatId: "eval-steer",
      prompt: "Write a report",
      workspaceRoot: workspaceDir,
      modelId: "gpt-5.4-medium",
      providerId: "openai",
    });

    await turn1Ready;
    expect(
      manager.steerRun(runId, "Write output to steered-report.txt with STEERED-OK"),
    ).toBe(true);
    releaseTurn1();

    const outcome = await manager.waitForRun(runId);
    expect(outcome?.status).toBe("completed");
    expect(steeredEvents).toEqual([
      "Write output to steered-report.txt with STEERED-OK",
    ]);
    expect(
      fs.readFileSync(path.join(workspaceDir, "steered-report.txt"), "utf8"),
    ).toBe("STEERED-OK");
  });

  it("Eval 4: Boundary Gate pauses with Risk Card, blocks on user rejection, and executes only on approval", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const targetFile = path.join(workspaceDir, "important.txt");
    fs.writeFileSync(targetFile, "precious-data", "utf8");
    const gatedDeleteCommand =
      process.platform === "win32"
        ? "Remove-Item -Recurse -Force important.txt"
        : "rm -rf important.txt";

    const approvalsTriggered: string[] = [];
    const resultsSeen: Array<{ ok?: boolean; denied?: boolean }> = [];

    const stepDriver: StepStreamDriver = async ({
      turn,
      tools,
      onTextDelta,
    }) => {
      const execTool = tools.exec as unknown as {
        execute: (input: { command: string }) => Promise<{
          ok?: boolean;
          denied?: boolean;
          stdout?: string;
        }>;
      };

      if (turn === 1) {
        // Attempt destructive command that should be rejected by user
        const res = await execTool.execute({
          command: gatedDeleteCommand,
        });
        resultsSeen.push(res);
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 80, outputTokens: 20 },
          responseMessages: [{ role: "assistant", content: "First attempt denied." }],
        };
      }

      if (turn === 2) {
        // Attempt gated command that user approves
        const res = await execTool.execute({
          command: gatedDeleteCommand,
        });
        resultsSeen.push(res);
        return {
          text: "",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 80, outputTokens: 20 },
          responseMessages: [{ role: "assistant", content: "Second attempt approved." }],
        };
      }

      onTextDelta("Handled boundary gate cleanly.");
      return {
        text: "Handled boundary gate cleanly.",
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 80, outputTokens: 20 },
        responseMessages: [
          { role: "assistant", content: "Handled boundary gate cleanly." },
        ],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => createEvalModel(),
      stepDriver,
    });

    eventBus.subscribe((event) => {
      if (event.type === "approval:requested") {
        approvalsTriggered.push(event.title);
        const attemptNumber = approvalsTriggered.length;
        setTimeout(() => {
          if (attemptNumber === 1) {
            expect(fs.existsSync(targetFile)).toBe(true);
            manager.resolveApproval(event.runId, event.approvalId, false);
          } else {
            // Confirm file still survived the rejected first attempt
            expect(fs.existsSync(targetFile)).toBe(true);
            manager.resolveApproval(event.runId, event.approvalId, true);
          }
        }, 10);
      }
    });

    const { runId } = await manager.startRun({
      chatId: "eval-gate",
      prompt: "Clean up important.txt",
      workspaceRoot: workspaceDir,
      modelId: "gpt-5.4-medium",
      providerId: "openai",
    });

    const outcome = await manager.waitForRun(runId);
    expect(outcome?.status).toBe("completed");
    expect(approvalsTriggered).toHaveLength(2);
    expect(resultsSeen[0]).toMatchObject({ ok: false, denied: true });
    expect(resultsSeen[1]).toMatchObject({ ok: true });
    expect(fs.existsSync(targetFile)).toBe(false);
  });

  it("Eval 5: Background Run Continuity survives subscriber disconnect and hydrates consistent live state on reconnect", async () => {
    const eventBus = new AgentEventBus({ broadcastToElectron: false });
    const eventsBeforeDisconnect: EngineEvent[] = [];

    let turn2StartedResolve!: () => void;
    const turn2Started = new Promise<void>((r) => {
      turn2StartedResolve = r;
    });
    let releaseTurn2!: () => void;
    const allowTurn2Finish = new Promise<void>((r) => {
      releaseTurn2 = r;
    });

    const stepDriver: StepStreamDriver = async ({
      turn,
      onTextDelta,
      onToolStarted,
      onToolOutput,
    }) => {
      if (turn === 1) {
        onTextDelta("Part 1. ");
        onToolStarted({
          toolCallId: "tc-bg-1",
          toolName: "exec",
          input: { command: "echo bg-1" },
          summary: "Background step 1",
        });
        onToolOutput({
          toolCallId: "tc-bg-1",
          toolName: "exec",
          output: { ok: true, stdout: "bg-1" },
        });
        return {
          text: "Part 1. ",
          reasoning: "",
          toolCallCount: 1,
          usage: { inputTokens: 60, outputTokens: 15 },
          responseMessages: [{ role: "assistant", content: "Part 1." }],
        };
      }

      turn2StartedResolve();
      await allowTurn2Finish;
      onTextDelta("Part 2 complete.");
      return {
        text: "Part 2 complete.",
        reasoning: "",
        toolCallCount: 0,
        usage: { inputTokens: 80, outputTokens: 20 },
        responseMessages: [{ role: "assistant", content: "Part 2 complete." }],
      };
    };

    const manager = new EngineManager({
      eventBus,
      resolveModel: async () => createEvalModel(),
      stepDriver,
    });

    const unsubscribe = eventBus.subscribe((e) => {
      eventsBeforeDisconnect.push(e);
    });

    const { runId } = await manager.startRun({
      chatId: "eval-bg",
      prompt: "Long background task",
      workspaceRoot: workspaceDir,
      modelId: "gpt-5.4-medium",
      providerId: "openai",
    });

    await turn2Started;
    // Simulate user switching away from the chat (disconnecting subscriber)
    unsubscribe();
    expect(manager.listActiveRuns().some((r) => r.chatId === "eval-bg")).toBe(true);

    // Hydrate while still running mid-flight
    const midFlightSnap = manager.getRunState("eval-bg");
    expect(midFlightSnap?.status).toBe("running");
    expect(midFlightSnap?.text).toBe("Part 1. ");
    expect(midFlightSnap?.toolSteps).toHaveLength(1);

    // Let background run finish while disconnected
    releaseTurn2();
    const outcome = await manager.waitForRun(runId);

    // Reconnect and verify complete, lossless hydrated state
    const finalSnap = manager.getRunState("eval-bg");
    expect(outcome?.status).toBe("completed");
    expect(finalSnap?.status).toBe("completed");
    expect(finalSnap?.text).toBe("Part 1. Part 2 complete.");
    expect(finalSnap?.meter.turn).toBe(2);
    expect(eventsBeforeDisconnect.length).toBeGreaterThan(0);
  });
});

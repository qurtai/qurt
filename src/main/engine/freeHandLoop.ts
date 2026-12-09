import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  streamText,
  tool,
  zodSchema,
  type LanguageModel,
  type ModelMessage,
  type ToolSet,
} from "ai";
import { z } from "zod";
import type {
  EngineEvent,
  HarnessMode,
  SoftLimitConfig,
  StartRunRequest,
  UsageMeterSnapshot,
} from "../../shared/engine/types";
import type { ResolvedProviderModel } from "../auth/providerRegistry";
import { fetchUrl } from "../services/fetchService";
import { runReadFile } from "../services/fileReader";
import { executeLocalWebSearch } from "./localSearch";
import { evaluateShellCommand, validateWorkspacePath } from "./policyGate";
import { ProLongLog } from "./proLongLog";
import { buildRuntimePrompt } from "./runtimePrompt";
import { runScopedShell } from "./shellRunner";
import { UsageMeter } from "./usageMeter";

const MAX_ACTIVE_HISTORY_MESSAGES = 14;

export interface StepUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
}

export interface StepExecutionResult {
  text: string;
  reasoning: string;
  toolCallCount: number;
  usage: StepUsage;
  responseMessages: ModelMessage[];
}

export interface StepStreamDriverInput {
  turn: number;
  model: LanguageModel;
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  providerOptions?: Record<string, Record<string, unknown>>;
  abortSignal: AbortSignal;
  onTextDelta: (delta: string) => void;
  onReasoningDelta: (delta: string) => void;
  onToolStarted: (call: {
    toolCallId: string;
    toolName: string;
    input: unknown;
    summary: string;
  }) => void;
  onToolOutput: (res: {
    toolCallId: string;
    toolName: string;
    output: unknown;
    isError?: boolean;
  }) => void;
}

export type StepStreamDriver = (
  input: StepStreamDriverInput,
) => Promise<StepExecutionResult>;

export interface ApprovalPromptPayload {
  approvalId: string;
  title: string;
  reason: string;
  commandPreview: string;
  riskLevel: "medium" | "high";
}

export interface CheckpointPromptPayload {
  checkpointId: string;
  reason: "turns" | "cost";
  meter: UsageMeterSnapshot;
}

export interface FreeHandLoopCallbacks {
  emit: (event: EngineEvent) => void;
  requestApproval: (payload: ApprovalPromptPayload) => Promise<boolean>;
  requestCheckpoint: (
    payload: CheckpointPromptPayload,
  ) => Promise<"continue" | "stop">;
  drainSteeringNotes: () => string[];
  hasPendingSteering: () => boolean;
}

export interface RunFreeHandLoopOptions {
  runId: string;
  request: StartRunRequest;
  resolvedModel: ResolvedProviderModel;
  harnessMode: HarnessMode;
  softLimit?: Partial<SoftLimitConfig>;
  shellOverride?: string;
  fallbackRunsDir?: string;
  getSecretsToRedact?: () => string[];
  readAttachmentBase64?: (attachmentId: string) => Promise<string>;
  abortSignal: AbortSignal;
  callbacks: FreeHandLoopCallbacks;
  stepDriver?: StepStreamDriver;
  maxActiveHistoryMessages?: number;
}

export interface FreeHandLoopOutcome {
  status: "completed" | "aborted" | "failed";
  finalText: string;
  meter: UsageMeterSnapshot;
  runDir: string;
  error?: string;
}

function summarizeToolCall(toolName: string, input: unknown): string {
  if (input && typeof input === "object") {
    const record = input as Record<string, unknown>;
    if (typeof record.description === "string" && record.description.trim()) {
      return record.description.trim();
    }
    if (toolName === "exec" && typeof record.command === "string") {
      const cmd = record.command.trim();
      return cmd.length > 80 ? `${cmd.slice(0, 77)}...` : cmd;
    }
    if (typeof record.query === "string" && record.query.trim()) {
      return `Search: ${record.query.trim()}`;
    }
    if (typeof record.path === "string" && record.path.trim()) {
      return `${toolName}: ${record.path.trim()}`;
    }
    if (typeof record.url === "string" && record.url.trim()) {
      return `Fetch ${record.url.trim()}`;
    }
  }
  return toolName.replace(/_/g, " ");
}

export const defaultStepStreamDriver: StepStreamDriver = async ({
  model,
  system,
  messages,
  tools,
  providerOptions,
  abortSignal,
  onTextDelta,
  onReasoningDelta,
  onToolStarted,
  onToolOutput,
}) => {
  const result = streamText({
    model,
    system,
    messages,
    tools,
    providerOptions: providerOptions as Parameters<typeof streamText>[0]["providerOptions"],
    abortSignal,
  });

  let text = "";
  let reasoning = "";
  let toolCallCount = 0;
  let usage: StepUsage = {};

  for await (const part of result.fullStream) {
    switch (part.type) {
      case "text-delta":
        if (part.text) {
          text += part.text;
          onTextDelta(part.text);
        }
        break;
      case "reasoning-delta":
        if (part.text) {
          reasoning += part.text;
          onReasoningDelta(part.text);
        }
        break;
      case "tool-call":
        toolCallCount += 1;
        onToolStarted({
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: part.input,
          summary: summarizeToolCall(part.toolName, part.input),
        });
        break;
      case "tool-result":
        onToolOutput({
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          output: part.output,
          isError: false,
        });
        break;
      case "tool-error":
        onToolOutput({
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          output:
            part.error instanceof Error ? part.error.message : String(part.error),
          isError: true,
        });
        break;
      case "finish-step": {
        const stepUsage = part.usage;
        usage = {
          inputTokens: stepUsage?.inputTokens ?? 0,
          outputTokens: stepUsage?.outputTokens ?? 0,
          cachedInputTokens:
            stepUsage?.inputTokenDetails?.cacheReadTokens ??
            stepUsage?.cachedInputTokens ??
            0,
        };
        break;
      }
      case "error":
        throw part.error instanceof Error
          ? part.error
          : new Error(String(part.error));
    }
  }

  let responseMessages: ModelMessage[] = [];
  try {
    const response = await result.response;
    responseMessages = (response.messages ?? []) as ModelMessage[];
  } catch {
    if (text) {
      responseMessages = [{ role: "assistant", content: text }];
    }
  }

  return {
    text,
    reasoning,
    toolCallCount,
    usage,
    responseMessages,
  };
};

function buildEngineToolSet(params: {
  runId: string;
  chatId: string;
  workspaceRoot?: string;
  harnessMode: HarnessMode;
  hasNativeWebSearch: boolean;
  nativeTools: ToolSet;
  shellOverride?: string;
  log: ProLongLog;
  getTurn: () => number;
  abortSignal: AbortSignal;
  callbacks: FreeHandLoopCallbacks;
}): ToolSet {
  const execInputSchema = z.object({
    command: z
      .string()
      .min(1)
      .describe("Shell command or inline script to execute inside the workspace."),
    timeoutSec: z
      .number()
      .int()
      .min(1)
      .max(600)
      .optional()
      .describe("Optional timeout in seconds (default 60, max 600)."),
    cwd: z
      .string()
      .optional()
      .describe("Optional subdirectory relative to workspaceRoot."),
    description: z
      .string()
      .optional()
      .describe("Short plain-English summary of what this command does."),
  });

  const tools: Record<string, unknown> = {
    ...params.nativeTools,
    exec: tool({
      description:
        "Run a workspace-scoped shell command or script. Stay inside workspaceRoot and choose timeoutSec appropriately (default 60s, max 600s).",
      inputSchema: zodSchema(execInputSchema),
      execute: async (input) => {
        const policy = evaluateShellCommand({
          command: input.command,
          cwd: input.cwd,
          workspaceRoot: params.workspaceRoot,
        });

        if (policy.decision === "deny") {
          params.log.append(params.getTurn(), "approval", {
            tool: "exec",
            decision: "denied-by-policy",
            command: input.command,
            reason: policy.reason,
          });
          return {
            ok: false,
            denied: true,
            reason: policy.reason,
          };
        }

        if (policy.decision === "ask") {
          const approvalId = `apr_${crypto.randomUUID().slice(0, 8)}`;
          const approvalPayload: ApprovalPromptPayload = {
            approvalId,
            title: policy.title,
            reason: policy.reason,
            commandPreview: policy.commandPreview,
            riskLevel: policy.riskLevel,
          };
          params.callbacks.emit({
            type: "approval:requested",
            runId: params.runId,
            chatId: params.chatId,
            ...approvalPayload,
          });
          const approved = await params.callbacks.requestApproval(approvalPayload);
          params.log.append(params.getTurn(), "approval", {
            tool: "exec",
            approvalId,
            decision: approved ? "approved-by-user" : "rejected-by-user",
            command: input.command,
          });
          if (!approved) {
            return {
              ok: false,
              denied: true,
              reason: "User declined to run this command.",
            };
          }
        }

        const resolvedCwd = input.cwd?.trim()
          ? validateWorkspacePath(input.cwd, params.workspaceRoot!).resolvedPath!
          : params.workspaceRoot!;

        const shellResult = await runScopedShell({
          command: input.command,
          cwd: resolvedCwd,
          timeoutSec: input.timeoutSec,
          shellOverride: params.shellOverride,
          signal: params.abortSignal,
        });

        return {
          ok: shellResult.exitCode === 0 && !shellResult.timedOut && !shellResult.aborted,
          exitCode: shellResult.exitCode,
          stdout: shellResult.stdout,
          stderr: shellResult.stderr,
          durationMs: shellResult.durationMs,
          timedOut: shellResult.timedOut,
          aborted: shellResult.aborted,
          truncated: shellResult.truncated,
        };
      },
    }),
  };

  if (!params.hasNativeWebSearch) {
    tools.web_search = tool({
      description:
        "Search the public web for up-to-date facts and documentation.",
      inputSchema: zodSchema(
        z.object({
          query: z.string().min(1).describe("Search query"),
        }),
      ),
      execute: async ({ query }) => {
        const results = await executeLocalWebSearch(query);
        return { query, results };
      },
    });

    tools.web_fetch = tool({
      description: "Fetch and extract readable markdown content from a public HTTP/HTTPS URL.",
      inputSchema: zodSchema(
        z.object({
          url: z.string().url().describe("Public http:// or https:// URL to fetch"),
        }),
      ),
      execute: async ({ url }) => {
        return fetchUrl(url);
      },
    });
  }

  if (params.harnessMode === "guided") {
    tools.read_file = tool({
      description:
        "Read a file inside the workspace (supports text, markdown, JSON, PDF, DOCX, RTF).",
      inputSchema: zodSchema(
        z.object({
          path: z.string().min(1).describe("Relative path inside workspaceRoot"),
        }),
      ),
      execute: async ({ path: relPath }) => {
        if (!params.workspaceRoot?.trim()) {
          return { error: "No workspace folder is selected." };
        }
        return runReadFile({
          path: relPath,
          workspaceRoot: params.workspaceRoot,
        });
      },
    });

    tools.write_file = tool({
      description: "Write UTF-8 text content to a file inside workspaceRoot.",
      inputSchema: zodSchema(
        z.object({
          path: z.string().min(1).describe("Relative path inside workspaceRoot"),
          content: z.string().describe("Full UTF-8 text content to write"),
        }),
      ),
      execute: async ({ path: targetPath, content }) => {
        if (!params.workspaceRoot?.trim()) {
          return { ok: false, error: "No workspace folder is selected." };
        }
        const check = validateWorkspacePath(targetPath, params.workspaceRoot);
        if (!check.ok || !check.resolvedPath) {
          return { ok: false, error: check.reason ?? "Path escapes workspaceRoot." };
        }
        fs.mkdirSync(path.dirname(check.resolvedPath), { recursive: true });
        fs.writeFileSync(check.resolvedPath, content, "utf8");
        return {
          ok: true,
          path: targetPath,
          bytesWritten: Buffer.byteLength(content, "utf8"),
        };
      },
    });

    tools.search_transcript = tool({
      description:
        "Search earlier entries in the append-only PRO-LONG transcript.jsonl log.",
      inputSchema: zodSchema(
        z.object({
          query: z.string().min(1).describe("Substring or regex pattern to match"),
          regex: z.boolean().optional().describe("Treat query as a regex"),
          maxMatches: z.number().int().min(1).max(100).optional(),
        }),
      ),
      execute: async ({ query, regex, maxMatches }) => {
        const matches = params.log.search(query, { regex, maxMatches });
        return {
          totalMatches: matches.length,
          matches: matches.map((m) => ({
            line: m.line,
            seq: m.seq,
            turn: m.turn,
            kind: m.kind,
            excerpt: m.excerpt,
          })),
        };
      },
    });
  }

  return tools as ToolSet;
}

async function buildInitialUserMessage(
  request: StartRunRequest,
  readAttachmentBase64?: (id: string) => Promise<string>,
): Promise<ModelMessage> {
  if (!request.attachments?.length || !readAttachmentBase64) {
    return { role: "user", content: request.prompt };
  }

  const parts: Array<
    | { type: "text"; text: string }
    | { type: "file"; data: string; mediaType: string; filename?: string }
  > = [];

  if (request.prompt.trim()) {
    parts.push({ type: "text", text: request.prompt });
  }

  for (const attachment of request.attachments) {
    try {
      const base64 = await readAttachmentBase64(attachment.id);
      parts.push({
        type: "file",
        data: base64,
        mediaType: attachment.mediaType,
        filename: attachment.name,
      });
    } catch {
      parts.push({
        type: "text",
        text: `[Attachment "${attachment.name}" could not be read.]`,
      });
    }
  }

  return {
    role: "user",
    content: parts as ModelMessage["content"],
  } as ModelMessage;
}

function windowMessages(
  messages: ModelMessage[],
  maxMessages: number,
): ModelMessage[] {
  if (messages.length <= maxMessages) {
    return messages;
  }
  // Always keep the initial user request plus the most recent turns.
  const first = messages[0];
  const tail = messages.slice(-(maxMessages - 1));
  return [first, ...tail];
}

export async function runFreeHandLoop(
  options: RunFreeHandLoopOptions,
): Promise<FreeHandLoopOutcome> {
  const { runId, request, resolvedModel, harnessMode, abortSignal, callbacks } =
    options;
  const startedAt = new Date().toISOString();
  const maxActiveHistory =
    options.maxActiveHistoryMessages ?? MAX_ACTIVE_HISTORY_MESSAGES;

  const proLongLog = new ProLongLog({
    runId,
    workspaceRoot: request.workspaceRoot,
    fallbackBaseDir: options.fallbackRunsDir,
    getSecretsToRedact: options.getSecretsToRedact,
  });

  const meter = new UsageMeter({
    billingKind: resolvedModel.billingKind,
    billingLabel: resolvedModel.billingLabel,
    contextWindowTokens: resolvedModel.contextWindowTokens,
    pricing: resolvedModel.pricing,
    softLimit: options.softLimit ?? request.softLimit,
  });

  const baseSystemPrompt = buildRuntimePrompt({
    harnessMode,
    workspaceRoot: request.workspaceRoot,
    contextPath: proLongLog.contextPath,
    transcriptPath: proLongLog.transcriptPath,
    hasNativeWebSearch: resolvedModel.hasNativeWebSearch,
    shellName: options.shellOverride,
  });

  let currentTurn = 0;

  const tools = buildEngineToolSet({
    runId,
    chatId: request.chatId,
    workspaceRoot: request.workspaceRoot,
    harnessMode,
    hasNativeWebSearch: resolvedModel.hasNativeWebSearch,
    nativeTools: resolvedModel.nativeTools,
    shellOverride: options.shellOverride,
    log: proLongLog,
    getTurn: () => currentTurn,
    abortSignal,
    callbacks,
  });

  const writeMeta = (status: string) => {
    proLongLog.writeMeta({
      runId,
      chatId: request.chatId,
      providerId: request.providerId,
      modelId: request.modelId,
      harnessMode,
      workspaceRoot: request.workspaceRoot,
      startedAt,
      updatedAt: new Date().toISOString(),
      status,
      meter: meter.snapshot(),
    });
  };

  callbacks.emit({
    type: "run:started",
    runId,
    chatId: request.chatId,
    harnessMode,
    timestamp: startedAt,
  });
  writeMeta("running");

  const workingMessages: ModelMessage[] = [];
  if (request.priorMessages?.length) {
    for (const prior of request.priorMessages.slice(-8)) {
      workingMessages.push({ role: prior.role, content: prior.text });
    }
  }
  workingMessages.push(
    await buildInitialUserMessage(request, options.readAttachmentBase64),
  );
  proLongLog.append(0, "user", { content: request.prompt });

  const stepDriver = options.stepDriver ?? defaultStepStreamDriver;
  let finalText = "";

  try {
    while (true) {
      if (abortSignal.aborted) {
        const snap = meter.snapshot();
        writeMeta("aborted");
        callbacks.emit({
          type: "run:aborted",
          runId,
          chatId: request.chatId,
          meter: snap,
        });
        return {
          status: "aborted",
          finalText,
          meter: snap,
          runDir: proLongLog.runDir,
        };
      }

      // Soft checkpoint check before starting the next turn
      const softLimitHit = meter.checkSoftLimit();
      if (softLimitHit) {
        const checkpointId = `cp_${crypto.randomUUID().slice(0, 8)}`;
        const snap = meter.snapshot();
        writeMeta("waiting-checkpoint");
        proLongLog.append(currentTurn, "checkpoint", {
          checkpointId,
          reason: softLimitHit,
          turn: snap.turn,
          estimatedCostUsd: snap.estimatedCostUsd,
        });
        callbacks.emit({
          type: "checkpoint:soft-limit",
          runId,
          chatId: request.chatId,
          checkpointId,
          reason: softLimitHit,
          meter: snap,
        });

        const decision = await callbacks.requestCheckpoint({
          checkpointId,
          reason: softLimitHit,
          meter: snap,
        });
        proLongLog.append(currentTurn, "checkpoint", {
          checkpointId,
          decision,
        });

        if (decision === "stop" || abortSignal.aborted) {
          const endSnap = meter.snapshot();
          writeMeta("completed");
          callbacks.emit({
            type: "run:completed",
            runId,
            chatId: request.chatId,
            finalText,
            meter: endSnap,
          });
          return {
            status: "completed",
            finalText,
            meter: endSnap,
            runDir: proLongLog.runDir,
          };
        }

        meter.advanceCheckpoint();
        writeMeta("running");
      }

      // Drain mid-flight steering notes queued for this turn boundary
      const steeringNotes = callbacks.drainSteeringNotes();
      for (const note of steeringNotes) {
        workingMessages.push({
          role: "user",
          content: `[User mid-flight steering]: ${note}`,
        });
        proLongLog.append(currentTurn + 1, "steer", { note });
        callbacks.emit({
          type: "run:steered",
          runId,
          chatId: request.chatId,
          note,
        });
      }

      currentTurn += 1;

      const meterHeader = meter.formatMeterHeader();
      const contextSnippet = proLongLog.readContextSnippet();
      const turnSystem = contextSnippet
        ? `${baseSystemPrompt}\n\n${meterHeader}\n\nCurrent working context (${proLongLog.contextPath}):\n${contextSnippet}`
        : `${baseSystemPrompt}\n\n${meterHeader}`;

      const activeMessages = windowMessages(workingMessages, maxActiveHistory);

      const stepResult = await stepDriver({
        turn: currentTurn,
        model: resolvedModel.model,
        system: turnSystem,
        messages: activeMessages,
        tools,
        providerOptions: resolvedModel.providerOptions,
        abortSignal,
        onTextDelta: (delta) => {
          callbacks.emit({
            type: "text:delta",
            runId,
            chatId: request.chatId,
            delta,
          });
        },
        onReasoningDelta: (delta) => {
          callbacks.emit({
            type: "reasoning:delta",
            runId,
            chatId: request.chatId,
            delta,
          });
        },
        onToolStarted: (call) => {
          proLongLog.append(currentTurn, "tool_call", {
            toolCallId: call.toolCallId,
            tool: call.toolName,
            input: call.input,
          });
          callbacks.emit({
            type: "tool:started",
            runId,
            chatId: request.chatId,
            toolCallId: call.toolCallId,
            toolName: call.toolName,
            summary: call.summary,
            input: call.input,
          });
        },
        onToolOutput: (res) => {
          proLongLog.append(currentTurn, "tool_result", {
            toolCallId: res.toolCallId,
            tool: res.toolName,
            output: res.output,
            isError: Boolean(res.isError),
          });
          callbacks.emit({
            type: "tool:output",
            runId,
            chatId: request.chatId,
            toolCallId: res.toolCallId,
            toolName: res.toolName,
            output: res.output,
            isError: res.isError,
          });
        },
      });

      if (stepResult.reasoning) {
        proLongLog.append(currentTurn, "reasoning", {
          content: stepResult.reasoning,
        });
      }
      if (stepResult.text) {
        finalText = finalText ? `${finalText}\n${stepResult.text}` : stepResult.text;
        proLongLog.append(currentTurn, "assistant", { content: stepResult.text });
      }

      if (stepResult.responseMessages.length > 0) {
        workingMessages.push(...stepResult.responseMessages);
      }

      const snap = meter.recordTurn(stepResult.usage);
      callbacks.emit({
        type: "turn:meter",
        runId,
        chatId: request.chatId,
        meter: snap,
      });
      writeMeta("running");

      if (abortSignal.aborted) {
        writeMeta("aborted");
        callbacks.emit({
          type: "run:aborted",
          runId,
          chatId: request.chatId,
          meter: snap,
        });
        return {
          status: "aborted",
          finalText,
          meter: snap,
          runDir: proLongLog.runDir,
        };
      }

      // Continue loop if the model called tools OR if user queued steering during the turn
      const shouldContinue =
        stepResult.toolCallCount > 0 || callbacks.hasPendingSteering();
      if (!shouldContinue) {
        writeMeta("completed");
        callbacks.emit({
          type: "run:completed",
          runId,
          chatId: request.chatId,
          finalText,
          meter: snap,
        });
        return {
          status: "completed",
          finalText,
          meter: snap,
          runDir: proLongLog.runDir,
        };
      }
    }
  } catch (err) {
    const snap = meter.snapshot();
    if (abortSignal.aborted) {
      writeMeta("aborted");
      callbacks.emit({
        type: "run:aborted",
        runId,
        chatId: request.chatId,
        meter: snap,
      });
      return {
        status: "aborted",
        finalText,
        meter: snap,
        runDir: proLongLog.runDir,
      };
    }

    const message = err instanceof Error ? err.message : String(err);
    proLongLog.append(currentTurn, "error", { error: message });
    writeMeta("failed");
    callbacks.emit({
      type: "run:failed",
      runId,
      chatId: request.chatId,
      error: message,
      meter: snap,
    });
    return {
      status: "failed",
      finalText,
      meter: snap,
      runDir: proLongLog.runDir,
      error: message,
    };
  }
}

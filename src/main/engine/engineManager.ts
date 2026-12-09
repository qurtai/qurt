import crypto from "node:crypto";
import {
  DEFAULT_SOFT_LIMIT,
  type ActiveRunSummary,
  type EngineEvent,
  type HarnessMode,
  type RunStateSnapshot,
  type SoftLimitConfig,
  type StartRunRequest,
} from "../../shared/engine/types";
import type { ResolvedProviderModel } from "../auth/providerRegistry";
import { AgentEventBus } from "./eventBus";
import {
  runFreeHandLoop,
  type FreeHandLoopOutcome,
  type StepStreamDriver,
} from "./freeHandLoop";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

interface ManagedRunRecord {
  runId: string;
  chatId: string;
  abortController: AbortController;
  steeringQueue: string[];
  approvalWaiters: Map<string, Deferred<boolean>>;
  checkpointWaiters: Map<string, Deferred<"continue" | "stop">>;
  state: RunStateSnapshot;
  donePromise: Promise<FreeHandLoopOutcome>;
}

export interface EngineManagerOptions {
  eventBus: AgentEventBus;
  resolveModel: (params: {
    providerId: StartRunRequest["providerId"];
    modelId: string;
    endpointId?: string;
  }) => Promise<ResolvedProviderModel>;
  getDefaultSoftLimit?: () => Partial<SoftLimitConfig> | undefined;
  getDefaultHarnessMode?: () => "auto" | HarnessMode | undefined;
  getShellOverride?: () => string | undefined;
  getSecretsToRedact?: () => string[];
  readAttachmentBase64?: (attachmentId: string) => Promise<string>;
  fallbackRunsDir?: string;
  stepDriver?: StepStreamDriver;
  maxActiveHistoryMessages?: number;
}

const ACTIVE_STATUSES = new Set([
  "running",
  "waiting-approval",
  "waiting-checkpoint",
]);

export class EngineManager {
  private readonly eventBus: AgentEventBus;
  private readonly options: EngineManagerOptions;
  private readonly runsById = new Map<string, ManagedRunRecord>();
  private readonly latestRunIdByChat = new Map<string, string>();

  constructor(options: EngineManagerOptions) {
    this.eventBus = options.eventBus;
    this.options = options;
  }

  async startRun(request: StartRunRequest): Promise<{ runId: string }> {
    const existingId = this.latestRunIdByChat.get(request.chatId);
    if (existingId) {
      const existing = this.runsById.get(existingId);
      if (existing && ACTIVE_STATUSES.has(existing.state.status)) {
        throw new Error("A run is already active for this conversation.");
      }
    }

    const resolvedModel = await this.options.resolveModel({
      providerId: request.providerId,
      modelId: request.modelId,
      endpointId: request.endpointId,
    });

    const configuredDefaultMode = this.options.getDefaultHarnessMode?.();
    const harnessMode: HarnessMode =
      request.harnessMode ??
      (configuredDefaultMode && configuredDefaultMode !== "auto"
        ? configuredDefaultMode
        : resolvedModel.recommendedHarnessMode);

    const defaultSoft = this.options.getDefaultSoftLimit?.();
    const mergedSoftLimit: SoftLimitConfig = {
      maxTurnsPerCheckpoint:
        request.softLimit?.maxTurnsPerCheckpoint ??
        defaultSoft?.maxTurnsPerCheckpoint ??
        DEFAULT_SOFT_LIMIT.maxTurnsPerCheckpoint,
      maxUsdPerCheckpoint:
        request.softLimit?.maxUsdPerCheckpoint ??
        defaultSoft?.maxUsdPerCheckpoint ??
        DEFAULT_SOFT_LIMIT.maxUsdPerCheckpoint,
    };

    const runId = `run_${crypto.randomUUID().slice(0, 12)}`;
    const abortController = new AbortController();
    const startedAt = new Date().toISOString();

    const initialState: RunStateSnapshot = {
      runId,
      chatId: request.chatId,
      status: "running",
      harnessMode,
      startedAt,
      prompt: request.prompt,
      attachments: request.attachments,
      meter: {
        turn: 0,
        elapsedMs: 0,
        inputTokens: 0,
        outputTokens: 0,
        cachedInputTokens: 0,
        contextWindowTokens: resolvedModel.contextWindowTokens,
        estimatedCostUsd: resolvedModel.billingKind === "api-key" ? 0 : null,
        billingLabel: resolvedModel.billingLabel,
        softLimit: mergedSoftLimit,
      },
      text: "",
      reasoning: "",
      toolSteps: [],
      steeringNotes: [],
      pendingApproval: null,
      pendingCheckpoint: null,
    };

    const record: ManagedRunRecord = {
      runId,
      chatId: request.chatId,
      abortController,
      steeringQueue: [],
      approvalWaiters: new Map(),
      checkpointWaiters: new Map(),
      state: initialState,
      donePromise: Promise.resolve({
        status: "completed",
        finalText: "",
        meter: initialState.meter,
        runDir: "",
      }),
    };

    this.runsById.set(runId, record);
    this.latestRunIdByChat.set(request.chatId, runId);

    const handleEvent = (event: EngineEvent) => {
      this.applyEventToState(record.state, event);
      this.eventBus.emit(event);
    };

    record.donePromise = runFreeHandLoop({
      runId,
      request,
      resolvedModel,
      harnessMode,
      softLimit: mergedSoftLimit,
      shellOverride: this.options.getShellOverride?.(),
      fallbackRunsDir: this.options.fallbackRunsDir,
      getSecretsToRedact: this.options.getSecretsToRedact,
      readAttachmentBase64: this.options.readAttachmentBase64,
      abortSignal: abortController.signal,
      stepDriver: this.options.stepDriver,
      maxActiveHistoryMessages: this.options.maxActiveHistoryMessages,
      callbacks: {
        emit: handleEvent,
        requestApproval: (payload) => {
          const waiter = createDeferred<boolean>();
          record.approvalWaiters.set(payload.approvalId, waiter);
          return waiter.promise;
        },
        requestCheckpoint: (payload) => {
          const waiter = createDeferred<"continue" | "stop">();
          record.checkpointWaiters.set(payload.checkpointId, waiter);
          return waiter.promise;
        },
        drainSteeringNotes: () => {
          if (record.steeringQueue.length === 0) return [];
          return record.steeringQueue.splice(0, record.steeringQueue.length);
        },
        hasPendingSteering: () => record.steeringQueue.length > 0,
      },
    });

    return { runId };
  }

  steerRun(runId: string, note: string): boolean {
    const record = this.runsById.get(runId);
    if (!record || !ACTIVE_STATUSES.has(record.state.status)) {
      return false;
    }
    const trimmed = note.trim();
    if (!trimmed) return false;
    record.steeringQueue.push(trimmed);
    return true;
  }

  abortRun(runId: string): boolean {
    const record = this.runsById.get(runId);
    if (!record) return false;
    record.abortController.abort();
    for (const waiter of record.approvalWaiters.values()) {
      waiter.resolve(false);
    }
    record.approvalWaiters.clear();
    for (const waiter of record.checkpointWaiters.values()) {
      waiter.resolve("stop");
    }
    record.checkpointWaiters.clear();
    return true;
  }

  resolveApproval(
    runId: string,
    approvalId: string,
    approved: boolean,
  ): boolean {
    const record = this.runsById.get(runId);
    if (!record) return false;
    const waiter = record.approvalWaiters.get(approvalId);
    if (!waiter) return false;
    record.approvalWaiters.delete(approvalId);
    if (record.state.pendingApproval?.approvalId === approvalId) {
      record.state.pendingApproval = null;
      record.state.status = "running";
    }
    waiter.resolve(approved);
    return true;
  }

  resolveCheckpoint(
    runId: string,
    checkpointId: string,
    action: "continue" | "stop",
  ): boolean {
    const record = this.runsById.get(runId);
    if (!record) return false;
    const waiter = record.checkpointWaiters.get(checkpointId);
    if (!waiter) return false;
    record.checkpointWaiters.delete(checkpointId);
    if (record.state.pendingCheckpoint?.checkpointId === checkpointId) {
      record.state.pendingCheckpoint = null;
      record.state.status = "running";
    }
    waiter.resolve(action);
    return true;
  }

  getRunState(chatId: string): RunStateSnapshot | null {
    const runId = this.latestRunIdByChat.get(chatId);
    if (!runId) return null;
    const record = this.runsById.get(runId);
    if (!record) return null;
    return structuredClone(record.state);
  }

  listActiveRuns(): ActiveRunSummary[] {
    const active: ActiveRunSummary[] = [];
    for (const record of this.runsById.values()) {
      if (ACTIVE_STATUSES.has(record.state.status)) {
        active.push({
          runId: record.runId,
          chatId: record.chatId,
          status: record.state.status,
          meter: structuredClone(record.state.meter),
        });
      }
    }
    return active;
  }

  waitForRun(runId: string): Promise<FreeHandLoopOutcome> | null {
    return this.runsById.get(runId)?.donePromise ?? null;
  }

  private applyEventToState(state: RunStateSnapshot, event: EngineEvent): void {
    switch (event.type) {
      case "run:started":
        state.status = "running";
        state.harnessMode = event.harnessMode;
        state.startedAt = event.timestamp;
        break;
      case "turn:meter":
        state.meter = event.meter;
        break;
      case "text:delta":
        state.text += event.delta;
        break;
      case "reasoning:delta":
        state.reasoning += event.delta;
        break;
      case "tool:started":
        state.toolSteps.push({
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          summary: event.summary,
          input: event.input,
          status: "running",
        });
        break;
      case "tool:output": {
        const step = state.toolSteps.find(
          (s) => s.toolCallId === event.toolCallId,
        );
        if (step) {
          step.output = event.output;
          step.isError = event.isError;
          step.status = event.isError ? "error" : "complete";
        }
        break;
      }
      case "approval:requested":
        state.status = "waiting-approval";
        state.pendingApproval = {
          approvalId: event.approvalId,
          title: event.title,
          reason: event.reason,
          commandPreview: event.commandPreview,
          riskLevel: event.riskLevel,
        };
        break;
      case "checkpoint:soft-limit":
        state.status = "waiting-checkpoint";
        state.meter = event.meter;
        state.pendingCheckpoint = {
          checkpointId: event.checkpointId,
          reason: event.reason,
          meter: event.meter,
        };
        break;
      case "run:steered":
        state.steeringNotes.push(event.note);
        break;
      case "run:completed":
        state.status = "completed";
        state.meter = event.meter;
        state.pendingApproval = null;
        state.pendingCheckpoint = null;
        break;
      case "run:aborted":
        state.status = "aborted";
        state.meter = event.meter;
        state.pendingApproval = null;
        state.pendingCheckpoint = null;
        break;
      case "run:failed":
        state.status = "failed";
        state.meter = event.meter;
        state.error = event.error;
        state.pendingApproval = null;
        state.pendingCheckpoint = null;
        break;
    }
  }
}

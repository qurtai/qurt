import { create } from "zustand";
import type {
  EngineEvent,
  EngineRunStatus,
  RunStateSnapshot,
  StartRunRequest,
} from "@/shared/engine/types";
import { QURT_ATTACHMENT_PREFIX } from "@/shared/attachments";
import type { QurtUIMessage } from "@/types/ui-message";
import { chatService } from "@/services/chat-service";
import { useActiveChatStore } from "./useActiveChatStore";

const ACTIVE_STATUSES = new Set<EngineRunStatus>([
  "running",
  "waiting-approval",
  "waiting-checkpoint",
]);

export function isRunStatusActive(status?: EngineRunStatus): boolean {
  return Boolean(status && ACTIVE_STATUSES.has(status));
}

export function runStateToMessages(run: RunStateSnapshot): QurtUIMessage[] {
  const userParts: QurtUIMessage["parts"] = [];
  if (run.prompt.trim()) {
    userParts.push({ type: "text", text: run.prompt });
  }
  for (const att of run.attachments ?? []) {
    userParts.push({
      type: "file",
      mediaType: att.mediaType,
      filename: att.name,
      url: `${QURT_ATTACHMENT_PREFIX}${att.id}`,
    });
  }

  const userMessage: QurtUIMessage = {
    id: `${run.runId}-user`,
    role: "user",
    parts: userParts,
    metadata: { createdAt: run.startedAt },
  };

  const assistantParts: QurtUIMessage["parts"] = [];
  if (run.reasoning.trim()) {
    assistantParts.push({
      type: "reasoning",
      text: run.reasoning,
      state: isRunStatusActive(run.status) ? "streaming" : "done",
    });
  }

  for (const step of run.toolSteps) {
    if (step.status === "running") {
      assistantParts.push({
        type: "dynamic-tool",
        toolName: step.toolName,
        toolCallId: step.toolCallId,
        state: "input-available",
        input: step.input,
      });
    } else if (step.isError || step.status === "error") {
      assistantParts.push({
        type: "dynamic-tool",
        toolName: step.toolName,
        toolCallId: step.toolCallId,
        state: "output-error",
        input: step.input,
        errorText:
          typeof step.output === "string"
            ? step.output
            : JSON.stringify(step.output ?? "Tool failed"),
      });
    } else {
      assistantParts.push({
        type: "dynamic-tool",
        toolName: step.toolName,
        toolCallId: step.toolCallId,
        state: "output-available",
        input: step.input,
        output: step.output,
      });
    }
  }

  if (run.text.trim()) {
    assistantParts.push({ type: "text", text: run.text });
  }

  const assistantMessage: QurtUIMessage = {
    id: `${run.runId}-assistant`,
    role: "assistant",
    parts: assistantParts,
    metadata: {
      createdAt: run.startedAt,
      totalUsage: {
        inputTokens: run.meter.inputTokens,
        outputTokens: run.meter.outputTokens,
        cachedInputTokens: run.meter.cachedInputTokens,
        totalTokens: run.meter.inputTokens + run.meter.outputTokens,
      },
    },
  };

  return [userMessage, assistantMessage];
}

function applyEvent(
  current: RunStateSnapshot | undefined,
  event: EngineEvent,
): RunStateSnapshot | undefined {
  if (!current) return undefined;
  if (current.runId !== event.runId) return current;

  switch (event.type) {
    case "run:started":
      return {
        ...current,
        status: "running",
        harnessMode: event.harnessMode,
        startedAt: event.timestamp,
      };
    case "turn:meter":
      return { ...current, meter: event.meter };
    case "text:delta":
      return { ...current, text: current.text + event.delta };
    case "reasoning:delta":
      return { ...current, reasoning: current.reasoning + event.delta };
    case "tool:started":
      return {
        ...current,
        toolSteps: [
          ...current.toolSteps,
          {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            summary: event.summary,
            input: event.input,
            status: "running",
          },
        ],
      };
    case "tool:output":
      return {
        ...current,
        toolSteps: current.toolSteps.map((step) =>
          step.toolCallId === event.toolCallId
            ? {
                ...step,
                output: event.output,
                isError: event.isError,
                status: event.isError ? "error" : "complete",
              }
            : step,
        ),
      };
    case "approval:requested":
      return {
        ...current,
        status: "waiting-approval",
        pendingApproval: {
          approvalId: event.approvalId,
          title: event.title,
          reason: event.reason,
          commandPreview: event.commandPreview,
          riskLevel: event.riskLevel,
        },
      };
    case "checkpoint:soft-limit":
      return {
        ...current,
        status: "waiting-checkpoint",
        meter: event.meter,
        pendingCheckpoint: {
          checkpointId: event.checkpointId,
          reason: event.reason,
          meter: event.meter,
        },
      };
    case "run:steered":
      return {
        ...current,
        steeringNotes: [...current.steeringNotes, event.note],
      };
    case "run:completed":
      return {
        ...current,
        status: "completed",
        text: current.text || event.finalText,
        meter: event.meter,
        pendingApproval: null,
        pendingCheckpoint: null,
      };
    case "run:aborted":
      return {
        ...current,
        status: "aborted",
        meter: event.meter,
        pendingApproval: null,
        pendingCheckpoint: null,
      };
    case "run:failed":
      return {
        ...current,
        status: "failed",
        error: event.error,
        meter: event.meter,
        pendingApproval: null,
        pendingCheckpoint: null,
      };
  }
}

async function persistCompletedRun(run: RunStateSnapshot): Promise<void> {
  try {
    const existing = await chatService.getChat(run.chatId);
    if (!existing) return;

    const existingIds = new Set(existing.messages.map((m) => m.id));
    const runMessages = runStateToMessages(run);
    const toAppend = runMessages.filter((m) => !existingIds.has(m.id));
    if (toAppend.length === 0) return;

    const merged = [...existing.messages, ...toAppend];
    const updated = await chatService.saveMessages(run.chatId, merged);

    // Sync active chat store if user is currently viewing this chat
    const activeState = useActiveChatStore.getState();
    if (updated && activeState.activeChat?.id === run.chatId) {
      activeState.setActiveChat(updated);
    }

    // Best-effort conversation memory append
    if (typeof window !== "undefined" && window.qurt?.appendConversation) {
      const ts = new Date().toISOString();
      if (run.prompt.trim()) {
        void window.qurt
          .appendConversation({ role: "user", content: run.prompt, timestamp: ts })
          .catch(() => {});
      }
      if (run.text.trim()) {
        void window.qurt
          .appendConversation({
            role: "assistant",
            content: run.text,
            timestamp: ts,
          })
          .catch(() => {});
      }
    }
  } catch {
    // Persistence errors should not crash the event bus
  }
}

interface EngineStoreState {
  runsByChatId: Record<string, RunStateSnapshot>;
  persistedRunIds: Record<string, boolean>;
  initialized: boolean;
  startListening: () => () => void;
  hydrateChatRun: (chatId: string) => Promise<void>;
  startRun: (request: StartRunRequest) => Promise<string>;
  steerRun: (chatId: string, note: string) => Promise<boolean>;
  abortRun: (chatId: string) => Promise<boolean>;
  resolveApproval: (chatId: string, approved: boolean) => Promise<boolean>;
  resolveCheckpoint: (
    chatId: string,
    action: "continue" | "stop",
  ) => Promise<boolean>;
  clearRunError: (chatId: string) => void;
}

export const useEngineStore = create<EngineStoreState>()((set, get) => ({
  runsByChatId: {},
  persistedRunIds: {},
  initialized: false,

  startListening: () => {
    if (typeof window === "undefined" || !window.qurt?.engine) {
      return () => {};
    }

    const unsubscribe = window.qurt.engine.onEvent((event) => {
      const current = get().runsByChatId[event.chatId];
      if (!current) {
        // Hydrate snapshot from main process if we haven't seen this run yet
        void get().hydrateChatRun(event.chatId);
        return;
      }

      const next = applyEvent(current, event);
      if (!next) return;

      set((state) => ({
        runsByChatId: {
          ...state.runsByChatId,
          [event.chatId]: next,
        },
      }));

      if (
        (event.type === "run:completed" ||
          event.type === "run:aborted" ||
          event.type === "run:failed") &&
        !get().persistedRunIds[next.runId]
      ) {
        set((state) => ({
          persistedRunIds: { ...state.persistedRunIds, [next.runId]: true },
        }));
        void persistCompletedRun(next);
      }
    });

    // Hydrate any already-active runs in main process (e.g. after HMR / reload)
    void window.qurt.engine
      .listActiveRuns()
      .then(async (activeRuns) => {
        for (const summary of activeRuns) {
          await get().hydrateChatRun(summary.chatId);
        }
        set({ initialized: true });
      })
      .catch(() => {
        set({ initialized: true });
      });

    return unsubscribe;
  },

  hydrateChatRun: async (chatId) => {
    if (typeof window === "undefined" || !window.qurt?.engine || !chatId) {
      return;
    }
    const snapshot = await window.qurt.engine.getRunState(chatId);
    if (!snapshot) return;
    set((state) => ({
      runsByChatId: {
        ...state.runsByChatId,
        [chatId]: snapshot,
      },
    }));
  },

  startRun: async (request) => {
    if (typeof window === "undefined" || !window.qurt?.engine) {
      throw new Error("Desktop engine is not available.");
    }
    const { runId } = await window.qurt.engine.startRun(request);
    const snapshot = await window.qurt.engine.getRunState(request.chatId);
    if (snapshot) {
      set((state) => ({
        runsByChatId: {
          ...state.runsByChatId,
          [request.chatId]: snapshot,
        },
      }));
    }
    return runId;
  },

  steerRun: async (chatId, note) => {
    const run = get().runsByChatId[chatId];
    if (!run || !window.qurt?.engine) return false;
    return window.qurt.engine.steerRun(run.runId, note);
  },

  abortRun: async (chatId) => {
    const run = get().runsByChatId[chatId];
    if (!run || !window.qurt?.engine) return false;
    return window.qurt.engine.abortRun(run.runId);
  },

  resolveApproval: async (chatId, approved) => {
    const run = get().runsByChatId[chatId];
    const pending = run?.pendingApproval;
    if (!run || !pending || !window.qurt?.engine) return false;
    const ok = await window.qurt.engine.resolveApproval(
      run.runId,
      pending.approvalId,
      approved,
    );
    if (ok) {
      set((state) => ({
        runsByChatId: {
          ...state.runsByChatId,
          [chatId]: {
            ...run,
            status: "running",
            pendingApproval: null,
          },
        },
      }));
    }
    return ok;
  },

  resolveCheckpoint: async (chatId, action) => {
    const run = get().runsByChatId[chatId];
    const pending = run?.pendingCheckpoint;
    if (!run || !pending || !window.qurt?.engine) return false;
    const ok = await window.qurt.engine.resolveCheckpoint(
      run.runId,
      pending.checkpointId,
      action,
    );
    if (ok) {
      set((state) => ({
        runsByChatId: {
          ...state.runsByChatId,
          [chatId]: {
            ...run,
            status: "running",
            pendingCheckpoint: null,
          },
        },
      }));
    }
    return ok;
  },

  clearRunError: (chatId) => {
    const run = get().runsByChatId[chatId];
    if (!run) return;
    set((state) => ({
      runsByChatId: {
        ...state.runsByChatId,
        [chatId]: { ...run, error: undefined },
      },
    }));
  },
}));

import { ipcRenderer, type IpcRendererEvent } from "electron";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type {
  ActiveRunSummary,
  EngineEvent,
  RunStateSnapshot,
  StartRunRequest,
} from "../../shared/engine/types";

export const engineApi = {
  startRun: (request: StartRunRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.ENGINE_START_RUN, request) as Promise<{
      runId: string;
    }>,
  steerRun: (runId: string, note: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.ENGINE_STEER_RUN, {
      runId,
      note,
    }) as Promise<boolean>,
  abortRun: (runId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.ENGINE_ABORT_RUN, {
      runId,
    }) as Promise<boolean>,
  resolveApproval: (runId: string, approvalId: string, approved: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.ENGINE_RESOLVE_APPROVAL, {
      runId,
      approvalId,
      approved,
    }) as Promise<boolean>,
  resolveCheckpoint: (
    runId: string,
    checkpointId: string,
    action: "continue" | "stop",
  ) =>
    ipcRenderer.invoke(IPC_CHANNELS.ENGINE_RESOLVE_CHECKPOINT, {
      runId,
      checkpointId,
      action,
    }) as Promise<boolean>,
  getRunState: (chatId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.ENGINE_GET_RUN_STATE,
      chatId,
    ) as Promise<RunStateSnapshot | null>,
  listActiveRuns: () =>
    ipcRenderer.invoke(
      IPC_CHANNELS.ENGINE_LIST_ACTIVE_RUNS,
    ) as Promise<ActiveRunSummary[]>,
  onEvent: (callback: (event: EngineEvent) => void): (() => void) => {
    const handler = (_ipcEvent: IpcRendererEvent, event: EngineEvent) => {
      callback(event);
    };
    ipcRenderer.on(IPC_CHANNELS.ENGINE_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.ENGINE_EVENT, handler);
    };
  },
};

export type EngineBridgeApi = typeof engineApi;

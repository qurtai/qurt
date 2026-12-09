import { ipcMain } from "electron";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import {
  AbortRunRequestSchema,
  ResolveApprovalRequestSchema,
  ResolveCheckpointRequestSchema,
  StartRunRequestSchema,
  SteerRunRequestSchema,
} from "../../shared/engine/types";
import type { EngineManager } from "../engine/engineManager";

export function registerEngineIpc(engineManager: EngineManager): void {
  ipcMain.handle(IPC_CHANNELS.ENGINE_START_RUN, (_event, rawInput: unknown) => {
    const input = StartRunRequestSchema.parse(rawInput);
    return engineManager.startRun(input);
  });

  ipcMain.handle(IPC_CHANNELS.ENGINE_STEER_RUN, (_event, rawInput: unknown) => {
    const input = SteerRunRequestSchema.parse(rawInput);
    return engineManager.steerRun(input.runId, input.note);
  });

  ipcMain.handle(IPC_CHANNELS.ENGINE_ABORT_RUN, (_event, rawInput: unknown) => {
    const input = AbortRunRequestSchema.parse(rawInput);
    return engineManager.abortRun(input.runId);
  });

  ipcMain.handle(
    IPC_CHANNELS.ENGINE_RESOLVE_APPROVAL,
    (_event, rawInput: unknown) => {
      const input = ResolveApprovalRequestSchema.parse(rawInput);
      return engineManager.resolveApproval(
        input.runId,
        input.approvalId,
        input.approved,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.ENGINE_RESOLVE_CHECKPOINT,
    (_event, rawInput: unknown) => {
      const input = ResolveCheckpointRequestSchema.parse(rawInput);
      return engineManager.resolveCheckpoint(
        input.runId,
        input.checkpointId,
        input.action,
      );
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.ENGINE_GET_RUN_STATE,
    (_event, chatId: unknown) => {
      if (typeof chatId !== "string" || !chatId.trim()) {
        return null;
      }
      return engineManager.getRunState(chatId.trim());
    },
  );

  ipcMain.handle(IPC_CHANNELS.ENGINE_LIST_ACTIVE_RUNS, () => {
    return engineManager.listActiveRuns();
  });
}

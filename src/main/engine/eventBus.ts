import { BrowserWindow } from "electron";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type { EngineEvent } from "../../shared/engine/types";

export type EngineEventListener = (event: EngineEvent) => void;

export class AgentEventBus {
  private readonly listeners = new Set<EngineEventListener>();
  private readonly broadcastToElectron: boolean;

  constructor(options?: { broadcastToElectron?: boolean }) {
    this.broadcastToElectron = options?.broadcastToElectron ?? true;
  }

  subscribe(listener: EngineEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(event: EngineEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate listener failures
      }
    }

    if (this.broadcastToElectron) {
      try {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send(IPC_CHANNELS.ENGINE_EVENT, event);
          }
        }
      } catch {
        // Safe when running outside Electron (tests/evals)
      }
    }
  }
}

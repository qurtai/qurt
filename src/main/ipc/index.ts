import { registerShellIpc } from "./shell.ipc";
import { registerAppIpc } from "./app.ipc";
import { registerAuthIpc, type AuthIpcDeps } from "./auth.ipc";
import { registerEngineIpc } from "./engine.ipc";
import { registerTerminalIpc } from "./terminal.ipc";
import { registerBrowserIpc } from "./browser.ipc";
import { registerFilePatchIpc } from "./filePatch.ipc";
import { registerCheckpointIpc } from "./checkpoint.ipc";
import { registerFetchIpc } from "./fetch.ipc";
import { registerReadFileIpc } from "./readFile.ipc";
import { registerUpdateIpc } from "./update.ipc";
import type { EngineManager } from "../engine/engineManager";

export interface RuntimeIpcDeps extends AuthIpcDeps {
  engineManager: EngineManager;
}

export function registerAllIpc(deps: RuntimeIpcDeps): void {
  registerShellIpc();
  registerAppIpc();
  registerAuthIpc(deps);
  registerEngineIpc(deps.engineManager);
  registerTerminalIpc();
  registerBrowserIpc();
  registerFilePatchIpc();
  registerCheckpointIpc();
  registerFetchIpc();
  registerReadFileIpc();
  registerUpdateIpc();
}

/// <reference types="@electron-forge/plugin-vite/forge-vite-env" />
import log from "./logger";
import { app, BrowserWindow } from "electron";
import squirrelStartup from "electron-squirrel-startup";
import { UpdateSourceType, updateElectronApp } from "update-electron-app";

if (squirrelStartup) app.quit();
import { createMainWindow, getMainWindow } from "./windows/mainWindow";
import { registerAllIpc } from "./ipc";
import { ensureMemoryFilesystem } from "./services/memoryStore";
import { getStore } from "./services/appStore";
import { ElectronFileStore } from "./services/fileStore";
import { notifyUpdateReady, setMainWindowGetter } from "./ipc/update.ipc";
import { SecretVault } from "./auth/secretVault";
import { ChatGptOAuthService } from "./auth/chatgptOAuth";
import { LocalDiscoveryService } from "./auth/localDiscovery";
import { ProviderRegistry } from "./auth/providerRegistry";
import { AgentEventBus } from "./engine/eventBus";
import { EngineManager } from "./engine/engineManager";
import type { HarnessMode, SoftLimitConfig } from "../shared/engine/types";

const GITHUB_REPOSITORY = "qurtai/qurt";

function setupAutoUpdates(): void {
  if (!app.isPackaged) {
    return;
  }

  setMainWindowGetter(() => getMainWindow());

  updateElectronApp({
    updateSource: {
      type: UpdateSourceType.ElectronPublicUpdateService,
      repo: GITHUB_REPOSITORY,
    },
    updateInterval: "24 hours",
    notifyUser: true,
    onNotifyUser: () => {
      notifyUpdateReady();
    },
  });
}

function createRuntimeServices() {
  const store = getStore();
  const fileStore = new ElectronFileStore(store);

  const vault = new SecretVault();
  vault.migrateLegacyPlaintextKeys(store);

  const chatgptOAuth = new ChatGptOAuthService({ vault });
  const localDiscovery = new LocalDiscoveryService({ store, vault });
  const providerRegistry = new ProviderRegistry({
    vault,
    chatgptOAuth,
    localDiscovery,
  });

  const eventBus = new AgentEventBus({ broadcastToElectron: true });
  const engineManager = new EngineManager({
    eventBus,
    resolveModel: (params) => providerRegistry.resolveModel(params),
    getDefaultSoftLimit: () => {
      const settings = store.get("settings") as
        | { softLimit?: Partial<SoftLimitConfig> }
        | undefined;
      return settings?.softLimit;
    },
    getDefaultHarnessMode: () => {
      const settings = store.get("settings") as
        | { harnessMode?: "auto" | HarnessMode }
        | undefined;
      return settings?.harnessMode;
    },
    getShellOverride: () => {
      const settings = store.get("settings") as
        | { terminalShell?: string }
        | undefined;
      return settings?.terminalShell;
    },
    getSecretsToRedact: () => vault.listSecretValuesForRedaction(),
    readAttachmentBase64: (id) => fileStore.readAttachment(id),
  });

  return {
    vault,
    chatgptOAuth,
    localDiscovery,
    providerRegistry,
    engineManager,
  };
}

app.whenReady().then(async () => {
  log.info("App starting");
  await ensureMemoryFilesystem();
  const runtime = createRuntimeServices();
  registerAllIpc(runtime);
  setupAutoUpdates();
  await createMainWindow();
  log.info("App ready");
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});

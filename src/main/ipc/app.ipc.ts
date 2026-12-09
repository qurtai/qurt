import { ipcMain } from "electron";
import { getStore } from "../services/appStore";
import { ElectronFileStore, type SaveAttachmentInput } from "../services/fileStore";
import {
  readCoreMemory,
  appendConversation,
  runMemoryCommand,
  type ConversationEntry,
  type MemoryCommandInput,
} from "../services/memoryStore";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import { DEFAULT_SOFT_LIMIT } from "../../shared/engine/types";

export function registerAppIpc(): void {
  const store = getStore();
  const fileStore = new ElectronFileStore(store);

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, () => {
    return store.get("settings", {
      providers: {},
      activeModel: "",
      activeProviderId: "",
      activeEndpointId: "",
      hasSeenOnboarding: false,
      theme: "dark",
      browserAllowedHosts: [],
      terminalShell: "",
      harnessMode: "auto",
      softLimit: DEFAULT_SOFT_LIMIT,
    });
  });

  ipcMain.handle(IPC_CHANNELS.SAVE_SETTINGS, (_event, settings: unknown) => {
    store.set("settings", settings);
    return true;
  });

  ipcMain.handle(
    IPC_CHANNELS.SAVE_ATTACHMENT,
    (_event, input: SaveAttachmentInput) => {
      return fileStore.saveAttachment(input);
    },
  );

  ipcMain.handle(IPC_CHANNELS.READ_ATTACHMENT, (_event, attachmentId: string) => {
    return fileStore.readAttachment(attachmentId);
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_ATTACHMENT, (_event, attachmentId: string) => {
    return fileStore.openAttachment(attachmentId);
  });

  ipcMain.handle(
    IPC_CHANNELS.DELETE_ATTACHMENT,
    (_event, attachmentId: string) => {
      return fileStore.deleteAttachment(attachmentId);
    },
  );

  ipcMain.handle(IPC_CHANNELS.MEMORY_READ_CORE, () => readCoreMemory());

  ipcMain.handle(
    IPC_CHANNELS.MEMORY_APPEND_CONVERSATION,
    (_event, entry: ConversationEntry) => appendConversation(entry),
  );

  ipcMain.handle(
    IPC_CHANNELS.MEMORY_RUN_COMMAND,
    (_event, input: MemoryCommandInput) => runMemoryCommand(input),
  );
}

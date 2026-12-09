/// <reference types="vite/client" />

import type { ChatAttachment } from "./renderer/shared/types/chat-attachment";
import type { AuthBridgeApi } from "./preload/api/auth.api";
import type { EngineBridgeApi } from "./preload/api/engine.api";

interface QurtApi {
  getSettings: () => Promise<unknown>;
  saveSettings: (settings: unknown) => Promise<boolean>;
  auth: AuthBridgeApi;
  engine: EngineBridgeApi;
  saveAttachment: (input: {
    name: string;
    mediaType?: string;
    dataBase64: string;
  }) => Promise<ChatAttachment>;
  readAttachment: (attachmentId: string) => Promise<string>;
  openAttachment: (attachmentId: string) => Promise<boolean>;
  deleteAttachment: (attachmentId: string) => Promise<boolean>;
  readCoreMemory: () => Promise<string>;
  appendConversation: (entry: {
    role: "user" | "assistant";
    content: string;
    timestamp: string;
  }) => Promise<void>;
  runMemoryCommand: (input: {
    command: "view" | "create" | "update" | "search";
    path?: string;
    content?: string;
    mode?: "append" | "overwrite";
    query?: string;
  }) => Promise<string>;
  runTerminal: (
    request: import("@/shared/tools/terminal/types").TerminalRunRequest,
  ) => Promise<import("@/shared/tools/terminal/types").TerminalRunResult>;
  openFolderDialog: () => Promise<string | null>;
  openExternal: (url: string) => Promise<void>;
  applyFilePatch: (
    request: import("@/shared/tools/file-patch/types").FilePatchRequest,
  ) => Promise<import("@/shared/tools/file-patch/types").FilePatchResult>;
  restoreCheckpoints: (payload: {
    workspaceRoot: string;
    timestamp: string;
  }) => Promise<{ restored: boolean; error?: string }>;
  listCheckpoints: (payload: { workspaceRoot: string }) => Promise<string[]>;
  createCheckpoint: (payload: {
    workspaceRoot: string;
  }) => Promise<{ created: boolean; timestamp?: string }>;
  browserSetActiveChat: (chatId: string | null) => Promise<void>;
  browserCloseWindow: () => Promise<void>;
  browserExecute: (
    request: import("@/shared/tools/browser/types").BrowserActionRequest,
  ) => Promise<import("@/shared/tools/browser/types").BrowserActionResult>;
  browserGetStatus: () => Promise<{
    activeChatId: string | null;
    hasWindow: boolean;
  }>;
  fetchUrl: (input: {
    url: string;
  }) => Promise<{ content: string; url: string; truncated?: boolean }>;
  readFile: (
    request: import("@/shared/tools/read-file/types").ReadFileRequest,
  ) => Promise<import("@/shared/tools/read-file/types").ReadFileResult>;
  checkForUpdates?: () => Promise<
    { ok: true } | { ok: false; reason: string }
  >;
  applyUpdate?: () => Promise<void>;
  onUpdateReady?: (callback: () => void) => () => void;
  onUpToDate?: (callback: () => void) => () => void;
  platform: string;
}

declare global {
  interface Window {
    qurt: QurtApi;
  }
}

export {};

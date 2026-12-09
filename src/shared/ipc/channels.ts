/**
 * Canonical IPC channel names shared between main and preload.
 * Use these constants to avoid typos and keep contracts in sync.
 */

export const IPC_CHANNELS = {
  // App / settings / attachments
  GET_SETTINGS: "get-settings",
  SAVE_SETTINGS: "save-settings",
  SAVE_ATTACHMENT: "save-attachment",
  READ_ATTACHMENT: "read-attachment",
  OPEN_ATTACHMENT: "open-attachment",
  DELETE_ATTACHMENT: "delete-attachment",

  // Engine runtime (renderer -> main invoke, main -> renderer push)
  ENGINE_START_RUN: "engine:start-run",
  ENGINE_STEER_RUN: "engine:steer-run",
  ENGINE_ABORT_RUN: "engine:abort-run",
  ENGINE_RESOLVE_APPROVAL: "engine:resolve-approval",
  ENGINE_RESOLVE_CHECKPOINT: "engine:resolve-checkpoint",
  ENGINE_GET_RUN_STATE: "engine:get-run-state",
  ENGINE_LIST_ACTIVE_RUNS: "engine:list-active-runs",
  ENGINE_EVENT: "engine:event",

  // Auth & model hub (never returns raw secrets to renderer)
  AUTH_GET_STATUS: "auth:get-status",
  AUTH_SAVE_API_KEY: "auth:save-api-key",
  AUTH_DELETE_API_KEY: "auth:delete-api-key",
  AUTH_CHATGPT_SIGN_IN: "auth:chatgpt-sign-in",
  AUTH_CHATGPT_SIGN_OUT: "auth:chatgpt-sign-out",
  AUTH_LOCAL_LIST_ENDPOINTS: "auth:local-list-endpoints",
  AUTH_LOCAL_SAVE_ENDPOINT: "auth:local-save-endpoint",
  AUTH_LOCAL_DELETE_ENDPOINT: "auth:local-delete-endpoint",
  AUTH_LOCAL_DISCOVER_MODELS: "auth:local-discover-models",
  AUTH_LIST_AVAILABLE_MODELS: "auth:list-available-models",

  // Shell
  OPEN_FOLDER_DIALOG: "open-folder-dialog",
  // Terminal
  RUN_TERMINAL: "run-terminal",
  // File patch
  APPLY_FILE_PATCH: "apply-file-patch",
  CREATE_CHECKPOINT: "create-checkpoint",
  LIST_CHECKPOINTS: "list-checkpoints",
  RESTORE_CHECKPOINTS: "restore-checkpoints",
  // Browser
  BROWSER_SET_ACTIVE_CHAT: "browser-set-active-chat",
  BROWSER_CLOSE_WINDOW: "browser-close-window",
  BROWSER_EXECUTE: "browser-execute",
  BROWSER_GET_STATUS: "browser-get-status",
  // Memory
  MEMORY_READ_CORE: "memory-read-core",
  MEMORY_APPEND_CONVERSATION: "memory-append-conversation",
  MEMORY_RUN_COMMAND: "memory-run-command",
  // Fetch
  FETCH_URL: "fetch-url",
  // Read file
  READ_FILE: "read-file",
  // Updates
  CHECK_FOR_UPDATES: "check-for-updates",
  APPLY_UPDATE: "apply-update",
  UPDATE_READY: "update-ready",
  UP_TO_DATE: "up-to-date",
} as const;

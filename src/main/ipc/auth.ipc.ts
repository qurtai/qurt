import { ipcMain } from "electron";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import {
  DeleteApiKeyInputSchema,
  SaveApiKeyInputSchema,
  SaveLocalEndpointInputSchema,
} from "../../shared/auth/types";
import type { ChatGptOAuthService } from "../auth/chatgptOAuth";
import type { LocalDiscoveryService } from "../auth/localDiscovery";
import type { ProviderRegistry } from "../auth/providerRegistry";
import type { SecretVault } from "../auth/secretVault";

export interface AuthIpcDeps {
  vault: SecretVault;
  chatgptOAuth: ChatGptOAuthService;
  localDiscovery: LocalDiscoveryService;
  providerRegistry: ProviderRegistry;
}

export function registerAuthIpc(deps: AuthIpcDeps): void {
  const { vault, chatgptOAuth, localDiscovery, providerRegistry } = deps;

  ipcMain.handle(IPC_CHANNELS.AUTH_GET_STATUS, () => {
    return providerRegistry.getAuthStatus();
  });

  ipcMain.handle(IPC_CHANNELS.AUTH_SAVE_API_KEY, (_event, rawInput: unknown) => {
    const input = SaveApiKeyInputSchema.parse(rawInput);
    vault.setSecret(input.providerId, input.apiKey);
    return providerRegistry.getAuthStatus();
  });

  ipcMain.handle(IPC_CHANNELS.AUTH_DELETE_API_KEY, (_event, rawInput: unknown) => {
    const input = DeleteApiKeyInputSchema.parse(rawInput);
    vault.deleteSecret(input.providerId);
    return providerRegistry.getAuthStatus();
  });

  ipcMain.handle(IPC_CHANNELS.AUTH_CHATGPT_SIGN_IN, () => {
    return chatgptOAuth.signIn();
  });

  ipcMain.handle(IPC_CHANNELS.AUTH_CHATGPT_SIGN_OUT, () => {
    chatgptOAuth.signOut();
    return providerRegistry.getAuthStatus();
  });

  ipcMain.handle(IPC_CHANNELS.AUTH_LOCAL_LIST_ENDPOINTS, () => {
    return localDiscovery.listEndpoints();
  });

  ipcMain.handle(
    IPC_CHANNELS.AUTH_LOCAL_SAVE_ENDPOINT,
    (_event, rawInput: unknown) => {
      const input = SaveLocalEndpointInputSchema.parse(rawInput);
      return localDiscovery.saveEndpoint(input);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.AUTH_LOCAL_DELETE_ENDPOINT,
    (_event, endpointId: unknown) => {
      if (typeof endpointId !== "string" || !endpointId.trim()) {
        throw new Error("Invalid endpointId.");
      }
      return localDiscovery.deleteEndpoint(endpointId.trim());
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.AUTH_LOCAL_DISCOVER_MODELS,
    (_event, endpointId: unknown) => {
      if (typeof endpointId !== "string" || !endpointId.trim()) {
        throw new Error("Invalid endpointId.");
      }
      return localDiscovery.discoverModels(endpointId.trim());
    },
  );

  ipcMain.handle(IPC_CHANNELS.AUTH_LIST_AVAILABLE_MODELS, () => {
    return providerRegistry.listAvailableModels();
  });
}

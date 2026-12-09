import { ipcRenderer } from "electron";
import { IPC_CHANNELS } from "../../shared/ipc/channels";
import type {
  ApiKeyProviderId,
  AuthStatusSnapshot,
  ChatGptSignInResult,
  LocalDiscoveryResult,
  LocalEndpointConfig,
  ModelCatalogEntry,
  SaveLocalEndpointInput,
} from "../../shared/auth/types";

export const authApi = {
  getStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_STATUS) as Promise<AuthStatusSnapshot>,
  saveApiKey: (providerId: ApiKeyProviderId, apiKey: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTH_SAVE_API_KEY, {
      providerId,
      apiKey,
    }) as Promise<AuthStatusSnapshot>,
  deleteApiKey: (providerId: ApiKeyProviderId) =>
    ipcRenderer.invoke(IPC_CHANNELS.AUTH_DELETE_API_KEY, {
      providerId,
    }) as Promise<AuthStatusSnapshot>,
  chatgptSignIn: () =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_CHATGPT_SIGN_IN,
    ) as Promise<ChatGptSignInResult>,
  chatgptSignOut: () =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_CHATGPT_SIGN_OUT,
    ) as Promise<AuthStatusSnapshot>,
  localListEndpoints: () =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_LOCAL_LIST_ENDPOINTS,
    ) as Promise<LocalEndpointConfig[]>,
  localSaveEndpoint: (input: SaveLocalEndpointInput) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_LOCAL_SAVE_ENDPOINT,
      input,
    ) as Promise<LocalEndpointConfig>,
  localDeleteEndpoint: (endpointId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_LOCAL_DELETE_ENDPOINT,
      endpointId,
    ) as Promise<boolean>,
  localDiscoverModels: (endpointId: string) =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_LOCAL_DISCOVER_MODELS,
      endpointId,
    ) as Promise<LocalDiscoveryResult>,
  listAvailableModels: () =>
    ipcRenderer.invoke(
      IPC_CHANNELS.AUTH_LIST_AVAILABLE_MODELS,
    ) as Promise<ModelCatalogEntry[]>,
};

export type AuthBridgeApi = typeof authApi;

import { create } from "zustand";
import type {
  ApiKeyProviderId,
  AuthStatusSnapshot,
  ChatGptSignInResult,
  LocalDiscoveryResult,
  ModelCatalogEntry,
  SaveLocalEndpointInput,
} from "@/shared/auth/types";

interface AuthStoreState {
  status: AuthStatusSnapshot | null;
  availableModels: ModelCatalogEntry[];
  isLoading: boolean;
  isSigningInChatGpt: boolean;
  discoveringEndpointId: string | null;
  error: string | null;
  refresh: () => Promise<void>;
  saveApiKey: (providerId: ApiKeyProviderId, apiKey: string) => Promise<boolean>;
  deleteApiKey: (providerId: ApiKeyProviderId) => Promise<boolean>;
  signInChatGpt: () => Promise<ChatGptSignInResult>;
  signOutChatGpt: () => Promise<void>;
  saveLocalEndpoint: (input: SaveLocalEndpointInput) => Promise<string | null>;
  deleteLocalEndpoint: (endpointId: string) => Promise<void>;
  discoverLocalModels: (endpointId: string) => Promise<LocalDiscoveryResult | null>;
  clearError: () => void;
}

export const useAuthStore = create<AuthStoreState>()((set, get) => ({
  status: null,
  availableModels: [],
  isLoading: false,
  isSigningInChatGpt: false,
  discoveringEndpointId: null,
  error: null,

  refresh: async () => {
    if (typeof window === "undefined" || !window.qurt?.auth) {
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const [status, availableModels] = await Promise.all([
        window.qurt.auth.getStatus(),
        window.qurt.auth.listAvailableModels(),
      ]);
      set({ status, availableModels, isLoading: false });
    } catch (err) {
      set({
        isLoading: false,
        error: err instanceof Error ? err.message : "Failed to load provider status.",
      });
    }
  },

  saveApiKey: async (providerId, apiKey) => {
    if (typeof window === "undefined" || !window.qurt?.auth) return false;
    set({ error: null });
    try {
      const status = await window.qurt.auth.saveApiKey(providerId, apiKey);
      const availableModels = await window.qurt.auth.listAvailableModels();
      set({ status, availableModels });
      return true;
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Could not save API key.",
      });
      return false;
    }
  },

  deleteApiKey: async (providerId) => {
    if (typeof window === "undefined" || !window.qurt?.auth) return false;
    set({ error: null });
    try {
      const status = await window.qurt.auth.deleteApiKey(providerId);
      const availableModels = await window.qurt.auth.listAvailableModels();
      set({ status, availableModels });
      return true;
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Could not clear API key.",
      });
      return false;
    }
  },

  signInChatGpt: async () => {
    if (typeof window === "undefined" || !window.qurt?.auth) {
      return { ok: false, error: "Desktop runtime unavailable." };
    }
    set({ isSigningInChatGpt: true, error: null });
    try {
      const result = await window.qurt.auth.chatgptSignIn();
      await get().refresh();
      if (!result.ok && result.error) {
        set({ error: result.error });
      }
      set({ isSigningInChatGpt: false });
      return result;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not sign in with ChatGPT.";
      set({ isSigningInChatGpt: false, error: message });
      return { ok: false, error: message };
    }
  },

  signOutChatGpt: async () => {
    if (typeof window === "undefined" || !window.qurt?.auth) return;
    set({ error: null });
    try {
      const status = await window.qurt.auth.chatgptSignOut();
      const availableModels = await window.qurt.auth.listAvailableModels();
      set({ status, availableModels });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Could not sign out.",
      });
    }
  },

  saveLocalEndpoint: async (input) => {
    if (typeof window === "undefined" || !window.qurt?.auth) return null;
    set({ error: null });
    try {
      const saved = await window.qurt.auth.localSaveEndpoint(input);
      await get().refresh();
      return saved.id;
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Could not save local endpoint.",
      });
      return null;
    }
  },

  deleteLocalEndpoint: async (endpointId) => {
    if (typeof window === "undefined" || !window.qurt?.auth) return;
    set({ error: null });
    try {
      await window.qurt.auth.localDeleteEndpoint(endpointId);
      await get().refresh();
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Could not delete endpoint.",
      });
    }
  },

  discoverLocalModels: async (endpointId) => {
    if (typeof window === "undefined" || !window.qurt?.auth) return null;
    set({ discoveringEndpointId: endpointId, error: null });
    try {
      const result = await window.qurt.auth.localDiscoverModels(endpointId);
      await get().refresh();
      if (result.error) {
        set({ error: result.error });
      }
      set({ discoveringEndpointId: null });
      return result;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not detect local models.";
      set({ discoveringEndpointId: null, error: message });
      return { endpointId, models: [], error: message };
    }
  },

  clearError: () => set({ error: null }),
}));

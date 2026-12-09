import { create } from "zustand";
import type { HarnessMode, SoftLimitConfig } from "@/shared/engine/types";
import type { ProviderId } from "@/shared/auth/types";

export interface AppSettings {
  theme?: "light" | "dark";
  hasSeenOnboarding?: boolean;
  activeModel?: string;
  activeProviderId?: ProviderId | "";
  activeEndpointId?: string;
  browserAllowedHosts?: string[];
  enabledModels?: Record<string, string[]>;
  terminalShell?: string;
  instructions?: string;
  harnessMode?: "auto" | HarnessMode;
  softLimit?: SoftLimitConfig;
}

interface AppState {
  settings: AppSettings;
  isReady: boolean;
  initialize: () => Promise<void>;
  updateSettings: (settings: AppSettings) => Promise<void>;
}

export const useAppStore = create<AppState>()((set) => ({
  settings: {},
  isReady: false,

  initialize: async () => {
    const { bootstrapDb } = await import("../db/bootstrap");
    await bootstrapDb();
    const s = window.qurt ? await window.qurt.getSettings() : {};
    set({ settings: (s as AppSettings) ?? {}, isReady: true });
  },

  updateSettings: async (newSettings) => {
    set({ settings: newSettings });
    if (window.qurt) await window.qurt.saveSettings(newSettings);
  },
}));

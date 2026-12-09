import Store from "electron-store";
import { DEFAULT_SOFT_LIMIT } from "../../shared/engine/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- electron-store generic record schema evolves across releases
let store: Store<any> | null = null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- electron-store generic record schema evolves across releases
export function getStore(): Store<any> {
  if (!store) {
    store = new Store({
      name: "qurt-config",
      defaults: {
        settings: {
          providers: {},
          activeModel: "",
          activeProviderId: "",
          activeEndpointId: "",
          hasSeenOnboarding: false,
          enabledModels: {
            "openai-chatgpt": [],
            openai: [],
            anthropic: [],
            google: [],
            xai: [],
            moonshotai: [],
            openrouter: [],
            local: [],
          },
          theme: "dark",
          /** Custom shell for exec tool. Empty = platform default (PowerShell on Windows, /bin/sh on Unix). */
          terminalShell: "",
          harnessMode: "auto",
          softLimit: DEFAULT_SOFT_LIMIT,
        },
        localEndpoints: [],
        chats: [],
        attachments: {},
      },
    });
  }
  return store;
}

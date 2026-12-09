import { describe, expect, it } from "vitest";
import {
  AuthStatusSnapshotSchema,
  SaveApiKeyInputSchema,
  SaveLocalEndpointInputSchema,
} from "./types";

describe("shared auth schemas", () => {
  it("validates a valid AuthStatusSnapshot without raw secrets", () => {
    const parsed = AuthStatusSnapshotSchema.parse({
      encryptionAvailable: true,
      chatgpt: {
        signedIn: true,
        accountEmail: "user@example.com",
        planLabel: "ChatGPT Plan",
      },
      apiKeyProviders: {
        openai: { configured: true, keyHint: "...4f9a" },
        anthropic: { configured: false },
        google: { configured: false },
        xai: { configured: false },
        moonshotai: { configured: false },
        openrouter: { configured: false },
      },
      localEndpoints: [
        {
          id: "ollama-default",
          name: "Ollama",
          kind: "ollama",
          baseUrl: "http://127.0.0.1:11434/v1",
          hasApiKey: false,
          enabled: true,
        },
      ],
    });
    expect(parsed.chatgpt.signedIn).toBe(true);
    expect(parsed.apiKeyProviders.openai.keyHint).toBe("...4f9a");
  });

  it("rejects empty API keys and unknown provider ids", () => {
    expect(() =>
      SaveApiKeyInputSchema.parse({ providerId: "openai", apiKey: "" }),
    ).toThrow();
    expect(() =>
      SaveApiKeyInputSchema.parse({ providerId: "unknown", apiKey: "sk-1234" }),
    ).toThrow();
  });

  it("rejects invalid local endpoint URLs", () => {
    expect(() =>
      SaveLocalEndpointInputSchema.parse({
        name: "Broken",
        kind: "ollama",
        baseUrl: "not-a-url",
      }),
    ).toThrow();
  });
});

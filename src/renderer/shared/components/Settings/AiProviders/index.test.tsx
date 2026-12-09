import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AiProviders from "./index";
import { useAuthStore } from "@/stores/useAuthStore";
import { useAppStore } from "@/stores/useAppStore";

const mockAuthBridge = {
  getStatus: vi.fn(),
  saveApiKey: vi.fn(),
  deleteApiKey: vi.fn(),
  chatgptSignIn: vi.fn(),
  chatgptSignOut: vi.fn(),
  localListEndpoints: vi.fn(),
  localSaveEndpoint: vi.fn(),
  localDeleteEndpoint: vi.fn(),
  localDiscoverModels: vi.fn(),
  listAvailableModels: vi.fn(),
};

describe("Settings AiProviders UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const status = {
      encryptionAvailable: true,
      chatgpt: {
        signedIn: true,
        accountEmail: "alex@example.com",
        planLabel: "ChatGPT Plus",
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
          id: "preset-ollama",
          name: "Ollama",
          kind: "ollama" as const,
          baseUrl: "http://127.0.0.1:11434/v1",
          hasApiKey: false,
          enabled: true,
          discoveredModels: [{ id: "llama3.2", displayName: "llama3.2" }],
        },
      ],
    };

    mockAuthBridge.getStatus.mockResolvedValue(status);
    mockAuthBridge.listAvailableModels.mockResolvedValue([]);
    mockAuthBridge.saveApiKey.mockResolvedValue({
      ...status,
      apiKeyProviders: {
        ...status.apiKeyProviders,
        anthropic: { configured: true, keyHint: "...9999" },
      },
    });
    mockAuthBridge.localDiscoverModels.mockResolvedValue({
      endpointId: "preset-ollama",
      models: [{ id: "llama3.2", displayName: "llama3.2" }],
    });

    (window as unknown as { qurt: Record<string, unknown> }).qurt = {
      auth: mockAuthBridge,
      saveSettings: vi.fn().mockResolvedValue(true),
      openExternal: vi.fn(),
    };

    useAuthStore.setState({
      status: null,
      availableModels: [],
      isLoading: false,
      isSigningInChatGpt: false,
      discoveringEndpointId: null,
      error: null,
    });
    useAppStore.setState({
      settings: { enabledModels: {} },
      isReady: true,
    });
  });

  it("shows ChatGPT Plan status, local endpoints, and masked BYOK key hints without ever querying raw keys", async () => {
    render(<AiProviders />);

    await waitFor(() => {
      expect(screen.getByText(/Connected via ChatGPT Plus/i)).toBeInTheDocument();
    });
    expect(screen.getByText("alex@example.com")).toBeInTheDocument();
    expect(screen.getByText("Configured (...4f9a)")).toBeInTheDocument();
    expect(screen.getByText("llama3.2")).toBeInTheDocument();

    // Save a new Anthropic key via write-only input
    const addButtons = screen.getAllByRole("button", { name: "Add Key" });
    fireEvent.click(addButtons[0]);
    const input = screen.getByLabelText("Anthropic API key") as HTMLInputElement;
    expect(input.value).toBe("");
    fireEvent.change(input, { target: { value: "test-anthropic-key-9999" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mockAuthBridge.saveApiKey).toHaveBeenCalledWith(
        "anthropic",
        "test-anthropic-key-9999",
      );
    });

    // Trigger local model detection
    fireEvent.click(screen.getByRole("button", { name: "Detect Local Models" }));
    await waitFor(() => {
      expect(mockAuthBridge.localDiscoverModels).toHaveBeenCalledWith(
        "preset-ollama",
      );
    });
  }, 15_000);
});

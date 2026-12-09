import { useEffect, useMemo, useState } from "react";
import { useAppStore } from "@/stores/useAppStore";
import { useAuthStore } from "@/stores/useAuthStore";
import ProviderLogo from "@/components/ProviderLogos";
import {
  getStaticProviderModels,
  getVisibleByokProviders,
} from "@/shared/auth/catalog";
import type {
  ApiKeyProviderId,
  LocalEndpointKind,
} from "@/shared/auth/types";
import { DEFAULT_SOFT_LIMIT, type HarnessMode } from "@/shared/engine/types";

const LOCAL_PRESETS: Array<{
  id: string;
  name: string;
  kind: LocalEndpointKind;
  baseUrl: string;
}> = [
  {
    id: "preset-ollama",
    name: "Ollama",
    kind: "ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
  },
  {
    id: "preset-lmstudio",
    name: "LM Studio",
    kind: "lmstudio",
    baseUrl: "http://127.0.0.1:1234/v1",
  },
];

const AiProviders = () => {
  const { settings, updateSettings } = useAppStore();
  const {
    status,
    isSigningInChatGpt,
    discoveringEndpointId,
    error,
    refresh,
    saveApiKey,
    deleteApiKey,
    signInChatGpt,
    signOutChatGpt,
    saveLocalEndpoint,
    deleteLocalEndpoint,
    discoverLocalModels,
  } = useAuthStore();

  const [editingProvider, setEditingProvider] =
    useState<ApiKeyProviderId | null>(null);
  const [tempKey, setTempKey] = useState("");
  const [expandedProviders, setExpandedProviders] = useState<Set<string>>(
    new Set(),
  );

  // Custom local endpoint form state
  const [showCustomLocalForm, setShowCustomLocalForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customUrl, setCustomUrl] = useState("http://127.0.0.1:8080/v1");
  const [customKey, setCustomKey] = useState("");

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const enabledModels: Record<string, string[]> = useMemo(
    () => settings?.enabledModels ?? {},
    [settings?.enabledModels],
  );
  const byokProviders = useMemo(() => getVisibleByokProviders(), []);
  const chatGptModels = useMemo(
    () => getStaticProviderModels("openai-chatgpt"),
    [],
  );

  const softLimit = settings?.softLimit ?? DEFAULT_SOFT_LIMIT;
  const harnessMode = settings?.harnessMode ?? "auto";

  const toggleModel = async (providerId: string, modelId: string) => {
    const current = enabledModels[providerId] ?? [];
    const next = current.includes(modelId)
      ? current.filter((m) => m !== modelId)
      : [...current, modelId];

    const newEnabled = { ...enabledModels, [providerId]: next };
    const newSettings = { ...settings, enabledModels: newEnabled };

    if (!settings?.activeModel && next.length > 0) {
      newSettings.activeModel = modelId;
      newSettings.activeProviderId = providerId as typeof settings.activeProviderId;
    }

    await updateSettings(newSettings);
  };

  const handleSaveKey = async (providerId: ApiKeyProviderId) => {
    const trimmed = tempKey.trim();
    if (!trimmed) return;
    const ok = await saveApiKey(providerId, trimmed);
    if (ok) {
      setEditingProvider(null);
      setTempKey("");
    }
  };

  const handleClearKey = async (providerId: ApiKeyProviderId) => {
    await deleteApiKey(providerId);
    if (editingProvider === providerId) {
      setEditingProvider(null);
      setTempKey("");
    }
  };

  const handleQuickLocalPreset = async (preset: (typeof LOCAL_PRESETS)[number]) => {
    const existing = status?.localEndpoints.find((ep) => ep.id === preset.id);
    const id =
      existing?.id ??
      (await saveLocalEndpoint({
        id: preset.id,
        name: preset.name,
        kind: preset.kind,
        baseUrl: preset.baseUrl,
        enabled: true,
      }));
    if (id) {
      await discoverLocalModels(id);
    }
  };

  const handleSaveCustomLocal = async () => {
    if (!customName.trim() || !customUrl.trim()) return;
    const id = await saveLocalEndpoint({
      name: customName.trim(),
      kind: "openai-compatible",
      baseUrl: customUrl.trim(),
      apiKey: customKey.trim() || undefined,
      enabled: true,
    });
    if (id) {
      setShowCustomLocalForm(false);
      setCustomName("");
      setCustomUrl("http://127.0.0.1:8080/v1");
      setCustomKey("");
      await discoverLocalModels(id);
    }
  };

  const handleSoftLimitChange = async (
    patch: Partial<{ maxTurnsPerCheckpoint: number; maxUsdPerCheckpoint: number }>,
  ) => {
    const nextTurns = Math.max(
      1,
      Math.min(500, patch.maxTurnsPerCheckpoint ?? softLimit.maxTurnsPerCheckpoint),
    );
    const nextUsd = Math.max(
      0,
      Math.min(
        1000,
        patch.maxUsdPerCheckpoint ?? softLimit.maxUsdPerCheckpoint ?? 0.5,
      ),
    );
    await updateSettings({
      ...settings,
      softLimit: {
        maxTurnsPerCheckpoint: nextTurns,
        maxUsdPerCheckpoint: nextUsd,
      },
    });
  };

  const handleHarnessModeChange = async (mode: "auto" | HarnessMode) => {
    await updateSettings({
      ...settings,
      harnessMode: mode,
    });
  };

  const encryptionUnavailable = status && !status.encryptionAvailable;
  const chatGptConnected = Boolean(status?.chatgpt.signedIn);

  return (
    <div className="space-y-8">
      <div>
        <div className="h5 mb-1">AI Providers</div>
        <p className="base2 text-n-4">
          Connect your ChatGPT subscription, local models, or developer API keys.
        </p>
      </div>

      {encryptionUnavailable && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 base2 text-amber-800 dark:text-amber-300"
        >
          Secure OS credential storage is unavailable on this device. New keys and
          sign-in sessions cannot be saved unencrypted.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-accent-1/30 bg-accent-1/10 p-4 caption1 text-accent-1"
        >
          {error}
        </div>
      )}

      {/* 1. Sign in with ChatGPT */}
      <section className="space-y-3">
        <div className="base1 font-semibold text-n-7 dark:text-n-1">
          Subscriptions
        </div>
        <div className="p-5 rounded-xl border-2 border-n-3 dark:border-n-5">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div className="flex items-center gap-3">
              <ProviderLogo providerId="openai" className="h-6" />
              <div>
                <div className="base2 font-semibold text-n-7 dark:text-n-1">
                  ChatGPT
                </div>
                {chatGptConnected ? (
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="px-2 py-0.5 rounded-md bg-primary-2/10 text-primary-2 caption1">
                      Connected via {status?.chatgpt.planLabel ?? "ChatGPT Plan"}
                    </span>
                    {status?.chatgpt.accountEmail && (
                      <span className="caption1 text-n-4">
                        {status.chatgpt.accountEmail}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="caption1 text-n-4">
                    Use your ChatGPT Plus, Pro, Go, or Business plan with official
                    Sign in with ChatGPT.
                  </p>
                )}
              </div>
            </div>
            {chatGptConnected ? (
              <button
                type="button"
                className="btn-stroke-light btn-small"
                onClick={() => void signOutChatGpt()}
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                className="btn-blue btn-small"
                disabled={isSigningInChatGpt || Boolean(encryptionUnavailable)}
                onClick={() => void signInChatGpt()}
              >
                {isSigningInChatGpt ? "Signing in..." : "Sign in with ChatGPT"}
              </button>
            )}
          </div>

          {chatGptConnected && (
            <div className="mt-4 flex flex-wrap gap-2">
              {chatGptModels.map((model) => {
                const isEnabled = (enabledModels["openai-chatgpt"] ?? []).includes(
                  model.modelId,
                );
                return (
                  <button
                    key={model.key}
                    type="button"
                    className={`px-3 py-1.5 rounded-lg caption1 font-semibold transition-colors ${
                      isEnabled
                        ? "bg-primary-1 text-n-1"
                        : "bg-n-3 text-n-5 hover:bg-n-4/50 dark:bg-n-5 dark:text-n-3 dark:hover:bg-n-4"
                    }`}
                    onClick={() =>
                      void toggleModel("openai-chatgpt", model.modelId)
                    }
                  >
                    {model.displayName}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 2. Local Models */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="base1 font-semibold text-n-7 dark:text-n-1">
              Local Models
            </div>
            <p className="caption1 text-n-4">
              Run Ollama, LM Studio, or any OpenAI-compatible server on your machine
              with no API key required.
            </p>
          </div>
          <button
            type="button"
            className="btn-stroke-light btn-small"
            onClick={() => setShowCustomLocalForm((v) => !v)}
          >
            {showCustomLocalForm ? "Close" : "Add Custom Endpoint"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {LOCAL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="btn-stroke-light btn-small"
              disabled={discoveringEndpointId === preset.id}
              onClick={() => void handleQuickLocalPreset(preset)}
            >
              {discoveringEndpointId === preset.id
                ? `Detecting ${preset.name}...`
                : `Detect ${preset.name} Models`}
            </button>
          ))}
        </div>

        {showCustomLocalForm && (
          <div className="p-4 rounded-xl border-2 border-n-3 dark:border-n-5 space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
              <input
                aria-label="Endpoint name"
                className="h-10 px-4 bg-n-2 border-2 border-transparent rounded-lg outline-none base2 text-n-7 focus:border-primary-1 dark:bg-n-7 dark:text-n-1"
                placeholder="Name (e.g. Local vLLM)"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
              <input
                aria-label="Base URL"
                className="h-10 px-4 bg-n-2 border-2 border-transparent rounded-lg outline-none base2 text-n-7 focus:border-primary-1 dark:bg-n-7 dark:text-n-1"
                placeholder="http://127.0.0.1:8080/v1"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <input
                aria-label="Optional API key"
                type="password"
                className="grow h-10 px-4 bg-n-2 border-2 border-transparent rounded-lg outline-none base2 text-n-7 focus:border-primary-1 dark:bg-n-7 dark:text-n-1"
                placeholder="Optional API key (leave empty if none)"
                value={customKey}
                onChange={(e) => setCustomKey(e.target.value)}
              />
              <button
                type="button"
                className="btn-blue btn-small"
                onClick={() => void handleSaveCustomLocal()}
              >
                Save & Detect
              </button>
            </div>
          </div>
        )}

        {(status?.localEndpoints ?? []).map((endpoint) => {
          const isDetecting = discoveringEndpointId === endpoint.id;
          return (
            <div
              key={endpoint.id}
              className="p-4 rounded-xl border-2 border-n-3 dark:border-n-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="base2 font-semibold text-n-7 dark:text-n-1">
                    {endpoint.name}
                  </div>
                  <div className="caption1 text-n-4">{endpoint.baseUrl}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn-stroke-light btn-small"
                    disabled={isDetecting}
                    onClick={() => void discoverLocalModels(endpoint.id)}
                  >
                    {isDetecting ? "Detecting..." : "Detect Local Models"}
                  </button>
                  <button
                    type="button"
                    className="btn-stroke-light btn-small"
                    onClick={() => void deleteLocalEndpoint(endpoint.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {endpoint.discoveredModels && endpoint.discoveredModels.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {endpoint.discoveredModels.map((model) => {
                    const isEnabled = (enabledModels.local ?? []).includes(
                      model.id,
                    );
                    return (
                      <button
                        key={model.id}
                        type="button"
                        className={`px-3 py-1.5 rounded-lg caption1 font-semibold transition-colors ${
                          isEnabled
                            ? "bg-primary-1 text-n-1"
                            : "bg-n-3 text-n-5 hover:bg-n-4/50 dark:bg-n-5 dark:text-n-3 dark:hover:bg-n-4"
                        }`}
                        onClick={() => void toggleModel("local", model.id)}
                      >
                        {model.displayName}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="caption1 text-n-4">
                  No models detected yet. Click Detect Local Models while the
                  server is running.
                </p>
              )}
            </div>
          );
        })}
      </section>

      {/* 3. BYOK API Keys & Gateways */}
      <section className="space-y-4">
        <div>
          <div className="base1 font-semibold text-n-7 dark:text-n-1">
            API Keys &amp; Gateways
          </div>
          <p className="caption1 text-n-4 mt-1">
            Keys are stored encrypted on your device and never displayed again
            once saved. Anthropic and Google use official developer API keys to
            respect their service terms.
          </p>
        </div>

        <div className="space-y-4">
          {byokProviders.map((provider) => {
            const keyStatus = status?.apiKeyProviders[provider.id];
            const isConfigured = Boolean(keyStatus?.configured);
            const providerEnabled = enabledModels[provider.id] ?? [];
            const isExpanded = expandedProviders.has(provider.id);
            const configuredModels = provider.models.filter((m) =>
              providerEnabled.includes(m.id),
            );
            const visibleModels = isConfigured
              ? isExpanded
                ? provider.models
                : configuredModels.length > 0
                  ? configuredModels
                  : provider.models
              : isExpanded
                ? provider.models
                : [];

            return (
              <div
                key={provider.id}
                className={`p-5 rounded-xl border-2 transition-colors ${
                  isConfigured || editingProvider === provider.id
                    ? "border-n-3 dark:border-n-5"
                    : "border-n-3 dark:border-n-5 opacity-80"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-3">
                    <ProviderLogo providerId={provider.id} className="h-6" />
                    <span className="base2 font-semibold text-n-7 dark:text-n-1">
                      {provider.name}
                    </span>
                    {isConfigured && (
                      <span className="px-2 py-0.5 rounded-md bg-primary-2/10 text-primary-2 caption1">
                        {keyStatus?.keyHint
                          ? `Configured (${keyStatus.keyHint})`
                          : "Configured"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {isConfigured && (
                      <button
                        type="button"
                        className="btn-stroke-light btn-small"
                        onClick={() => void handleClearKey(provider.id)}
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-stroke-light btn-small"
                      disabled={Boolean(encryptionUnavailable)}
                      onClick={() => {
                        setEditingProvider(provider.id);
                        setTempKey("");
                        setExpandedProviders((prev) =>
                          new Set(prev).add(provider.id),
                        );
                      }}
                    >
                      {isConfigured ? "Replace Key" : "Add Key"}
                    </button>
                  </div>
                </div>

                <p className="caption1 text-n-4 mb-2">{provider.description}</p>
                {provider.apiKeyUrl && (
                  <a
                    href={provider.apiKeyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.preventDefault();
                      if (provider.apiKeyUrl) {
                        void window.qurt?.openExternal(provider.apiKeyUrl);
                      }
                    }}
                    className="caption1 text-primary-1 hover:underline mb-3 inline-block"
                  >
                    Get API key →
                  </a>
                )}

                {editingProvider === provider.id && (
                  <div className="flex gap-2 mb-3">
                    <input
                      aria-label={`${provider.name} API key`}
                      className="grow h-10 px-4 bg-n-2 border-2 border-transparent rounded-lg outline-none base2 text-n-7 transition-colors placeholder:text-n-4 focus:border-primary-1 dark:bg-n-7 dark:text-n-1"
                      type="password"
                      placeholder="Paste new API key..."
                      value={tempKey}
                      onChange={(e) => setTempKey(e.target.value)}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn-blue btn-small"
                      onClick={() => void handleSaveKey(provider.id)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn-stroke-light btn-small"
                      onClick={() => {
                        setEditingProvider(null);
                        setTempKey("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {visibleModels.map((model) => {
                    const isEnabled = providerEnabled.includes(model.id);
                    return (
                      <button
                        key={model.id}
                        type="button"
                        className={`px-3 py-1.5 rounded-lg caption1 font-semibold transition-colors ${
                          isEnabled
                            ? "bg-primary-1 text-n-1"
                            : "bg-n-3 text-n-5 hover:bg-n-4/50 dark:bg-n-5 dark:text-n-3 dark:hover:bg-n-4"
                        } ${!isConfigured ? "pointer-events-none opacity-50" : ""}`}
                        title={model.description}
                        onClick={() => void toggleModel(provider.id, model.id)}
                        disabled={!isConfigured}
                      >
                        {model.displayName}
                      </button>
                    );
                  })}
                  {provider.models.length > 0 && (
                    <button
                      type="button"
                      className="caption1 text-primary-1 hover:underline font-medium"
                      onClick={() =>
                        setExpandedProviders((prev) => {
                          const next = new Set(prev);
                          if (next.has(provider.id)) next.delete(provider.id);
                          else next.add(provider.id);
                          return next;
                        })
                      }
                    >
                      {isExpanded ? "Show less" : "Show all models"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Soft Checkpoints & Run Mode */}
      <section className="space-y-4">
        <div>
          <div className="base1 font-semibold text-n-7 dark:text-n-1">
            Run Check-ins &amp; Guardrails
          </div>
          <p className="caption1 text-n-4 mt-1">
            Long tasks pause gently to check in instead of stopping unexpectedly.
          </p>
        </div>

        <div className="p-5 rounded-xl border-2 border-n-3 dark:border-n-5 space-y-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-1">
            <label className="space-y-1.5 block">
              <span className="caption1 font-medium text-n-6 dark:text-n-2">
                Pause and check in after turns
              </span>
              <input
                type="number"
                min={1}
                max={500}
                className="w-full h-10 px-4 bg-n-2 border-2 border-transparent rounded-lg outline-none base2 text-n-7 focus:border-primary-1 dark:bg-n-7 dark:text-n-1"
                value={softLimit.maxTurnsPerCheckpoint}
                onChange={(e) =>
                  void handleSoftLimitChange({
                    maxTurnsPerCheckpoint: Number(e.target.value) || 25,
                  })
                }
              />
            </label>
            <label className="space-y-1.5 block">
              <span className="caption1 font-medium text-n-6 dark:text-n-2">
                Or estimated API spend (USD)
              </span>
              <input
                type="number"
                min={0}
                max={1000}
                step={0.1}
                className="w-full h-10 px-4 bg-n-2 border-2 border-transparent rounded-lg outline-none base2 text-n-7 focus:border-primary-1 dark:bg-n-7 dark:text-n-1"
                value={softLimit.maxUsdPerCheckpoint ?? 0.5}
                onChange={(e) =>
                  void handleSoftLimitChange({
                    maxUsdPerCheckpoint: Number(e.target.value) || 0,
                  })
                }
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="caption1 font-medium text-n-6 dark:text-n-2 block">
              Assistant mode
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "auto", label: "Auto (Recommended)" },
                  { id: "freehand", label: "FreeHand" },
                  { id: "guided", label: "Guided" },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`px-3 py-1.5 rounded-lg caption1 font-semibold transition-colors ${
                    harnessMode === option.id
                      ? "bg-primary-1 text-n-1"
                      : "bg-n-3 text-n-5 hover:bg-n-4/50 dark:bg-n-5 dark:text-n-3"
                  }`}
                  onClick={() => void handleHarnessModeChange(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default AiProviders;

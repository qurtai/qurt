import { useEffect, useMemo } from "react";
import { useAppStore } from "@/stores/useAppStore";
import { useAuthStore } from "@/stores/useAuthStore";
import type { ModelCatalogEntry } from "@/shared/auth/types";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type ModelSelectorProps = {
  direction?: "up" | "down";
  compact?: boolean;
};

const ModelSelector = ({
  direction = "down",
  compact = false,
}: ModelSelectorProps) => {
  const { settings, updateSettings } = useAppStore();
  const availableModels = useAuthStore((s) => s.availableModels);

  const activeModel = settings?.activeModel ?? "";
  const activeProviderId = settings?.activeProviderId ?? "";
  const activeEndpointId = settings?.activeEndpointId ?? "";
  const enabledModels: Record<string, string[]> = useMemo(
    () => settings?.enabledModels ?? {},
    [settings?.enabledModels],
  );

  const items = useMemo<ModelCatalogEntry[]>(() => {
    const filtered = availableModels.filter((entry) => {
      const enabledForProvider = enabledModels[entry.providerId];
      // If user explicitly toggled models for this provider, respect their selection;
      // otherwise show discovered local models & connected provider models automatically.
      if (enabledForProvider && enabledForProvider.length > 0) {
        return enabledForProvider.includes(entry.modelId);
      }
      return entry.providerId === "local" || entry.providerId === "openai-chatgpt";
    });
    return filtered.length > 0 ? filtered : availableModels;
  }, [availableModels, enabledModels]);

  const selected = useMemo(() => {
    if (items.length === 0) return undefined;
    if (activeModel) {
      const exact = items.find(
        (item) =>
          item.modelId === activeModel &&
          (!activeProviderId || item.providerId === activeProviderId) &&
          (!activeEndpointId || item.endpointId === activeEndpointId),
      );
      if (exact) return exact;
      const byModel = items.find((item) => item.modelId === activeModel);
      if (byModel) return byModel;
    }
    return items[0];
  }, [activeEndpointId, activeModel, activeProviderId, items]);

  // Auto-select first available model if none is active yet
  useEffect(() => {
    if (!activeModel && selected) {
      void updateSettings({
        ...settings,
        activeModel: selected.modelId,
        activeProviderId: selected.providerId,
        activeEndpointId: selected.endpointId ?? "",
      });
    }
  }, [activeModel, selected, settings, updateSettings]);

  const handleChange = (item: ModelCatalogEntry) => {
    void updateSettings({
      ...settings,
      activeModel: item.modelId,
      activeProviderId: item.providerId,
      activeEndpointId: item.endpointId ?? "",
    });
  };

  if (items.length === 0) {
    return (
      <span className="caption2 font-semibold text-n-4">No models connected</span>
    );
  }

  return (
    <Select
      value={selected?.key}
      onValueChange={(key) => {
        const item = items.find((i) => i.key === key);
        if (item) handleChange(item);
      }}
    >
      <SelectTrigger
        title={selected ? `${selected.providerName} · ${selected.displayName}` : undefined}
        className={`border-0 shadow-none bg-n-1 dark:bg-n-6 h-9 px-3 rounded-md overflow-hidden [&>span]:truncate [&>span]:min-w-0 transition-colors hover:bg-accent hover:text-n-7 dark:hover:bg-accent dark:text-n-4 dark:hover:text-n-1 ${
          compact ? "min-w-[8rem] max-w-[14rem]" : "min-w-[10rem] max-w-[18rem]"
        }`}
      >
        <SelectValue placeholder="Model" />
      </SelectTrigger>
      <SelectContent
        side={direction === "up" ? "top" : "bottom"}
        className="min-w-[15rem]"
      >
        {items.map((item) => (
          <SelectItem key={item.key} value={item.key} className="caption">
            {item.providerName} · {item.displayName}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

export default ModelSelector;

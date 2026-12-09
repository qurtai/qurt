import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAppStore } from "@/stores/useAppStore";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  isRunStatusActive,
  runStateToMessages,
  useEngineStore,
} from "@/stores/useEngineStore";
import { useChatActionsStore } from "@/stores/useChatActionsStore";
import { getTextFromParts } from "@/lib/chat/messageParts";
import { findStaticModelEntry } from "@/shared/auth/catalog";
import type { ProviderId } from "@/shared/auth/types";
import type { ChatAttachment } from "@/types/chat-attachment";
import type { UIMessage } from "ai";
import type { QurtUIMessage } from "@/types/ui-message";
import log from "@/logger";

interface UseQurtChatOptions {
  chatId?: string;
  initialMessages?: QurtUIMessage[];
  onMessagesChange?: (messages: QurtUIMessage[], sourceChatId?: string) => void;
  workspaceRoot?: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => {
      reject(new Error(`Failed to read "${file.name}".`));
    };
    reader.readAsDataURL(file);
  });
}

export function useQurtChat({
  chatId,
  initialMessages = [],
  workspaceRoot,
}: UseQurtChatOptions = {}) {
  const { settings } = useAppStore();
  const availableModels = useAuthStore((s) => s.availableModels);
  const activeRun = useEngineStore((s) =>
    chatId ? s.runsByChatId[chatId] : undefined,
  );
  const hydrateChatRun = useEngineStore((s) => s.hydrateChatRun);
  const startRun = useEngineStore((s) => s.startRun);
  const steerRun = useEngineStore((s) => s.steerRun);
  const abortRun = useEngineStore((s) => s.abortRun);
  const resolveApprovalStore = useEngineStore((s) => s.resolveApproval);
  const resolveCheckpointStore = useEngineStore((s) => s.resolveCheckpoint);
  const clearRunError = useEngineStore((s) => s.clearRunError);

  const [input, setInput] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>(
    [],
  );
  const [localError, setLocalError] = useState<Error | undefined>(undefined);
  const [wasStoppedByUser, setWasStoppedByUser] = useState(false);

  const ready = typeof window !== "undefined" && Boolean(window.qurt?.engine);
  const model = settings?.activeModel ?? "";

  const resolvedModelMeta = useMemo(() => {
    const preferredProvider = settings?.activeProviderId || undefined;
    const preferredEndpoint = settings?.activeEndpointId || undefined;

    const fromAvailable = availableModels.find(
      (entry) =>
        entry.modelId === model &&
        (!preferredProvider || entry.providerId === preferredProvider) &&
        (!preferredEndpoint || entry.endpointId === preferredEndpoint),
    );
    if (fromAvailable) return fromAvailable;

    if (preferredProvider && model) {
      const staticMatch = findStaticModelEntry(
        model,
        preferredProvider as ProviderId,
      );
      if (staticMatch) return staticMatch;
    }

    return findStaticModelEntry(model);
  }, [
    availableModels,
    model,
    settings?.activeEndpointId,
    settings?.activeProviderId,
  ]);

  const provider: ProviderId =
    (settings?.activeProviderId as ProviderId | undefined) ||
    resolvedModelMeta?.providerId ||
    "openai";

  // Hydrate any live main-process run whenever switching to a chat
  useEffect(() => {
    setWasStoppedByUser(false);
    setLocalError(undefined);
    if (chatId) {
      void hydrateChatRun(chatId);
    }
  }, [chatId, hydrateChatRun]);

  // Combine persisted Dexie messages with the live in-flight run messages
  const messages = useMemo<QurtUIMessage[]>(() => {
    if (!activeRun) return initialMessages;
    const existingIds = new Set(initialMessages.map((m) => m.id));
    const liveMsgs = runStateToMessages(activeRun).filter(
      (m) => !existingIds.has(m.id),
    );
    if (liveMsgs.length === 0) return initialMessages;
    return [...initialMessages, ...liveMsgs];
  }, [activeRun, initialMessages]);

  const isLoading = isRunStatusActive(activeRun?.status);
  const runError = activeRun?.error ? new Error(activeRun.error) : undefined;
  const displayError = localError ?? runError;

  const stop = useCallback(() => {
    if (!chatId) return;
    setWasStoppedByUser(true);
    void abortRun(chatId);
  }, [abortRun, chatId]);

  const handleInputChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setInput(event.target.value);
  };

  const addAttachments = useCallback(
    async (files: File[]) => {
      if (!ready || files.length === 0) return;

      const nextAttachments: ChatAttachment[] = [];
      try {
        for (const file of files) {
          const dataBase64 = await fileToBase64(file);
          const attachment = await window.qurt.saveAttachment({
            name: file.name || "attachment",
            mediaType: file.type || "application/octet-stream",
            dataBase64,
          });
          nextAttachments.push(attachment);
        }
      } catch (err) {
        log.error("Attachments: upload failed", err);
        for (const attachment of nextAttachments) {
          try {
            await window.qurt.deleteAttachment(attachment.id);
          } catch {
            // ignore cleanup failure
          }
        }
        setLocalError(
          err instanceof Error
            ? err
            : new Error("Failed to attach one or more files."),
        );
        return;
      }

      setPendingAttachments((current) => [...current, ...nextAttachments]);
      setLocalError(undefined);
    },
    [ready],
  );

  const removePendingAttachment = useCallback(async (attachmentId: string) => {
    setPendingAttachments((current) =>
      current.filter((attachment) => attachment.id !== attachmentId),
    );
    try {
      await window.qurt.deleteAttachment(attachmentId);
    } catch (err) {
      log.warn("Attachments: delete failed", attachmentId, err);
    }
  }, []);

  const submitPrompt = useCallback(
    async (
      rawPrompt: string,
      attachments: ChatAttachment[] = [],
    ): Promise<boolean> => {
      const prompt = rawPrompt.trim();
      if ((!prompt && attachments.length === 0) || !ready || !chatId) {
        return false;
      }

      setLocalError(undefined);

      // Mid-flight steering while a run is active
      if (isLoading) {
        if (!prompt) return false;
        const ok = await steerRun(chatId, prompt);
        return ok;
      }

      if (!model.trim()) {
        setLocalError(new Error("Choose a model in Settings to get started."));
        return false;
      }

      setWasStoppedByUser(false);
      clearRunError(chatId);

      // Fire-and-forget workspace checkpoint when folder is attached
      const ws = workspaceRoot?.trim();
      if (ws) {
        window.qurt?.createCheckpoint?.({ workspaceRoot: ws }).catch(() => {});
      }

      const priorMessages = initialMessages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          role: m.role as "user" | "assistant",
          text: getTextFromParts(m.parts).trim(),
        }))
        .filter((m) => m.text.length > 0)
        .slice(-8);

      try {
        await startRun({
          chatId,
          prompt,
          attachments: attachments.map((a) => ({
            id: a.id,
            name: a.name,
            mediaType: a.mediaType,
          })),
          workspaceRoot: ws || undefined,
          modelId: model,
          providerId: provider,
          endpointId:
            provider === "local"
              ? settings?.activeEndpointId || resolvedModelMeta?.endpointId
              : undefined,
          harnessMode:
            settings?.harnessMode && settings.harnessMode !== "auto"
              ? settings.harnessMode
              : undefined,
          softLimit: settings?.softLimit,
          priorMessages,
        });
        return true;
      } catch (err) {
        log.error("Engine: startRun failed", err);
        setLocalError(
          err instanceof Error ? err : new Error("Could not start run."),
        );
        return false;
      }
    },
    [
      chatId,
      clearRunError,
      initialMessages,
      isLoading,
      model,
      provider,
      ready,
      resolvedModelMeta?.endpointId,
      settings?.activeEndpointId,
      settings?.harnessMode,
      settings?.softLimit,
      startRun,
      steerRun,
      workspaceRoot,
    ],
  );

  const handleSubmit = useCallback(
    async (event?: FormEvent<HTMLFormElement>): Promise<void> => {
      event?.preventDefault?.();

      const prompt = input.trim();
      const attachments = pendingAttachments;
      if ((!prompt && attachments.length === 0) || !ready) {
        return;
      }

      setInput("");
      setPendingAttachments([]);

      const ok = await submitPrompt(prompt, attachments);
      if (!ok) {
        setInput(prompt);
        setPendingAttachments(attachments);
      }
    },
    [input, pendingAttachments, ready, submitPrompt],
  );

  const setInputValue = useCallback((value: string) => {
    setInput(value);
  }, []);

  const setMessages = useCallback((_msgs: UIMessage[]) => {
    // Persisted messages are owned by useActiveChatStore + live engine store
  }, []);

  useEffect(() => {
    const { register, unregister } = useChatActionsStore.getState();
    register({ setMessages, setInputValue });
    return () => unregister();
  }, [setInputValue, setMessages]);

  const resolveApproval = useCallback(
    (approved: boolean) => {
      if (!chatId) return;
      void resolveApprovalStore(chatId, approved);
    },
    [chatId, resolveApprovalStore],
  );

  const resolveCheckpoint = useCallback(
    (action: "continue" | "stop") => {
      if (!chatId) return;
      void resolveCheckpointStore(chatId, action);
    },
    [chatId, resolveCheckpointStore],
  );

  const clearError = useCallback(() => {
    setLocalError(undefined);
    if (chatId) clearRunError(chatId);
  }, [chatId, clearRunError]);

  return {
    messages,
    input,
    isLoading,
    error: displayError,
    handleInputChange,
    handleSubmit,
    submitPrompt,
    addAttachments,
    removePendingAttachment,
    pendingAttachments,
    ready,
    provider,
    model,
    stop,
    wasStoppedByUser:
      (wasStoppedByUser || activeRun?.status === "aborted") && !isLoading,
    setMessages,
    setInputValue,
    clearError,
    meter: activeRun?.meter ?? null,
    pendingApproval: activeRun?.pendingApproval ?? null,
    pendingCheckpoint: activeRun?.pendingCheckpoint ?? null,
    resolveApproval,
    resolveCheckpoint,
  };
}

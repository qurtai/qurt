import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Layout from "@/components/Layout";
import Chat from "@/components/Chat";
import PromptInput from "@/components/PromptInput";
import { ChatMessages } from "./components/ChatMessages";
import { UsageMeterBadge } from "./components/UsageMeterBadge";
import { SoftCheckpointBanner } from "./components/SoftCheckpointBanner";
import { EngineApprovalCard } from "./components/EngineApprovalCard";
import type { QurtUIMessage } from "@/types/ui-message";
import { useChatRouteState } from "./hooks/useChatRouteState";
import { useChatSession } from "./hooks/useChatSession";
import { useQurtChat } from "@/hooks/useQurtChat";
import { useChatMetrics } from "./hooks/useChatMetrics";
import { useCheckpointRestoreFlow } from "./hooks/useCheckpointRestoreFlow";
import { useBrowserChatBinding } from "./hooks/useBrowserChatBinding";
import { useActiveChatStore } from "@/stores/useActiveChatStore";
import { toDownloadableMessages } from "./utils/downloadableMessages";

const ChatPage = () => {
  const [hideRightSidebar, setHideRightSidebar] = useState(false);
  const sentInitialPromptRef = useRef(false);

  const { chatId, activeListId, initialPrompt, initialAttachments } =
    useChatRouteState();
  useChatSession({ chatId, activeListId });

  const {
    activeChat: storedChat,
    isLoadingChat,
    selectWorkspaceFolder,
    saveMessages,
  } = useActiveChatStore();
  // Guard against stale activeChat while a new chatId is loading
  const activeChat = storedChat?.id === chatId ? storedChat : null;

  const initialMessages = useMemo(
    () => (activeChat?.messages ?? []) as QurtUIMessage[],
    [activeChat?.messages],
  );

  const {
    messages,
    input,
    pendingAttachments,
    handleInputChange,
    handleSubmit,
    submitPrompt,
    addAttachments,
    removePendingAttachment,
    isLoading,
    error,
    model,
    stop,
    wasStoppedByUser,
    meter,
    pendingApproval,
    pendingCheckpoint,
    resolveApproval,
    resolveCheckpoint,
  } = useQurtChat({
    chatId,
    initialMessages,
    onMessagesChange: saveMessages,
    workspaceRoot: activeChat?.terminalWorkspacePath,
  });

  const { showRestoreConfirmation, canRestore } = useCheckpointRestoreFlow({
    messages,
  });

  const { tokenUsage, maxTokens, resolvedModelId } = useChatMetrics({
    model,
    messages,
  });

  const downloadableMessages = useMemo(
    () => toDownloadableMessages(messages),
    [messages],
  );

  const openAttachment = useCallback((attachmentId: string) => {
    if (!window.qurt) return;
    void window.qurt.openAttachment(attachmentId);
  }, []);

  useEffect(() => {
    sentInitialPromptRef.current = false;
  }, [chatId]);

  // Note: switching chats intentionally does NOT stop active runs;
  // EngineManager keeps running in the main process and hydrates on return.

  useEffect(() => {
    if (
      !activeChat ||
      sentInitialPromptRef.current ||
      (!initialPrompt && initialAttachments.length === 0)
    ) {
      return;
    }

    if (activeChat.messages.length > 0) {
      sentInitialPromptRef.current = true;
      return;
    }

    sentInitialPromptRef.current = true;
    void submitPrompt(initialPrompt, initialAttachments);
  }, [activeChat, initialAttachments, initialPrompt, submitPrompt]);

  useBrowserChatBinding(chatId);

  if (isLoadingChat || !activeChat) {
    return (
      <Layout>
        <div className="flex grow items-center justify-center px-10 md:px-4">
          <div className="base2 text-n-4/75">Loading chat...</div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout
      hideRightSidebar={hideRightSidebar}
      onToggleRightSidebar={() => setHideRightSidebar((prev) => !prev)}
    >
      <Chat
        chatId={activeChat.id}
        chatGroupIds={activeChat.chatGroupIds}
        downloadMessages={downloadableMessages}
        title={activeChat.title}
        workspacePath={activeChat.terminalWorkspacePath}
        tokenUsage={tokenUsage}
        maxTokens={maxTokens}
        modelId={resolvedModelId}
        headerExtra={<UsageMeterBadge meter={meter} isRunning={isLoading} />}
      >
        <ChatMessages
          messages={messages}
          isLoading={isLoading}
          error={error}
          onOpenAttachment={openAttachment}
          onRestoreCheckpoint={showRestoreConfirmation}
          canRestore={canRestore}
          wasStoppedByUser={wasStoppedByUser}
        />
      </Chat>
      {pendingApproval && (
        <EngineApprovalCard
          approval={pendingApproval}
          onAllow={() => resolveApproval(true)}
          onReject={() => resolveApproval(false)}
        />
      )}
      {pendingCheckpoint && (
        <SoftCheckpointBanner
          checkpoint={pendingCheckpoint}
          onContinue={() => resolveCheckpoint("continue")}
          onStop={() => resolveCheckpoint("stop")}
        />
      )}
      <PromptInput
        value={input}
        onChange={handleInputChange}
        onSubmit={handleSubmit}
        attachments={pendingAttachments}
        onAddFiles={addAttachments}
        onRemoveAttachment={removePendingAttachment}
        terminalWorkspacePath={activeChat.terminalWorkspacePath}
        onSelectWorkspaceFolder={window.qurt ? selectWorkspaceFolder : undefined}
        placeholder={isLoading ? "Steer Qurt..." : "Ask anything"}
        isLoading={isLoading}
        onStop={stop}
      />
    </Layout>
  );
};

export default ChatPage;

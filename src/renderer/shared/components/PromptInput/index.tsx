import {
  type ChangeEventHandler,
  type ClipboardEvent,
  type FormEventHandler,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { useNavigate } from "react-router-dom";
import TextareaAutosize from "react-textarea-autosize";
import { toast } from "react-hot-toast";
import { Icon } from "@/utils/icons";
import { Button } from "@/components/ui/button";
import ModelSelector from "@/components/ModelSelector";
import AddFile from "./AddFile";
import type { ChatAttachment } from "@/types/chat-attachment";
import {
  Attachment,
  AttachmentInfo,
  AttachmentPreview,
  AttachmentRemove,
  Attachments,
  type AttachmentData,
} from "@/components/ai-elements/attachments";
import { useAppStore } from "@/stores/useAppStore";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatActionsStore } from "@/stores/useChatActionsStore";
import Notify from "@/components/Notify";

type PromptInputProps = {
  value: string;
  onChange: ChangeEventHandler<HTMLTextAreaElement>;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  placeholder?: string;
  attachments?: ChatAttachment[];
  onAddFiles?: (files: File[]) => void;
  onRemoveAttachment?: (attachmentId: string) => void;
  terminalWorkspacePath?: string;
  onSelectWorkspaceFolder?: () => void;
  centered?: boolean;
  /** When true, input acts as mid-flight steer while Stop remains one click away. */
  isLoading?: boolean;
  onStop?: () => void;
};

const TOAST_DURATION_MS = 10000;

const PromptInput = ({
  value,
  onChange,
  onSubmit,
  placeholder,
  attachments,
  onAddFiles,
  onRemoveAttachment,
  terminalWorkspacePath,
  onSelectWorkspaceFolder,
  centered,
  isLoading,
  onStop,
}: PromptInputProps) => {
  const { settings } = useAppStore();
  const availableModels = useAuthStore((s) => s.availableModels);
  const navigate = useNavigate();
  const inputHighlighted = useChatActionsStore((s) => s.inputHighlighted);
  const clearInputHighlight = useChatActionsStore((s) => s.clearInputHighlight);
  const borderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!inputHighlighted) return;
    const el = borderRef.current;
    if (!el) {
      clearInputHighlight();
      return;
    }
    const handleEnd = () => clearInputHighlight();
    el.addEventListener("animationend", handleEnd);
    return () => el.removeEventListener("animationend", handleEnd);
  }, [inputHighlighted, clearInputHighlight]);

  const enabledModels: Record<string, string[]> = useMemo(
    () => settings?.enabledModels ?? {},
    [settings?.enabledModels],
  );
  const enabledCount = useMemo(() => {
    const manualCount = Object.values(enabledModels).reduce(
      (sum, list) => sum + (list?.length ?? 0),
      0,
    );
    return Math.max(manualCount, availableModels.length);
  }, [availableModels.length, enabledModels]);

  const hasSelectedModel = Boolean(settings?.activeModel);
  const hasAttachments = (attachments?.length ?? 0) > 0;
  const hasText = value.trim().length > 0;

  const attachmentItems = useMemo<AttachmentData[]>(
    () =>
      (attachments ?? []).map((attachment) => ({
        id: attachment.id,
        filename: attachment.name,
        mediaType: attachment.mediaType,
        type: "file",
        url: "",
      })),
    [attachments],
  );

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if ((hasText || (!isLoading && hasAttachments)) && onSubmit) {
        const form = (e.target as HTMLTextAreaElement).closest("form");
        if (form) form.requestSubmit();
      }
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files ?? []);
    if (files.length > 0) {
      onAddFiles?.(files);
    }
  };

  const handleSubmit: FormEventHandler<HTMLFormElement> = (event) => {
    // Mid-flight steering skips model setup checks because a run is already live
    if (isLoading) {
      onSubmit?.(event);
      return;
    }

    if (enabledCount === 0) {
      event.preventDefault();
      toast(
        (t) => (
          <Notify>
            <div className="ml-3 mr-6 base2 md:mx-0 md:my-2">
              Connect ChatGPT, a local model, or an API key in Settings to start.
            </div>
            <Button
              size="sm"
              className="ml-2 shrink-0"
              onClick={() => {
                navigate("/settings");
                toast.dismiss(t.id);
              }}
            >
              Setup
            </Button>
          </Notify>
        ),
        { duration: TOAST_DURATION_MS },
      );
      return;
    }
    if (!hasSelectedModel) {
      event.preventDefault();
      toast(
        (t) => (
          <Notify>
            <div className="ml-3 base2">Choose a model to continue.</div>
            <Button
              size="sm"
              variant="ghost"
              className="ml-2 shrink-0 text-n-1 hover:text-n-1/90"
              onClick={() => toast.dismiss(t.id)}
            >
              Dismiss
            </Button>
          </Notify>
        ),
        { duration: TOAST_DURATION_MS },
      );
      return;
    }
    onSubmit?.(event);
  };

  return (
    <div
      className={`relative z-5 w-full ${
        centered
          ? "px-0"
          : "px-10 pb-6 before:absolute before:-top-6 before:left-0 before:right-6 before:bottom-1/2 before:bg-gradient-to-b before:to-n-1 before:from-n-1/0 before:pointer-events-none 2xl:px-6 2xl:pb-5 md:px-4 md:pb-4 dark:before:to-n-6 dark:before:from-n-6/0"
      }`}
    >
      <form onSubmit={handleSubmit}>
        <div
          ref={borderRef}
          className={`relative z-2 border-2 rounded-2xl transition-colors ${
            inputHighlighted
              ? "animate-prompt-highlight border-primary-1"
              : "border-n-3 dark:border-n-5"
          }`}
        >
          {hasAttachments && (
            <div className="overflow-hidden rounded-t-2xl border-b-2 border-n-3 px-4 py-3 dark:border-n-5">
              <Attachments className="w-full" variant="list">
                {attachmentItems.map((attachment) => (
                  <Attachment
                    data={attachment}
                    key={attachment.id}
                    onRemove={
                      onRemoveAttachment
                        ? () => onRemoveAttachment(attachment.id)
                        : undefined
                    }
                  >
                    <AttachmentPreview />
                    <AttachmentInfo showMediaType />
                    <AttachmentRemove />
                  </Attachment>
                ))}
              </Attachments>
            </div>
          )}
          <div
            className={`relative flex items-center min-h-[3.5rem] px-5 text-0 ${
              isLoading && hasText ? "pr-28" : "pr-14"
            }`}
          >
            <TextareaAutosize
              className="w-full py-3 bg-transparent body2 text-n-7 outline-none resize-none placeholder:text-n-4/75 dark:text-n-1 dark:placeholder:text-n-4"
              maxRows={5}
              autoFocus
              value={value}
              onChange={onChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                placeholder || (isLoading ? "Steer Qurt..." : "Ask Qurt anything")
              }
            />
            <div className="absolute right-3 bottom-2 flex items-center gap-2">
              {isLoading && hasText && (
                <button
                  className="group w-10 h-10 bg-primary-1 rounded-xl transition-colors hover:bg-primary-1/90"
                  type="submit"
                  title="Steer Qurt"
                  aria-label="Steer Qurt"
                >
                  <Icon className="stroke-n-1" name="arrow-up" />
                </button>
              )}
              {isLoading && onStop ? (
                <button
                  className="group w-10 h-10 bg-n-7 dark:bg-n-5 rounded-xl transition-colors hover:bg-n-6"
                  type="button"
                  onClick={onStop}
                  title="Stop"
                  aria-label="Stop"
                >
                  <Icon className="stroke-n-1" name="stop" />
                </button>
              ) : (
                (hasText || hasAttachments) && (
                  <button
                    className="group w-10 h-10 bg-primary-1 rounded-xl transition-colors hover:bg-primary-1/90"
                    type="submit"
                    aria-label="Send"
                  >
                    <Icon className="stroke-n-1" name="arrow-up" />
                  </button>
                )
              )}
            </div>
          </div>
          <div className="relative flex flex-wrap items-center gap-2 px-3 pb-2.5">
            <AddFile onSelectFiles={onAddFiles} />
            <ModelSelector direction="up" compact />
            {onSelectWorkspaceFolder && (
              <Button
                type="button"
                variant="ghost"
                onClick={onSelectWorkspaceFolder}
                className="h-9 py-1 px-2 hover:text-n-7 dark:text-n-4 dark:hover:text-n-1 truncate max-w-[12rem]"
                title={
                  terminalWorkspacePath || "Select workspace folder for agent"
                }
              >
                {terminalWorkspacePath ? (
                  <span
                    className="truncate flex items-center gap-1.5"
                    title={terminalWorkspacePath}
                  >
                    <Icon className="size-4 shrink-0" name="folder" />
                    {terminalWorkspacePath.split(/[/\\]/).pop() ||
                      terminalWorkspacePath}
                  </span>
                ) : (
                  <>
                    <Icon className="size-4 shrink-0" name="folder" />
                    Select workspace
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
};

export default PromptInput;

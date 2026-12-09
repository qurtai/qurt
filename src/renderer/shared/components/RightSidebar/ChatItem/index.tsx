import { Link } from "react-router-dom";
import Image from "@/components/Image";
import { Icon } from "@/utils/icons";
import {
  type ChatHistoryListItem,
  formatWorkspaceBadge,
} from "@/services/chat-service";
import { DEFAULT_CHAT_TITLE } from "@/stores/chat-store";
import { isRunStatusActive, useEngineStore } from "@/stores/useEngineStore";

type ChatItemProps = {
    item: ChatHistoryListItem;
    active: boolean;
    onToggleActive: (chatId: string) => void;
};

/** Use message preview as main label when title is still the default. */
function getDisplayLabels(item: ChatHistoryListItem) {
    const useContentAsMain =
        item.title === DEFAULT_CHAT_TITLE &&
        item.content &&
        item.content !== "No messages yet";
    return {
        main: useContentAsMain ? item.content : item.title,
        sub: useContentAsMain ? null : item.content,
    };
}

const ChatItem = ({ item, active, onToggleActive }: ChatItemProps) => {
    const { main, sub } = getDisplayLabels(item);
    const workspaceBadge = formatWorkspaceBadge(item.terminalWorkspacePath);
    const isRunning = useEngineStore((s) =>
        isRunStatusActive(s.runsByChatId[item.id]?.status),
    );
    return (
        <div className="relative mt-2">
            <button
                className={`absolute z-1 top-3 left-3 flex justify-center items-center border-2 border-n-4/50 dark:border-n-3 w-5.5 h-5.5 rounded-md transition-colors ${
                    active && "border-primary-1 bg-primary-1"
                }`}
                onClick={() => onToggleActive(item.id)}
            >
                <Icon
                    className={`size-4 stroke-n-1 opacity-0 transition-opacity ${
                        active && "opacity-100"
                    }`}
                    name="check"
                />
            </button>
            <Link className="block" to={item.url}>
                <div
                    className={`group py-3 pl-12 pr-3 rounded-xl transition-colors hover:bg-n-3/75 dark:hover:bg-n-5 ${
                        active && "bg-n-3/75 dark:bg-n-5"
                    }`}
                >
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 base1 font-semibold dark:text-n-1 min-w-0 flex-1">
                            {isRunning && (
                                <span
                                    aria-label="Running in background"
                                    title="Running in background"
                                    className="h-2 w-2 shrink-0 rounded-full bg-primary-2 animate-pulse"
                                />
                            )}
                            <span className="truncate">{main}</span>
                        </div>
                        <span className="caption1 text-n-4 dark:text-n-3 shrink-0">
                            {item.time}
                        </span>
                    </div>
                    {sub !== null && (
                        <div className="mt-1 truncate caption1 text-n-4 dark:text-n-3">
                            {sub}
                        </div>
                    )}
                    {workspaceBadge && (
                        <span
                            className="mt-1 inline-block caption2 px-1.5 py-0.5 rounded bg-n-3 dark:bg-n-5 text-n-5 dark:text-n-3 truncate max-w-[7rem]"
                            title={item.terminalWorkspacePath}
                        >
                            {workspaceBadge}
                        </span>
                    )}
                    {item.image && (
                        <div className="relative mt-4 mb-4 aspect-[1.5]">
                            <Image
                                className="rounded-lg object-cover"
                                src={item.image}
                                fill
                                sizes="(max-width: 768px) 100vw, (max-width: 1023px) 50vw, 20vw"
                                alt=""
                            />
                        </div>
                    )}
                </div>
            </Link>
        </div>
    );
};

export default ChatItem;

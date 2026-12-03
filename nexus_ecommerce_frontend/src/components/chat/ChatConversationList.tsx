import { Loader2, Search } from "lucide-react";
import { Button } from "../ui/button";
import type { ChatConversation } from "../../types/chatType";

type ChatConversationListProps = {
  conversations: ChatConversation[];
  selectedId: string | null;
  search: string;
  isLoading: boolean;
  onBack: () => void;
  onSearch: (value: string) => void;
  onSelect: (id: string) => void;
};

export function ChatConversationList({
  conversations,
  selectedId,
  search,
  isLoading,
  onBack,
  onSearch,
  onSelect,
}: ChatConversationListProps) {
  return (
    <aside
      className={`w-full border-b border-border lg:w-[340px] lg:shrink-0 lg:border-b-0 lg:border-r ${selectedId ? "hidden lg:block" : "block"}`}
    >
      <div className="border-b border-border p-4">
        <div className="mb-3 flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={onBack}
            aria-label="Quay lại"
          >
            <span aria-hidden="true">←</span>
          </Button>
          <div>
            <p className="text-lg font-extrabold text-heading">Tin nhắn</p>
            <p className="text-xs text-muted">Trao đổi cùng người bán</p>
          </div>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2">
          <Search className="h-4 w-4 text-muted" />
          <input
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Tìm cuộc trò chuyện"
            className="min-w-0 flex-1 bg-transparent text-sm text-text outline-none"
          />
        </label>
      </div>
      <div className="max-h-[calc(100vh-240px)] overflow-y-auto">
        {isLoading && (
          <div className="flex items-center gap-2 p-5 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin" /> Đang tải...
          </div>
        )}
        {!isLoading && !conversations.length && (
          <div className="p-8 text-center text-sm text-muted">
            Chưa có cuộc trò chuyện nào.
          </div>
        )}
        {conversations.map((conversation) => (
          <button
            key={conversation.id}
            type="button"
            onClick={() => onSelect(conversation.id)}
            className={`flex w-full gap-3 border-b border-border px-4 py-4 text-left transition-colors ${selectedId === conversation.id ? "bg-primary-soft" : "hover:bg-surface"}`}
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-base font-bold text-white">
              {conversation.participantName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-bold text-heading">
                  {conversation.participantName}
                </p>
                {conversation.unreadCount ? (
                  <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-white">
                    {conversation.unreadCount}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 truncate text-xs text-muted">
                {conversation.lastMessage?.preview || "Bắt đầu cuộc trò chuyện"}
              </p>
              {conversation.context.title && (
                <p className="mt-1 truncate text-[11px] text-primary">
                  {conversation.context.title}
                </p>
              )}
            </div>
          </button>
        ))}
      </div>
    </aside>
  );
}

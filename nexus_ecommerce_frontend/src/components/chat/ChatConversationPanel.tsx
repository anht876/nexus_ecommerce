import { ArrowLeft, MessageCircle, Wifi } from "lucide-react";
import { Button } from "../ui/button";
import { ChatComposer } from "./ChatComposer";
import { ChatMessageList } from "./ChatMessageList";
import type {
  ChatConversation,
  ChatMessage,
  ChatPresence,
} from "../../types/chatType";
import type { RealtimeStatus } from "../../types/realtimeType";

type ChatConversationPanelProps = {
  conversation: ChatConversation | null;
  messages: ChatMessage[];
  currentUserId?: string;
  presence: ChatPresence | null;
  realtimeStatus: RealtimeStatus;
  isLoading: boolean;
  isSending: boolean;
  hasMore: boolean;
  draft: string;
  files: File[];
  uploadPercent: number | null;
  errorMessage: string | null;
  isEmojiOpen: boolean;
  messageEndRef: React.RefObject<HTMLDivElement | null>;
  onBack: () => void;
  onLoadOlder: () => void;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onFilesChange: (files: File[]) => void;
  onToggleEmoji: () => void;
  onSelectEmoji: (emoji: string) => void;
};

export function ChatConversationPanel({
  conversation,
  messages,
  currentUserId,
  presence,
  realtimeStatus,
  isLoading,
  isSending,
  hasMore,
  draft,
  files,
  uploadPercent,
  errorMessage,
  isEmojiOpen,
  messageEndRef,
  onBack,
  onLoadOlder,
  onDraftChange,
  onSubmit,
  onFilesChange,
  onToggleEmoji,
  onSelectEmoji,
}: ChatConversationPanelProps) {
  if (!conversation) {
    return (
      <section className="hidden min-h-[640px] flex-1 flex-col items-center justify-center p-8 text-center text-muted lg:flex">
        <MessageCircle className="mb-3 h-12 w-12 text-primary" />
        <p className="font-bold text-heading">Chọn cuộc trò chuyện</p>
        <p className="mt-1 text-sm">Chọn người bán để bắt đầu trao đổi.</p>
      </section>
    );
  }

  return (
    <section className="flex min-h-[640px] flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onBack}
          aria-label="Quay lại danh sách"
        >
          <ArrowLeft />
        </Button>
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary">
          {conversation.participantName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-heading">
            {conversation.participantName}
          </p>
          <p className="flex items-center gap-1 text-xs text-muted">
            <span className={presence?.online ? "text-success" : "text-muted"}>
              ●
            </span>
            {presence?.online ? "Đang hoạt động" : "Ngoại tuyến"}
          </p>
        </div>
        <div className="hidden items-center gap-1 text-xs text-muted sm:flex">
          <Wifi className="h-4 w-4" />
          {realtimeStatus === "connected" ? "Đã kết nối" : "Đang chờ kết nối"}
        </div>
      </header>
      {errorMessage && (
        <p className="border-b border-border bg-white px-4 pt-3 text-xs text-danger sm:px-6">
          {errorMessage}
        </p>
      )}
      <ChatMessageList
        messages={messages}
        currentUserId={currentUserId}
        isLoading={isLoading}
        hasMore={hasMore}
        onLoadOlder={onLoadOlder}
        messageEndRef={messageEndRef}
      />
      <ChatComposer
        draft={draft}
        files={files}
        isSending={isSending}
        uploadPercent={uploadPercent}
        isEmojiOpen={isEmojiOpen}
        onDraftChange={onDraftChange}
        onSubmit={onSubmit}
        onFilesChange={onFilesChange}
        onToggleEmoji={onToggleEmoji}
        onSelectEmoji={onSelectEmoji}
      />
    </section>
  );
}

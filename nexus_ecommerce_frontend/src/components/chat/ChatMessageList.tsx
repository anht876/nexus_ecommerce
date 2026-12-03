import { useState } from "react";
import { Check, FileText, Loader2 } from "lucide-react";
import { Button } from "../ui/button";
import { downloadChatAttachment } from "../../api/chatApi";
import { formatDateTime } from "../../lib/format";
import type { ChatMessage } from "../../types/chatType";
import { ChatImageAttachment } from "./ChatImageAttachment";

type ChatMessageListProps = {
  messages: ChatMessage[];
  currentUserId?: string;
  isLoading: boolean;
  hasMore: boolean;
  onLoadOlder: () => void;
  messageEndRef: React.RefObject<HTMLDivElement | null>;
};

export function ChatMessageList({
  messages,
  currentUserId,
  isLoading,
  hasMore,
  onLoadOlder,
  messageEndRef,
}: ChatMessageListProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const downloadAttachment = (
    conversationId: string,
    messageId: string,
    attachmentId: string,
    fileName: string,
  ) => {
    setDownloadingId(attachmentId);
    downloadChatAttachment(conversationId, messageId, attachmentId, fileName)
      .catch(() => undefined)
      .finally(() => setDownloadingId(null));
  };

  return (
    <div className="flex-1 overflow-y-auto bg-surface px-4 py-5 sm:px-6">
      {hasMore && (
        <div className="mb-4 text-center">
          <Button
            variant="outline"
            size="sm"
            onClick={onLoadOlder}
            disabled={isLoading}
          >
            Tải tin cũ hơn
          </Button>
        </div>
      )}
      {isLoading && !messages.length && (
        <div className="flex justify-center py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
      <div className="space-y-3">
        {messages.map((message) => {
          const own = message.senderId === currentUserId;
          return (
            <div
              key={message.id}
              className={`flex ${own ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 sm:max-w-[70%] ${own ? "rounded-br-md bg-primary text-white" : "rounded-bl-md border border-border bg-white text-text"}`}
              >
                {message.content && (
                  <p className="whitespace-pre-wrap break-words text-sm">
                    {message.content}
                  </p>
                )}
                {message.attachments.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {message.attachments.map((attachment) =>
                      attachment.isImage ? (
                        <ChatImageAttachment
                          key={attachment.id}
                          conversationId={message.conversationId}
                          messageId={message.id}
                          attachmentId={attachment.id}
                          fileName={attachment.originalName}
                        />
                      ) : (
                        <button
                          key={attachment.id}
                          type="button"
                          onClick={() =>
                            downloadAttachment(
                              message.conversationId,
                              message.id,
                              attachment.id,
                              attachment.originalName,
                            )
                          }
                          disabled={downloadingId === attachment.id}
                          className={`flex w-full items-center gap-2 rounded-lg p-2 text-left text-xs underline disabled:opacity-60 ${own ? "bg-primary-hover" : "bg-surface"}`}
                        >
                          <FileText className="h-4 w-4" />
                          <span className="truncate">
                            {downloadingId === attachment.id
                              ? "Đang tải..."
                              : attachment.originalName}
                          </span>
                        </button>
                      ),
                    )}
                  </div>
                )}
                <p
                  className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${own ? "text-white/70" : "text-muted"}`}
                >
                  {formatDateTime(message.createdAt)}{" "}
                  {own && <Check className="h-3 w-3" />}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <div ref={messageEndRef} />
    </div>
  );
}

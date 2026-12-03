import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getChatConversations,
  getChatMessages,
  getChatPresence,
  markChatRead,
  sendChatMessage,
  uploadChatAttachments,
} from "../api/chatApi";
import { ChatConversationList } from "../components/chat/ChatConversationList";
import { ChatConversationPanel } from "../components/chat/ChatConversationPanel";
import { useRealtime } from "../hooks/useRealtime";
import type { StoredUser } from "../types/authType";
import { CHAT_UNREAD_COUNT_REFRESH_EVENT } from "../hooks/useChatUnreadCount";
import type {
  ChatConversation,
  ChatMessage,
  ChatPresence,
} from "../types/chatType";

const getChatErrorMessage = (error: unknown, fallback: string) => {
  if (!(error instanceof Error) || !error.message) return fallback;
  return /backend|frontend|\bapi\b|endpoint|database|\bsql\b|exception|stack trace|payload|\b500\b|uuid/i.test(
    error.message,
  )
    ? fallback
    : error.message;
};

type ChatViewProps = {
  currentUser: StoredUser | null;
  initialConversationId?: string | null;
  onConversationChange?: (conversationId: string | null) => void;
  onBack: () => void;
};

export function ChatView({
  currentUser,
  initialConversationId,
  onConversationChange,
  onBack,
}: ChatViewProps) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialConversationId || null,
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [presence, setPresence] = useState<ChatPresence | null>(null);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isMessagesLoading, setIsMessagesLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const messageEndRef = useRef<HTMLDivElement | null>(null);
  const selectedConversation = useMemo(
    () => conversations.find((item) => item.id === selectedId) || null,
    [conversations, selectedId],
  );

  const loadConversations = useCallback(() => {
    setIsLoading(true);
    getChatConversations(search)
      .then((result) => {
        setConversations(result.items);
        setSelectedId((current) =>
          current && result.items.some((item) => item.id === current)
            ? current
            : result.items[0]?.id || null,
        );
      })
      .catch((error: unknown) => {
        setErrorMessage(
          getChatErrorMessage(error, "Không thể tải cuộc trò chuyện."),
        );
      })
      .finally(() => setIsLoading(false));
  }, [search]);

  const loadMessages = useCallback(
    (conversationId: string) => {
      setIsMessagesLoading(true);
      getChatMessages(conversationId)
        .then((result) => {
          setMessages(result.items);
          setHasMore(result.pagination.hasMore);
          setNextBefore(result.pagination.nextBefore);
          return Promise.all([
            markChatRead(conversationId),
            getChatPresence(conversationId),
          ]).then((result) => {
            loadConversations();
            window.dispatchEvent(new Event(CHAT_UNREAD_COUNT_REFRESH_EVENT));
            return result;
          });
        })
        .then(([, nextPresence]) => setPresence(nextPresence))
        .catch((error: unknown) => {
          setErrorMessage(
            getChatErrorMessage(error, "Không thể tải tin nhắn."),
          );
        })
        .finally(() => setIsMessagesLoading(false));
    },
    [loadConversations],
  );

  useEffect(() => {
    const timer = window.setTimeout(loadConversations, 250);
    return () => window.clearTimeout(timer);
  }, [loadConversations]);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (selectedId) loadMessages(selectedId);
    else setMessages([]);
  }, [loadMessages, selectedId]);

  useEffect(() => {
    messageEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const realtime = useRealtime({
    enabled: Boolean(currentUser),
    onEvent: (event) => {
      if (event.type === "chat.conversation.created") loadConversations();
      if (event.type === "chat.message.created" && selectedId) {
        loadMessages(selectedId);
      }
      if (event.type === "chat.message.read") loadConversations();
    },
  });

  const submitMessage = () => {
    if (!selectedId || !draft.trim() || isSending) return;
    const content = draft.trim();
    setDraft("");
    setIsSending(true);
    sendChatMessage(selectedId, content)
      .then(() => loadMessages(selectedId))
      .catch((error: unknown) => {
        setDraft(content);
        setErrorMessage(getChatErrorMessage(error, "Không thể gửi tin nhắn."));
      })
      .finally(() => setIsSending(false));
  };

  const submitFiles = () => {
    if (!selectedId || !files.length || isSending) return;
    setIsSending(true);
    setUploadPercent(0);
    uploadChatAttachments(selectedId, files, "", (event) => {
      if (event.total) {
        setUploadPercent(Math.round((event.loaded / event.total) * 100));
      }
    })
      .then(() => {
        setFiles([]);
        return loadMessages(selectedId);
      })
      .catch((error: unknown) => {
        setErrorMessage(getChatErrorMessage(error, "Không thể gửi tệp."));
      })
      .finally(() => {
        setIsSending(false);
        setUploadPercent(null);
      });
  };

  const selectConversation = (conversationId: string | null) => {
    setSelectedId(conversationId);
    onConversationChange?.(conversationId);
  };

  const loadOlderMessages = () => {
    if (!selectedId || !hasMore || !nextBefore || isMessagesLoading) return;
    getChatMessages(selectedId, nextBefore)
      .then((result) => {
        setMessages((current) => [...result.items, ...current]);
        setHasMore(result.pagination.hasMore);
        setNextBefore(result.pagination.nextBefore);
      })
      .catch(() => setErrorMessage("Không thể tải thêm tin nhắn."));
  };

  return (
    <main className="min-h-[calc(100vh-72px)] bg-surface px-4 py-5 sm:px-6 lg:px-8">
      <section className="mx-auto flex max-w-[1400px] overflow-hidden rounded-2xl border border-border bg-white shadow-sm lg:h-[calc(100vh-120px)] lg:min-h-[640px]">
        <ChatConversationList
          conversations={conversations}
          selectedId={selectedId}
          search={search}
          isLoading={isLoading}
          onBack={onBack}
          onSearch={setSearch}
          onSelect={(conversationId) => selectConversation(conversationId)}
        />
        <ChatConversationPanel
          conversation={selectedConversation}
          messages={messages}
          currentUserId={currentUser?.id}
          presence={presence}
          realtimeStatus={realtime.status}
          isLoading={isMessagesLoading}
          isSending={isSending}
          hasMore={hasMore}
          draft={draft}
          files={files}
          uploadPercent={uploadPercent}
          errorMessage={errorMessage}
          isEmojiOpen={isEmojiOpen}
          messageEndRef={messageEndRef}
          onBack={() => selectConversation(null)}
          onLoadOlder={loadOlderMessages}
          onDraftChange={setDraft}
          onSubmit={files.length > 0 ? submitFiles : submitMessage}
          onFilesChange={setFiles}
          onToggleEmoji={() => setIsEmojiOpen((value) => !value)}
          onSelectEmoji={(emoji) => {
            setDraft((value) => `${value}${emoji}`);
            setIsEmojiOpen(false);
          }}
        />
      </section>
    </main>
  );
}

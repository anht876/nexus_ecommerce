import type { AxiosProgressEvent } from "axios";
import { commerceClient } from "./axiosConfig";
import type {
  ChatApiPayload,
  ChatConversation,
  ChatConversationDetail,
  ChatConversationList,
  ChatMessage,
  ChatMessageList,
  ChatPresence,
} from "../types/chatType";

function unwrap<T>(payload: ChatApiPayload<T>): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    const data = payload.data;
    if (data !== undefined) return data;
  }
  return payload as T;
}

function idempotencyKey(): string {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
}

export function getChatUnreadCount(): Promise<{ unreadCount: number }> {
  return commerceClient
    .get<ChatApiPayload<{ unreadCount: number }>>(
      "/chat/conversations/unread-count",
    )
    .then((response) => unwrap(response.data));
}

export function getChatConversations(
  search = "",
  page = 1,
): Promise<ChatConversationList> {
  return commerceClient
    .get<ChatApiPayload<ChatConversationList>>("/chat/conversations", {
      params: {
        page,
        limit: 30,
        search: search.trim() || undefined,
      },
    })
    .then((response) => unwrap(response.data));
}

export function getChatAttachmentBlob(
  conversationId: string,
  messageId: string,
  attachmentId: string,
): Promise<Blob> {
  return commerceClient
    .get<Blob>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      { responseType: "blob" },
    )
    .then((response) => response.data);
}

export function downloadChatAttachment(
  conversationId: string,
  messageId: string,
  attachmentId: string,
  fileName: string,
): Promise<void> {
  return getChatAttachmentBlob(conversationId, messageId, attachmentId).then(
    (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  );
}

export function getChatConversation(
  conversationId: string,
): Promise<ChatConversationDetail> {
  return commerceClient
    .get<ChatApiPayload<ChatConversationDetail>>(
      `/chat/conversations/${encodeURIComponent(conversationId)}`,
    )
    .then((response) => unwrap(response.data));
}

export function createChatConversation(
  participantId: string,
  productId?: string,
): Promise<{ conversation: ChatConversation; created: boolean }> {
  const payload = {
    participantId,
    ...(productId ? { productId } : {}),
  };
  return commerceClient
    .post<ChatApiPayload<{ conversation: ChatConversation; created: boolean }>>(
      "/chat/conversations",
      payload,
    )
    .then((response) => unwrap(response.data));
}

export function getChatMessages(
  conversationId: string,
  before?: string | null,
): Promise<ChatMessageList> {
  return commerceClient
    .get<ChatApiPayload<ChatMessageList>>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      {
        params: {
          limit: 50,
          before: before || undefined,
        },
      },
    )
    .then((response) => unwrap(response.data));
}

export function sendChatMessage(
  conversationId: string,
  content: string,
): Promise<{ message: ChatMessage }> {
  const payload = {
    content,
    messageType: "TEXT" as const,
    clientMessageId: idempotencyKey(),
  };
  return commerceClient
    .post<ChatApiPayload<{ message: ChatMessage }>>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages`,
      payload,
    )
    .then((response) => unwrap(response.data));
}

export function markChatRead(conversationId: string): Promise<unknown> {
  return commerceClient.post(
    `/chat/conversations/${encodeURIComponent(conversationId)}/read`,
    {},
  );
}

export function getChatPresence(conversationId: string): Promise<ChatPresence> {
  return commerceClient
    .get<ChatApiPayload<ChatPresence>>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/presence`,
    )
    .then((response) => unwrap(response.data));
}

export function uploadChatAttachments(
  conversationId: string,
  files: File[],
  caption: string,
  onUploadProgress?: (event: AxiosProgressEvent) => void,
): Promise<{ message: ChatMessage }> {
  const formData = new FormData();
  files.forEach((file) => formData.append("files", file));
  if (caption.trim()) formData.append("caption", caption.trim());
  formData.append("clientMessageId", idempotencyKey());
  return commerceClient
    .post<ChatApiPayload<{ message: ChatMessage }>>(
      `/chat/conversations/${encodeURIComponent(conversationId)}/messages/attachments`,
      formData,
      { onUploadProgress },
    )
    .then((response) => unwrap(response.data));
}

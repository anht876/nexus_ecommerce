import type { ApiEnvelope } from "./apiType";

export type ChatMessageType = "TEXT" | "EMOJI" | "ATTACHMENT" | "PRODUCT";
export type ChatConversationStatus = "OPEN" | "CLOSED";

export type ChatAttachment = {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  isImage: boolean;
  createdAt: string;
  downloadPath: string;
};

export type ChatProduct = {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  status: "ACTIVE";
  sellerId: string;
  price: number | null;
  currency: string;
  imageUrl: string | null;
  skuCodes: string[];
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  clientMessageId: string | null;
  content: string;
  messageType: ChatMessageType;
  attachments: ChatAttachment[];
  productSnapshot: ChatProduct | null;
  editedAt: string | null;
  deletedAt: string | null;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ChatConversation = {
  id: string;
  buyerId: string;
  sellerId: string;
  participantId: string;
  participantName: string;
  context: {
    type: "GENERAL" | "PRODUCT";
    id: string | null;
    title: string | null;
  };
  status: ChatConversationStatus;
  lastMessage: {
    id: string;
    preview: string | null;
    sentAt: string | null;
  } | null;
  archived: boolean;
  updatedAt: string;
  createdAt: string;
  unreadCount?: number;
};

export type ChatParticipant = {
  id: string;
  displayName: string;
};

export type ChatConversationDetail = ChatConversation & {
  participant: ChatParticipant;
};

export type ChatConversationList = {
  items: ChatConversation[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type ChatMessageList = {
  items: ChatMessage[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextBefore: string | null;
  };
};

export type ChatPresence = {
  participantId: string;
  online: boolean;
  lastActiveAt: string | null;
  lastActiveMinutes: number | null;
  status: "ONLINE" | "OFFLINE" | "UNKNOWN";
};

export type ChatApiPayload<T> = T | ApiEnvelope<T>;

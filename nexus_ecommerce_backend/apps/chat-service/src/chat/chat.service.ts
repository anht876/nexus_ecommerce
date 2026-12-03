import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import type { ChatAuthenticatedUser } from '../auth/jwt-auth.guard.js';
import { ChatBlockEntity } from '../database/entities/chat-block.entity.js';
import {
  ChatConversationEntity,
  type ChatContextType,
} from '../database/entities/chat-conversation.entity.js';
import { ChatMessageEntity } from '../database/entities/chat-message.entity.js';
import type {
  ChatAttachmentRecord,
  ChatProductSnapshot,
} from '../database/entities/chat-message.entity.js';
import { CatalogProductClient } from '../identity/catalog-product.client.js';
import { IdentityProfileClient } from '../identity/identity-profile.client.js';
import { ChatRealtimePublisher } from '../common/chat-realtime.publisher.js';
import { ChatAttachmentStorage } from './chat-attachment.storage.js';
import type {
  CreateConversationDto,
  EditMessageDto,
  ListConversationsDto,
  ListMessagesDto,
  SendMessageDto,
} from './dto/chat.dto.js';

const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;
const MESSAGE_DELETED_CONTENT = 'Tin nhắn đã được thu hồi.';

type PartyRole = 'BUYER' | 'SELLER';

@Injectable()
export class ChatService {
  constructor(
    private readonly db: DataSource,
    @InjectRepository(ChatConversationEntity)
    private readonly conversations: Repository<ChatConversationEntity>,
    @InjectRepository(ChatMessageEntity)
    private readonly messages: Repository<ChatMessageEntity>,
    @InjectRepository(ChatBlockEntity)
    private readonly blocks: Repository<ChatBlockEntity>,
    private readonly identity: IdentityProfileClient,
    private readonly catalog: CatalogProductClient,
    private readonly realtime: ChatRealtimePublisher,
    private readonly attachmentStorage: ChatAttachmentStorage,
  ) {}

  async createConversation(
    user: ChatAuthenticatedUser,
    dto: CreateConversationDto,
  ) {
    if (dto.participantId === user.id) {
      throw new BadRequestException({
        code: 'CHAT_SELF_CONVERSATION_FORBIDDEN',
        message: 'A user cannot create a conversation with themselves.',
      });
    }
    const [callerProfile, peer] = await Promise.all([
      this.identity.getChatProfile(user.id),
      this.identity.getChatProfile(dto.participantId),
    ]);
    if (callerProfile.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'CHAT_CALLER_NOT_ACTIVE',
        message: 'Your account is not active and cannot start a chat.',
      });
    }
    if (peer.status !== 'ACTIVE') {
      throw new NotFoundException({
        code: 'CHAT_PARTICIPANT_UNAVAILABLE',
        message: 'The selected chat participant is not active.',
      });
    }
    const isCallerBuyer = this.resolveCallerIsBuyer(
      callerProfile.roles,
      peer.roles,
      dto.asRole,
    );
    const buyerId = isCallerBuyer ? user.id : peer.id;
    const sellerId = isCallerBuyer ? peer.id : user.id;
    const buyerName = isCallerBuyer
      ? this.safeName(callerProfile.fullName)
      : this.safeName(peer.fullName);
    const sellerName = isCallerBuyer
      ? this.safeName(peer.fullName)
      : this.safeName(callerProfile.fullName);

    let contextType: ChatContextType = 'GENERAL';
    let contextId: string | null = null;
    let contextKey = 'GENERAL';
    let contextTitle: string | null = null;
    if (dto.productId) {
      const product = await this.catalog.getActiveProduct(dto.productId);
      if (product.seller_id !== sellerId) {
        throw new ForbiddenException({
          code: 'CHAT_PRODUCT_SELLER_MISMATCH',
          message:
            'The selected product does not belong to the seller in this conversation.',
        });
      }
      contextType = 'PRODUCT';
      contextId = product.id;
      contextKey = `PRODUCT:${product.id}`;
      contextTitle = product.name.slice(0, 200);
    }

    const existing = await this.conversations.findOne({
      where: { buyerId, sellerId, contextKey },
    });
    if (existing) {
      const refreshed = await this.unarchiveForUser(existing, user.id);
      return {
        conversation: this.serializeConversation(refreshed, user.id),
        created: false,
      };
    }

    const conversation = this.conversations.create({
      buyerId,
      sellerId,
      buyerName,
      sellerName,
      contextType,
      contextId,
      contextKey,
      contextTitle,
      status: 'OPEN',
      lastMessageId: null,
      lastMessageAt: null,
      lastMessagePreview: null,
      buyerLastReadAt: null,
      sellerLastReadAt: null,
      buyerArchivedAt: null,
      sellerArchivedAt: null,
    });
    try {
      const saved = await this.conversations.save(conversation);
      void this.realtime.publish(
        'chat.conversation.created',
        {
          conversationId: saved.id,
          contextType: saved.contextType,
          contextId: saved.contextId,
        },
        [buyerId, sellerId],
      );
      return {
        conversation: this.serializeConversation(saved, user.id),
        created: true,
      };
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const concurrent = await this.conversations.findOne({
          where: { buyerId, sellerId, contextKey },
        });
        if (concurrent) {
          const refreshed = await this.unarchiveForUser(concurrent, user.id);
          return {
            conversation: this.serializeConversation(refreshed, user.id),
            created: false,
          };
        }
      }
      throw error;
    }
  }

  async listConversations(
    user: ChatAuthenticatedUser,
    query: ListConversationsDto,
  ) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const builder = this.conversations
      .createQueryBuilder('conversation')
      .where(
        '(conversation.buyerId = :currentUserId OR conversation.sellerId = :currentUserId)',
        {
          currentUserId: user.id,
        },
      );
    if (!query.includeArchived) {
      builder.andWhere(
        '((conversation.buyerId = :currentUserId AND conversation.buyerArchivedAt IS NULL) OR (conversation.sellerId = :currentUserId AND conversation.sellerArchivedAt IS NULL))',
      );
    }
    if (query.search?.trim()) {
      builder.andWhere(
        '(conversation.buyerName ILIKE :search OR conversation.sellerName ILIKE :search OR conversation.contextTitle ILIKE :search)',
        { search: `%${query.search.trim()}%` },
      );
    }
    const [entities, total] = await builder
      .orderBy('conversation.updatedAt', 'DESC')
      .addOrderBy('conversation.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    const unreadRows: Array<{ conversation_id: string; unread_count: number }> =
      entities.length
        ? await this.db.query(
            `SELECT conversation_id, COUNT(*)::int AS unread_count
               FROM chat_messages
              WHERE conversation_id = ANY($1::uuid[])
                AND sender_id <> $2
                AND read_at IS NULL
                AND deleted_at IS NULL
              GROUP BY conversation_id`,
            [entities.map((conversation) => conversation.id), user.id],
          )
        : [];
    const unreadByConversation = new Map(
      unreadRows.map((row) => [row.conversation_id, Number(row.unread_count)]),
    );
    return {
      items: entities.map((conversation) => ({
        ...this.serializeConversation(conversation, user.id),
        unreadCount: unreadByConversation.get(conversation.id) ?? 0,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getConversation(user: ChatAuthenticatedUser, conversationId: string) {
    const conversation = await this.requireConversation(
      conversationId,
      user.id,
    );
    const otherUserId = this.otherParticipantId(conversation, user.id);
    const otherName = this.otherParticipantName(conversation, user.id);
    return {
      ...this.serializeConversation(conversation, user.id),
      participant: { id: otherUserId, displayName: otherName },
    };
  }

  async assertCanSendMessage(
    user: ChatAuthenticatedUser,
    conversationId: string,
  ): Promise<ChatConversationEntity> {
    const conversation = await this.requireConversation(
      conversationId,
      user.id,
    );
    if (conversation.status !== 'OPEN') {
      throw new ConflictException({
        code: 'CHAT_CONVERSATION_CLOSED',
        message: 'This conversation is closed and cannot receive new messages.',
      });
    }
    const block = await this.blocks.findOne({ where: { conversationId } });
    if (block) {
      throw new ForbiddenException({
        code: 'CHAT_CONVERSATION_BLOCKED',
        message:
          'Messages cannot be sent because this conversation is blocked.',
      });
    }
    return conversation;
  }

  async getParticipantPresence(
    user: ChatAuthenticatedUser,
    conversationId: string,
  ) {
    const conversation = await this.requireConversation(
      conversationId,
      user.id,
    );
    const participantId = this.otherParticipantId(conversation, user.id);
    const presence = await this.realtime.getPresence(participantId);
    const lastActiveAt = presence?.lastActiveAt ?? null;
    const lastActiveMinutes = lastActiveAt
      ? Math.max(
          0,
          Math.floor((Date.now() - Date.parse(lastActiveAt)) / 60_000),
        )
      : null;
    return {
      participantId,
      online: presence?.online ?? false,
      lastActiveAt,
      lastActiveMinutes,
      status: presence?.online
        ? 'ONLINE'
        : lastActiveAt
          ? 'OFFLINE'
          : 'UNKNOWN',
    };
  }

  async listMessages(
    user: ChatAuthenticatedUser,
    conversationId: string,
    query: ListMessagesDto,
  ) {
    await this.requireConversation(conversationId, user.id);
    const limit = Math.min(100, Math.max(1, query.limit || 50));
    const builder = this.messages
      .createQueryBuilder('message')
      .where('message.conversationId = :conversationId', { conversationId });
    if (query.before) {
      const cursor = await this.messages.findOne({
        where: { id: query.before, conversationId },
        select: { id: true, createdAt: true },
      });
      if (!cursor) {
        throw new BadRequestException({
          code: 'CHAT_MESSAGE_CURSOR_INVALID',
          message: 'The message cursor does not belong to this conversation.',
        });
      }
      builder.andWhere(
        '(message.createdAt < :cursorCreatedAt OR (message.createdAt = :cursorCreatedAt AND message.id < :cursorId))',
        { cursorCreatedAt: cursor.createdAt, cursorId: cursor.id },
      );
    }
    const descending = await builder
      .orderBy('message.createdAt', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .take(limit + 1)
      .getMany();
    const hasMore = descending.length > limit;
    const pageItems = descending.slice(0, limit);
    const items = [...pageItems]
      .reverse()
      .map((message) => this.serializeMessage(message));
    const oldestMessage = pageItems[pageItems.length - 1];
    return {
      items,
      pagination: {
        limit,
        hasMore,
        nextBefore: oldestMessage?.id ?? null,
      },
    };
  }

  async sendMessage(
    user: ChatAuthenticatedUser,
    conversationId: string,
    dto: SendMessageDto,
  ) {
    const content = dto.content.trim();
    if (!content) {
      throw new BadRequestException({
        code: 'CHAT_MESSAGE_EMPTY',
        message: 'Message content cannot be empty or whitespace only.',
      });
    }
    let wasCreated = false;
    let conversation: ChatConversationEntity;
    let message: ChatMessageEntity;
    try {
      const result = await this.db.transaction(async (manager) => {
        const conversationRepository = manager.getRepository(
          ChatConversationEntity,
        );
        const messageRepository = manager.getRepository(ChatMessageEntity);
        const blockRepository = manager.getRepository(ChatBlockEntity);
        const current = await conversationRepository.findOne({
          where: { id: conversationId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!current) throw this.conversationNotFound();
        this.assertParticipant(current, user.id);
        if (dto.clientMessageId) {
          const duplicate = await messageRepository.findOne({
            where: {
              conversationId,
              senderId: user.id,
              clientMessageId: dto.clientMessageId,
            },
          });
          if (duplicate)
            return {
              conversation: current,
              message: duplicate,
              created: false,
            };
        }
        if (current.status !== 'OPEN') {
          throw new ConflictException({
            code: 'CHAT_CONVERSATION_CLOSED',
            message:
              'This conversation is closed and cannot receive new messages.',
          });
        }
        const block = await blockRepository.findOne({
          where: { conversationId },
        });
        if (block) {
          throw new ForbiddenException({
            code: 'CHAT_CONVERSATION_BLOCKED',
            message:
              'Messages cannot be sent because this conversation is blocked.',
          });
        }
        const now = new Date();
        const created = messageRepository.create({
          conversationId,
          senderId: user.id,
          senderName: this.participantName(current, user.id),
          clientMessageId: dto.clientMessageId || null,
          content,
          messageType: dto.messageType ?? 'TEXT',
          attachments: [],
          productId: null,
          productSnapshot: null,
          editedAt: null,
          deletedAt: null,
          readAt: null,
        });
        const savedMessage = await messageRepository.save(created);
        // TypeORM normally hydrates @CreateDateColumn after INSERT, but keep
        // the entity safe for adapters/mocks that return a missing timestamp.
        const savedCreatedAt =
          savedMessage.createdAt instanceof Date &&
          Number.isFinite(savedMessage.createdAt.getTime())
            ? savedMessage.createdAt
            : now;
        savedMessage.createdAt = savedCreatedAt;
        current.lastMessageId = savedMessage.id;
        current.lastMessageAt = savedCreatedAt;
        current.lastMessagePreview = content.slice(0, 300);
        current.buyerArchivedAt = null;
        current.sellerArchivedAt = null;
        await conversationRepository.save(current);
        return { conversation: current, message: savedMessage, created: true };
      });
      conversation = result.conversation;
      message = result.message;
      wasCreated = result.created;
    } catch (error) {
      if (dto.clientMessageId && this.isUniqueViolation(error)) {
        const duplicate = await this.messages.findOne({
          where: {
            conversationId,
            senderId: user.id,
            clientMessageId: dto.clientMessageId,
          },
        });
        const current = await this.conversations.findOne({
          where: { id: conversationId },
        });
        if (duplicate && current) {
          return {
            message: this.serializeMessage(duplicate),
            conversation: this.serializeConversation(current, user.id),
            created: false,
          };
        }
      }
      throw error;
    }
    if (wasCreated) {
      void this.realtime.publish(
        'chat.message.created',
        {
          conversationId,
          messageId: message.id,
          senderId: user.id,
          senderName: message.senderName,
          preview: message.content.slice(0, 160),
          createdAt: message.createdAt.toISOString(),
        },
        [conversation.buyerId, conversation.sellerId],
      );
    }
    return {
      message: this.serializeMessage(message),
      conversation: this.serializeConversation(conversation, user.id),
      created: wasCreated,
    };
  }

  async sendAttachmentMessage(
    user: ChatAuthenticatedUser,
    conversationId: string,
    caption: string | undefined,
    clientMessageId: string | undefined,
    attachments: ChatAttachmentRecord[],
  ) {
    if (!attachments.length) {
      throw new BadRequestException({
        code: 'CHAT_ATTACHMENT_REQUIRED',
        message: 'At least one valid file is required.',
      });
    }
    const normalizedCaption = (caption ?? '').trim();
    const content = normalizedCaption || `Đã gửi ${attachments.length} tệp`;
    let wasCreated = false;
    let conversation: ChatConversationEntity;
    let message: ChatMessageEntity;
    let result: {
      conversation: ChatConversationEntity;
      message: ChatMessageEntity;
      created: boolean;
    };
    try {
      result = await this.db.transaction(async (manager) => {
        const conversationRepository = manager.getRepository(
          ChatConversationEntity,
        );
        const messageRepository = manager.getRepository(ChatMessageEntity);
        const blockRepository = manager.getRepository(ChatBlockEntity);
        const current = await conversationRepository.findOne({
          where: { id: conversationId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!current) throw this.conversationNotFound();
        this.assertParticipant(current, user.id);
        if (clientMessageId) {
          const duplicate = await messageRepository.findOne({
            where: { conversationId, senderId: user.id, clientMessageId },
          });
          if (duplicate)
            return {
              conversation: current,
              message: duplicate,
              created: false,
            };
        }
        if (current.status !== 'OPEN') {
          throw new ConflictException({
            code: 'CHAT_CONVERSATION_CLOSED',
            message:
              'This conversation is closed and cannot receive new messages.',
          });
        }
        const block = await blockRepository.findOne({
          where: { conversationId },
        });
        if (block) {
          throw new ForbiddenException({
            code: 'CHAT_CONVERSATION_BLOCKED',
            message:
              'Messages cannot be sent because this conversation is blocked.',
          });
        }
        const now = new Date();
        const created = messageRepository.create({
          conversationId,
          senderId: user.id,
          senderName: this.participantName(current, user.id),
          clientMessageId: clientMessageId || null,
          messageType: 'ATTACHMENT',
          content,
          attachments,
          productId: null,
          productSnapshot: null,
          editedAt: null,
          deletedAt: null,
          readAt: null,
        });
        const savedMessage = await messageRepository.save(created);
        const savedCreatedAt =
          savedMessage.createdAt instanceof Date &&
          Number.isFinite(savedMessage.createdAt.getTime())
            ? savedMessage.createdAt
            : now;
        savedMessage.createdAt = savedCreatedAt;
        current.lastMessageId = savedMessage.id;
        current.lastMessageAt = savedCreatedAt;
        current.lastMessagePreview = content.slice(0, 300);
        current.buyerArchivedAt = null;
        current.sellerArchivedAt = null;
        await conversationRepository.save(current);
        return { conversation: current, message: savedMessage, created: true };
      });
    } catch (error) {
      if (clientMessageId && this.isUniqueViolation(error)) {
        const duplicate = await this.messages.findOne({
          where: { conversationId, senderId: user.id, clientMessageId },
        });
        const current = await this.conversations.findOne({
          where: { id: conversationId },
        });
        if (duplicate && current) {
          result = {
            conversation: current,
            message: duplicate,
            created: false,
          };
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    }
    conversation = result.conversation;
    message = result.message;
    wasCreated = result.created;
    if (wasCreated) {
      void this.realtime.publish(
        'chat.message.created',
        {
          conversationId,
          messageId: message.id,
          senderId: user.id,
          senderName: message.senderName,
          messageType: 'ATTACHMENT',
          attachmentCount: attachments.length,
          preview: content.slice(0, 160),
          createdAt: message.createdAt.toISOString(),
        },
        [conversation.buyerId, conversation.sellerId],
      );
    }
    return {
      message: this.serializeMessage(message),
      conversation: this.serializeConversation(conversation, user.id),
      created: wasCreated,
    };
  }

  async getAttachment(
    user: ChatAuthenticatedUser,
    conversationId: string,
    messageId: string,
    attachmentId: string,
  ): Promise<ChatAttachmentRecord> {
    await this.requireConversation(conversationId, user.id);
    const message = await this.messages.findOne({
      where: { id: messageId, conversationId },
    });
    if (!message || message.deletedAt) throw this.messageNotFound();
    const attachment = (message.attachments ?? []).find(
      (item) => item.id === attachmentId,
    );
    if (!attachment) {
      throw new NotFoundException({
        code: 'CHAT_ATTACHMENT_NOT_FOUND',
        message: 'The requested attachment was not found in this message.',
      });
    }
    return attachment;
  }

  async shareProductMessage(
    user: ChatAuthenticatedUser,
    conversationId: string,
    productId: string,
    contentInput?: string,
    clientMessageId?: string,
  ) {
    const conversation = await this.assertCanSendMessage(user, conversationId);
    if (clientMessageId) {
      const duplicate = await this.messages.findOne({
        where: { conversationId, senderId: user.id, clientMessageId },
      });
      if (duplicate) {
        return {
          message: this.serializeMessage(duplicate),
          conversation: this.serializeConversation(conversation, user.id),
          created: false,
        };
      }
    }
    const product = await this.catalog.getActiveProduct(productId);
    if (product.seller_id !== conversation.sellerId) {
      throw new ForbiddenException({
        code: 'CHAT_PRODUCT_SELLER_MISMATCH',
        message:
          'The selected product does not belong to the seller in this conversation.',
      });
    }
    const activeSkus = (product.skus ?? []).filter(
      (sku) => sku.is_active !== false,
    );
    const activePrices = activeSkus
      .filter((sku) => sku.price !== undefined)
      .map((sku) => Number(sku.price))
      .filter((price) => Number.isFinite(price) && price >= 0);
    const primaryImage =
      (product.images ?? []).find((image) => image.is_primary && image.url) ??
      (product.images ?? []).find((image) => Boolean(image.url));
    const snapshot: ChatProductSnapshot = {
      id: product.id,
      name: product.name.slice(0, 400),
      brand: product.brand?.slice(0, 200) ?? null,
      description: product.description?.slice(0, 1000) ?? null,
      status: 'ACTIVE',
      sellerId: conversation.sellerId,
      price: activePrices.length ? Math.min(...activePrices) : null,
      currency: 'VND',
      imageUrl: primaryImage?.url ?? null,
      skuCodes: activeSkus
        .map((sku) => sku.sku_code?.trim())
        .filter((sku): sku is string => Boolean(sku))
        .slice(0, 20),
    };
    const content = (
      contentInput ?? `Mời bạn tham khảo sản phẩm: ${snapshot.name}`
    ).trim();
    if (!content) {
      throw new BadRequestException({
        code: 'CHAT_MESSAGE_EMPTY',
        message: 'Product message content cannot be empty.',
      });
    }

    let saved: {
      conversation: ChatConversationEntity;
      message: ChatMessageEntity;
      created: boolean;
    };
    try {
      saved = await this.db.transaction(async (manager) => {
        const conversationRepository = manager.getRepository(
          ChatConversationEntity,
        );
        const messageRepository = manager.getRepository(ChatMessageEntity);
        const blockRepository = manager.getRepository(ChatBlockEntity);
        const current = await conversationRepository.findOne({
          where: { id: conversationId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!current) throw this.conversationNotFound();
        this.assertParticipant(current, user.id);
        if (clientMessageId) {
          const duplicate = await messageRepository.findOne({
            where: { conversationId, senderId: user.id, clientMessageId },
          });
          if (duplicate)
            return {
              conversation: current,
              message: duplicate,
              created: false,
            };
        }
        if (current.status !== 'OPEN') {
          throw new ConflictException({
            code: 'CHAT_CONVERSATION_CLOSED',
            message:
              'This conversation is closed and cannot receive new messages.',
          });
        }
        const block = await blockRepository.findOne({
          where: { conversationId },
        });
        if (block) {
          throw new ForbiddenException({
            code: 'CHAT_CONVERSATION_BLOCKED',
            message:
              'Messages cannot be sent because this conversation is blocked.',
          });
        }
        const now = new Date();
        const created = messageRepository.create({
          conversationId,
          senderId: user.id,
          senderName: this.participantName(current, user.id),
          clientMessageId: clientMessageId || null,
          messageType: 'PRODUCT',
          content,
          attachments: [],
          productId: product.id,
          productSnapshot: snapshot,
          editedAt: null,
          deletedAt: null,
          readAt: null,
        });
        const message = await messageRepository.save(created);
        message.createdAt =
          message.createdAt instanceof Date &&
          Number.isFinite(message.createdAt.getTime())
            ? message.createdAt
            : now;
        current.lastMessageId = message.id;
        current.lastMessageAt = message.createdAt;
        current.lastMessagePreview = content.slice(0, 300);
        current.buyerArchivedAt = null;
        current.sellerArchivedAt = null;
        await conversationRepository.save(current);
        return { conversation: current, message, created: true };
      });
    } catch (error) {
      if (clientMessageId && this.isUniqueViolation(error)) {
        const duplicate = await this.messages.findOne({
          where: { conversationId, senderId: user.id, clientMessageId },
        });
        const current = await this.conversations.findOne({
          where: { id: conversationId },
        });
        if (duplicate && current) {
          saved = { conversation: current, message: duplicate, created: false };
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    }
    if (saved.created) {
      void this.realtime.publish(
        'chat.message.created',
        {
          conversationId,
          messageId: saved.message.id,
          senderId: user.id,
          senderName: saved.message.senderName,
          messageType: 'PRODUCT',
          productId: product.id,
          preview: content.slice(0, 160),
          createdAt: saved.message.createdAt.toISOString(),
        },
        [saved.conversation.buyerId, saved.conversation.sellerId],
      );
    }
    return {
      message: this.serializeMessage(saved.message),
      conversation: this.serializeConversation(saved.conversation, user.id),
      created: saved.created,
    };
  }

  async markRead(user: ChatAuthenticatedUser, conversationId: string) {
    const conversation = await this.requireConversation(
      conversationId,
      user.id,
    );
    const now = new Date();
    await this.db.transaction(async (manager) => {
      await manager
        .getRepository(ChatMessageEntity)
        .createQueryBuilder()
        .update(ChatMessageEntity)
        .set({ readAt: now })
        .where('conversation_id = :conversationId', { conversationId })
        .andWhere('sender_id <> :userId', { userId: user.id })
        .andWhere('read_at IS NULL')
        .andWhere('deleted_at IS NULL')
        .execute();
      await manager
        .getRepository(ChatConversationEntity)
        .update(
          { id: conversationId },
          conversation.buyerId === user.id
            ? { buyerLastReadAt: now }
            : { sellerLastReadAt: now },
        );
    });
    void this.realtime.publish(
      'chat.message.read',
      { conversationId, readerId: user.id, readAt: now.toISOString() },
      [this.otherParticipantId(conversation, user.id)],
    );
    return { conversationId, readAt: now, success: true };
  }

  async archive(
    user: ChatAuthenticatedUser,
    conversationId: string,
    archived: boolean,
  ) {
    const conversation = await this.requireConversation(
      conversationId,
      user.id,
    );
    const at = archived ? new Date() : null;
    await this.conversations.update(
      { id: conversationId },
      conversation.buyerId === user.id
        ? { buyerArchivedAt: at }
        : { sellerArchivedAt: at },
    );
    return { conversationId, archived, archivedAt: at };
  }

  async close(
    user: ChatAuthenticatedUser,
    conversationId: string,
    status: 'OPEN' | 'CLOSED',
  ) {
    await this.requireConversation(conversationId, user.id);
    await this.conversations.update({ id: conversationId }, { status });
    const updated = await this.requireConversation(conversationId, user.id);
    void this.realtime.publish(
      'chat.conversation.updated',
      { conversationId, status },
      [updated.buyerId, updated.sellerId],
    );
    return this.serializeConversation(updated, user.id);
  }

  async block(
    user: ChatAuthenticatedUser,
    conversationId: string,
    blocked: boolean,
  ) {
    const conversation = await this.db.transaction(async (manager) => {
      const conversationRepository = manager.getRepository(
        ChatConversationEntity,
      );
      const blockRepository = manager.getRepository(ChatBlockEntity);
      const current = await conversationRepository.findOne({
        where: { id: conversationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!current) throw this.conversationNotFound();
      this.assertParticipant(current, user.id);

      if (blocked) {
        await blockRepository
          .createQueryBuilder()
          .insert()
          .into(ChatBlockEntity)
          .values({ conversationId, userId: user.id })
          .orIgnore()
          .execute();
      } else {
        await blockRepository.delete({ conversationId, userId: user.id });
      }
      return current;
    });

    void this.realtime.publish(
      blocked ? 'chat.conversation.blocked' : 'chat.conversation.unblocked',
      { conversationId, changedBy: user.id },
      [this.otherParticipantId(conversation, user.id)],
    );
    return { conversationId, blocked };
  }

  async editMessage(
    user: ChatAuthenticatedUser,
    conversationId: string,
    messageId: string,
    dto: EditMessageDto,
  ) {
    const content = dto.content.trim();
    if (!content) {
      throw new BadRequestException({
        code: 'CHAT_MESSAGE_EMPTY',
        message: 'Message content cannot be empty or whitespace only.',
      });
    }
    const result = await this.db.transaction(async (manager) => {
      const conversationRepository = manager.getRepository(
        ChatConversationEntity,
      );
      const messageRepository = manager.getRepository(ChatMessageEntity);
      const conversation = await conversationRepository.findOne({
        where: { id: conversationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!conversation) throw this.conversationNotFound();
      this.assertParticipant(conversation, user.id);
      const message = await messageRepository.findOne({
        where: { id: messageId, conversationId },
      });
      if (!message) throw this.messageNotFound();
      this.assertMessageOwner(message, user.id);
      this.assertEditable(message);

      message.content = content;
      message.editedAt = new Date();
      const saved = await messageRepository.save(message);
      // Sending also locks the conversation row. This prevents an edit of an
      // older message from racing with a newer send and corrupting the preview.
      if (conversation.lastMessageId === saved.id) {
        conversation.lastMessagePreview = content.slice(0, 300);
        await conversationRepository.save(conversation);
      }
      return { conversation, message: saved };
    });

    void this.realtime.publish(
      'chat.message.updated',
      {
        conversationId,
        messageId,
        editedAt: result.message.editedAt!.toISOString(),
      },
      [result.conversation.buyerId, result.conversation.sellerId],
    );
    return this.serializeMessage(result.message);
  }

  async deleteMessage(
    user: ChatAuthenticatedUser,
    conversationId: string,
    messageId: string,
  ) {
    const result = await this.db.transaction(async (manager) => {
      const conversationRepository = manager.getRepository(
        ChatConversationEntity,
      );
      const messageRepository = manager.getRepository(ChatMessageEntity);
      const conversation = await conversationRepository.findOne({
        where: { id: conversationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!conversation) throw this.conversationNotFound();
      this.assertParticipant(conversation, user.id);
      const message = await messageRepository.findOne({
        where: { id: messageId, conversationId },
      });
      if (!message) throw this.messageNotFound();
      this.assertMessageOwner(message, user.id);
      if (message.deletedAt)
        return {
          conversation,
          message,
          deleted: false,
          attachments: [] as ChatAttachmentRecord[],
        };

      const attachments = message.attachments ?? [];
      message.content = MESSAGE_DELETED_CONTENT;
      message.deletedAt = new Date();
      const saved = await messageRepository.save(message);
      if (conversation.lastMessageId === saved.id) {
        conversation.lastMessagePreview = MESSAGE_DELETED_CONTENT;
        await conversationRepository.save(conversation);
      }
      return { conversation, message: saved, deleted: true, attachments };
    });

    if (result.deleted) {
      await this.attachmentStorage.remove(result.attachments);
      void this.realtime.publish(
        'chat.message.deleted',
        {
          conversationId,
          messageId,
          deletedAt: result.message.deletedAt!.toISOString(),
        },
        [result.conversation.buyerId, result.conversation.sellerId],
      );
    }
    return this.serializeMessage(result.message);
  }

  async unreadCount(user: ChatAuthenticatedUser) {
    const raw = await this.messages
      .createQueryBuilder('message')
      .innerJoin(
        ChatConversationEntity,
        'conversation',
        'conversation.id = message.conversation_id',
      )
      .select('COUNT(*)', 'count')
      .where('message.sender_id <> :userId', { userId: user.id })
      .andWhere('message.read_at IS NULL')
      .andWhere('message.deleted_at IS NULL')
      .andWhere(
        '(conversation.buyer_id = :userId OR conversation.seller_id = :userId)',
      )
      .getRawOne<{ count: string }>();
    return { unreadCount: Number(raw?.count ?? 0) };
  }

  private resolveCallerIsBuyer(
    callerRoles: string[],
    peerRoles: string[],
    requestedRole?: PartyRole,
  ): boolean {
    const callerModes = callerRoles.filter(
      (role): role is PartyRole => role === 'BUYER' || role === 'SELLER',
    );
    const peerModes = peerRoles.filter(
      (role): role is PartyRole => role === 'BUYER' || role === 'SELLER',
    );
    if (!callerModes.length) {
      throw new ForbiddenException({
        code: 'CHAT_ROLE_REQUIRED',
        message: 'Only Buyer and Seller accounts can use buyer-seller chat.',
      });
    }
    let callerRole = requestedRole;
    if (callerRole && !callerModes.includes(callerRole)) {
      throw new ForbiddenException({
        code: 'CHAT_ACTIVE_ROLE_INVALID',
        message: 'The selected chat role is not assigned to your account.',
      });
    }
    if (!callerRole) {
      if (callerModes.length === 1) callerRole = callerModes[0];
      else if (peerModes.length === 1)
        callerRole = peerModes[0] === 'SELLER' ? 'BUYER' : 'SELLER';
    }
    if (!callerRole) {
      throw new BadRequestException({
        code: 'CHAT_ACTIVE_ROLE_REQUIRED',
        message:
          'Set asRole to BUYER or SELLER when both participants have both roles.',
      });
    }
    const counterpartRole: PartyRole =
      callerRole === 'BUYER' ? 'SELLER' : 'BUYER';
    if (!peerModes.includes(counterpartRole)) {
      throw new ForbiddenException({
        code: 'CHAT_PARTICIPANT_ROLE_MISMATCH',
        message: 'A conversation must pair one Buyer and one Seller account.',
      });
    }
    return callerRole === 'BUYER';
  }

  private async unarchiveForUser(
    conversation: ChatConversationEntity,
    userId: string,
  ): Promise<ChatConversationEntity> {
    const isBuyer = conversation.buyerId === userId;
    const archivedAt = isBuyer
      ? conversation.buyerArchivedAt
      : conversation.sellerArchivedAt;
    if (archivedAt === null) return conversation;

    await this.conversations.update(
      { id: conversation.id },
      isBuyer ? { buyerArchivedAt: null } : { sellerArchivedAt: null },
    );
    return (
      (await this.conversations.findOne({
        where: { id: conversation.id },
      })) ?? conversation
    );
  }

  private async requireConversation(conversationId: string, userId: string) {
    const conversation = await this.conversations.findOne({
      where: { id: conversationId },
    });
    if (!conversation) throw this.conversationNotFound();
    this.assertParticipant(conversation, userId);
    return conversation;
  }

  private assertParticipant(
    conversation: ChatConversationEntity,
    userId: string,
  ): void {
    if (conversation.buyerId !== userId && conversation.sellerId !== userId) {
      throw new ForbiddenException({
        code: 'CHAT_CONVERSATION_FORBIDDEN',
        message: 'You are not a participant in this conversation.',
      });
    }
  }

  private assertMessageOwner(message: ChatMessageEntity, userId: string): void {
    if (message.senderId !== userId) {
      throw new ForbiddenException({
        code: 'CHAT_MESSAGE_OWNER_REQUIRED',
        message: 'Only the message sender can edit or delete this message.',
      });
    }
  }

  private assertEditable(message: ChatMessageEntity): void {
    if (message.deletedAt) {
      throw new ConflictException({
        code: 'CHAT_MESSAGE_ALREADY_DELETED',
        message: 'A deleted message cannot be edited.',
      });
    }
    if (Date.now() - message.createdAt.getTime() > MESSAGE_EDIT_WINDOW_MS) {
      throw new ConflictException({
        code: 'CHAT_MESSAGE_EDIT_WINDOW_EXPIRED',
        message: 'Messages can only be edited within 15 minutes of sending.',
      });
    }
  }

  private participantName(
    conversation: ChatConversationEntity,
    userId: string,
  ): string {
    return conversation.buyerId === userId
      ? conversation.buyerName
      : conversation.sellerName;
  }

  private otherParticipantName(
    conversation: ChatConversationEntity,
    userId: string,
  ): string {
    return conversation.buyerId === userId
      ? conversation.sellerName
      : conversation.buyerName;
  }

  private otherParticipantId(
    conversation: ChatConversationEntity,
    userId: string,
  ): string {
    return conversation.buyerId === userId
      ? conversation.sellerId
      : conversation.buyerId;
  }

  private serializeConversation(
    conversation: ChatConversationEntity,
    currentUserId: string,
  ) {
    return {
      id: conversation.id,
      buyerId: conversation.buyerId,
      sellerId: conversation.sellerId,
      participantId: this.otherParticipantId(conversation, currentUserId),
      participantName: this.otherParticipantName(conversation, currentUserId),
      context: {
        type: conversation.contextType,
        id: conversation.contextId,
        title: conversation.contextTitle,
      },
      status: conversation.status,
      lastMessage: conversation.lastMessageId
        ? {
            id: conversation.lastMessageId,
            preview: conversation.lastMessagePreview,
            sentAt: conversation.lastMessageAt,
          }
        : null,
      archived:
        currentUserId === conversation.buyerId
          ? Boolean(conversation.buyerArchivedAt)
          : Boolean(conversation.sellerArchivedAt),
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
    };
  }

  private serializeMessage(message: ChatMessageEntity) {
    const isDeleted = Boolean(message.deletedAt);
    return {
      id: message.id,
      conversationId: message.conversationId,
      senderId: message.senderId,
      senderName: message.senderName,
      clientMessageId: message.clientMessageId,
      content: message.content,
      messageType: message.messageType ?? 'TEXT',
      attachments: (isDeleted ? [] : (message.attachments ?? [])).map(
        (attachment) => ({
          id: attachment.id,
          originalName: attachment.originalName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          checksum: attachment.checksum,
          isImage: attachment.isImage,
          createdAt: attachment.createdAt,
          downloadPath: `/api/v1/chat/conversations/${message.conversationId}/messages/${message.id}/attachments/${attachment.id}`,
        }),
      ),
      productId: isDeleted ? null : (message.productId ?? null),
      product: isDeleted ? null : (message.productSnapshot ?? null),
      editedAt: message.editedAt,
      deletedAt: message.deletedAt,
      readAt: message.readAt,
      createdAt: message.createdAt,
      updatedAt: message.updatedAt,
    };
  }

  private safeName(value: string): string {
    const normalized = value.trim().replace(/\s+/g, ' ').slice(0, 200);
    return normalized || 'Nexus User';
  }

  private isUniqueViolation(error: unknown): boolean {
    if (error instanceof QueryFailedError) {
      return (error.driverError as { code?: string }).code === '23505';
    }
    return Boolean(
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === '23505',
    );
  }

  private conversationNotFound(): NotFoundException {
    return new NotFoundException({
      code: 'CHAT_CONVERSATION_NOT_FOUND',
      message: 'Conversation was not found.',
    });
  }

  private messageNotFound(): NotFoundException {
    return new NotFoundException({
      code: 'CHAT_MESSAGE_NOT_FOUND',
      message: 'Message was not found in this conversation.',
    });
  }
}

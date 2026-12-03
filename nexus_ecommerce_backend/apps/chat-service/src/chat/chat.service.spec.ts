import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import type { ChatAuthenticatedUser } from '../auth/jwt-auth.guard.js';
import { ChatBlockEntity } from '../database/entities/chat-block.entity.js';
import { ChatConversationEntity } from '../database/entities/chat-conversation.entity.js';
import { ChatMessageEntity } from '../database/entities/chat-message.entity.js';
import { CatalogProductClient } from '../identity/catalog-product.client.js';
import { IdentityProfileClient } from '../identity/identity-profile.client.js';
import { ChatRealtimePublisher } from '../common/chat-realtime.publisher.js';
import { ChatService } from './chat.service.js';

/**
 * Comprehensive unit coverage for every public ChatService operation.
 *
 * These tests intentionally mock TypeORM repositories at the service boundary:
 * they cover service decisions, authorization, transaction callbacks, SQL
 * builder constraints, idempotency and realtime side effects. PostgreSQL
 * migration/constraint behavior still needs a real database smoke test.
 */

const BUYER_ID = '11111111-1111-4111-a111-111111111111';
const SELLER_ID = '22222222-2222-4222-b222-222222222222';
const OUTSIDER_ID = '99999999-9999-4999-a999-999999999999';
const PRODUCT_ID = '33333333-3333-4333-a333-333333333333';
const CONVERSATION_ID = '44444444-4444-4444-a444-444444444444';
const MESSAGE_ID = '55555555-5555-4555-a555-555555555555';
const SECOND_MESSAGE_ID = '66666666-6666-4666-a666-666666666666';
const FIXED_NOW = new Date('2026-11-19T05:00:00.000Z');
const OLD_DATE = new Date('2026-11-18T05:00:00.000Z');

const buyer: ChatAuthenticatedUser = {
  id: BUYER_ID,
  email: 'buyer@example.test',
  fullName: 'JWT Buyer Name',
  roles: ['BUYER'],
  permissions: [],
  sessionId: 'buyer-session',
};
const seller: ChatAuthenticatedUser = {
  id: SELLER_ID,
  email: 'seller@example.test',
  fullName: 'JWT Seller Name',
  roles: ['SELLER'],
  permissions: [],
  sessionId: 'seller-session',
};
const outsider: ChatAuthenticatedUser = {
  ...buyer,
  id: OUTSIDER_ID,
  sessionId: 'outsider-session',
};

function makeConversation(
  overrides: Partial<ChatConversationEntity> = {},
): ChatConversationEntity {
  return {
    id: CONVERSATION_ID,
    buyerId: BUYER_ID,
    sellerId: SELLER_ID,
    buyerName: 'Buyer Display',
    sellerName: 'Seller Display',
    contextType: 'GENERAL',
    contextId: null,
    contextKey: 'GENERAL',
    contextTitle: null,
    status: 'OPEN',
    lastMessageId: null,
    lastMessageAt: null,
    lastMessagePreview: null,
    buyerLastReadAt: null,
    sellerLastReadAt: null,
    buyerArchivedAt: null,
    sellerArchivedAt: null,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides,
  } as ChatConversationEntity;
}

function makeMessage(
  overrides: Partial<ChatMessageEntity> = {},
): ChatMessageEntity {
  return {
    id: MESSAGE_ID,
    conversationId: CONVERSATION_ID,
    senderId: BUYER_ID,
    senderName: 'Buyer Display',
    clientMessageId: null,
    content: 'hello',
    editedAt: null,
    deletedAt: null,
    readAt: null,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...overrides,
  } as ChatMessageEntity;
}

function makeQueryBuilder(
  options: {
    rows?: unknown[];
    total?: number;
    raw?: unknown;
    affected?: number;
  } = {},
) {
  const builder = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    orWhere: vi.fn().mockReturnThis(),
    innerJoin: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    take: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    orIgnore: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({ affected: options.affected ?? 1 }),
    getMany: vi.fn().mockResolvedValue(options.rows ?? []),
    getManyAndCount: vi
      .fn()
      .mockResolvedValue([options.rows ?? [], options.total ?? 0]),
    getRawOne: vi.fn().mockResolvedValue(options.raw ?? undefined),
  };
  return builder;
}

function makeHarness() {
  const currentConversation = makeConversation();
  const currentMessage = makeMessage();

  const identity = {
    getChatProfile: vi.fn(async (id: string) => {
      if (id === BUYER_ID) {
        return {
          id: BUYER_ID,
          fullName: 'Current Buyer Name',
          status: 'ACTIVE',
          roles: ['BUYER'],
        };
      }
      return {
        id: SELLER_ID,
        fullName: 'Current Seller Name',
        status: 'ACTIVE',
        roles: ['SELLER'],
      };
    }),
  };
  const catalog = {
    getActiveProduct: vi.fn(async () => ({
      id: PRODUCT_ID,
      name: 'Nexus Product',
      status: 'ACTIVE',
      seller_id: SELLER_ID,
    })),
  };

  const conversationListBuilder = makeQueryBuilder();
  const messageListBuilder = makeQueryBuilder();
  const unreadCountBuilder = makeQueryBuilder({ raw: { count: '0' } });
  const messageUpdateBuilder = makeQueryBuilder();
  const blockInsertBuilder = makeQueryBuilder();

  const conversations = {
    findOne: vi.fn(async () => null as ChatConversationEntity | null),
    create: vi.fn(
      (value: Partial<ChatConversationEntity>) =>
        value as ChatConversationEntity,
    ),
    save: vi.fn(
      async (value: ChatConversationEntity) =>
        ({
          ...value,
          id: value.id || CONVERSATION_ID,
          createdAt: value.createdAt || FIXED_NOW,
          updatedAt: value.updatedAt || FIXED_NOW,
        }) as ChatConversationEntity,
    ),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: vi.fn(() => conversationListBuilder),
  };
  const messages = {
    findOne: vi.fn(async () => null as ChatMessageEntity | null),
    create: vi.fn(
      (value: Partial<ChatMessageEntity>) => value as ChatMessageEntity,
    ),
    save: vi.fn(
      async (value: ChatMessageEntity) =>
        ({
          ...value,
          id: value.id || MESSAGE_ID,
          createdAt: value.createdAt || FIXED_NOW,
          updatedAt: FIXED_NOW,
        }) as ChatMessageEntity,
    ),
    createQueryBuilder: vi.fn(() => messageListBuilder),
  };
  const blocks = {
    findOne: vi.fn(async () => null as ChatBlockEntity | null),
    insert: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: vi.fn(() => blockInsertBuilder),
  };

  // Transaction repositories are separate mocks so tests can assert that
  // writes use the manager passed to DataSource.transaction, not root repos.
  const txConversations = {
    findOne: vi.fn(
      async () => currentConversation as ChatConversationEntity | null,
    ),
    create: vi.fn(
      (value: Partial<ChatConversationEntity>) =>
        value as ChatConversationEntity,
    ),
    save: vi.fn(
      async (value: ChatConversationEntity) =>
        ({
          ...value,
          id: value.id || CONVERSATION_ID,
          createdAt: value.createdAt || FIXED_NOW,
          updatedAt: FIXED_NOW,
        }) as ChatConversationEntity,
    ),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  const txMessages = {
    findOne: vi.fn(async () => null as ChatMessageEntity | null),
    create: vi.fn(
      (value: Partial<ChatMessageEntity>) => value as ChatMessageEntity,
    ),
    save: vi.fn(
      async (value: ChatMessageEntity) =>
        ({
          ...value,
          id: value.id || MESSAGE_ID,
          createdAt: value.createdAt || FIXED_NOW,
          updatedAt: FIXED_NOW,
        }) as ChatMessageEntity,
    ),
    createQueryBuilder: vi.fn(() => messageUpdateBuilder),
  };
  const txBlocks = {
    findOne: vi.fn(async () => null as ChatBlockEntity | null),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: vi.fn(() => blockInsertBuilder),
  };
  const manager = {
    getRepository: vi.fn((entity: unknown) => {
      if (entity === ChatConversationEntity) return txConversations;
      if (entity === ChatMessageEntity) return txMessages;
      if (entity === ChatBlockEntity) return txBlocks;
      throw new Error(
        'Unexpected repository requested from transaction manager.',
      );
    }),
  };
  const transaction = vi.fn(
    async (work: (manager: EntityManager) => Promise<unknown>) =>
      work(manager as unknown as EntityManager),
  );
  const rawQuery = vi.fn(async () => [] as Array<Record<string, unknown>>);
  const db = { transaction, query: rawQuery } as unknown as DataSource;
  const realtime = { publish: vi.fn().mockResolvedValue(undefined) };
  const attachmentStorage = { remove: vi.fn().mockResolvedValue(undefined) };

  const service = new ChatService(
    db,
    conversations as unknown as Repository<ChatConversationEntity>,
    messages as unknown as Repository<ChatMessageEntity>,
    blocks as unknown as Repository<ChatBlockEntity>,
    identity as unknown as IdentityProfileClient,
    catalog as unknown as CatalogProductClient,
    realtime as unknown as ChatRealtimePublisher,
    attachmentStorage as never,
  );

  return {
    service,
    identity,
    catalog,
    conversations,
    messages,
    blocks,
    realtime,
    attachmentStorage,
    db,
    transaction,
    rawQuery,
    manager,
    txConversations,
    txMessages,
    txBlocks,
    conversationListBuilder,
    messageListBuilder,
    unreadCountBuilder,
    messageUpdateBuilder,
    blockInsertBuilder,
    currentConversation,
    currentMessage,
  };
}

type ChatHttpErrorType =
  | typeof BadRequestException
  | typeof ConflictException
  | typeof ForbiddenException
  | typeof NotFoundException;

async function expectHttpError(
  promise: Promise<unknown>,
  errorType: ChatHttpErrorType,
) {
  await expect(promise).rejects.toBeInstanceOf(errorType);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ChatService — createConversation and participant policy', () => {
  it('creates a GENERAL Buyer→Seller conversation from current Identity profiles and publishes to both participants', async () => {
    const h = makeHarness();

    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });

    expect(result.created).toBe(true);
    expect(result.conversation).toMatchObject({
      buyerId: BUYER_ID,
      sellerId: SELLER_ID,
      participantId: SELLER_ID,
      participantName: 'Current Seller Name',
      context: { type: 'GENERAL', id: null, title: null },
    });
    expect(h.identity.getChatProfile).toHaveBeenCalledTimes(2);
    expect(h.conversations.create).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerName: 'Current Buyer Name',
        sellerName: 'Current Seller Name',
        contextKey: 'GENERAL',
      }),
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.conversation.created',
      expect.objectContaining({ contextType: 'GENERAL', contextId: null }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('rejects self-conversation before performing Identity or Catalog calls', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.createConversation(buyer, { participantId: BUYER_ID }),
      BadRequestException,
    );
    expect(h.identity.getChatProfile).not.toHaveBeenCalled();
    expect(h.catalog.getActiveProduct).not.toHaveBeenCalled();
  });

  it('rejects an inactive caller even if the access token still has BUYER', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Name',
      status: id === BUYER_ID ? 'SUSPENDED' : 'ACTIVE',
      roles: [id === BUYER_ID ? 'BUYER' : 'SELLER'],
    }));
    await expectHttpError(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
      ForbiddenException,
    );
    expect(h.conversations.save).not.toHaveBeenCalled();
  });

  it('does not disclose an inactive peer as a valid chat participant', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Name',
      status: id === SELLER_ID ? 'SUSPENDED' : 'ACTIVE',
      roles: [id === SELLER_ID ? 'SELLER' : 'BUYER'],
    }));
    await expectHttpError(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
      NotFoundException,
    );
    expect(h.conversations.save).not.toHaveBeenCalled();
  });

  it('rejects a caller without BUYER or SELLER role', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Name',
      status: 'ACTIVE',
      roles: id === BUYER_ID ? ['ADMIN'] : ['SELLER'],
    }));
    await expectHttpError(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
      ForbiddenException,
    );
  });

  it('rejects a requested active role not assigned to the caller', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.createConversation(buyer, {
        participantId: SELLER_ID,
        asRole: 'SELLER',
      }),
      ForbiddenException,
    );
  });

  it('rejects a peer without the required counterpart role', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Name',
      status: 'ACTIVE',
      roles: id === BUYER_ID ? ['BUYER'] : ['ADMIN'],
    }));
    await expectHttpError(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
      ForbiddenException,
    );
  });

  it('infers the caller as SELLER when a dual-role caller talks to a BUYER-only peer', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: id === BUYER_ID ? 'Dual caller' : 'Buyer peer',
      status: 'ACTIVE',
      roles: id === BUYER_ID ? ['BUYER', 'SELLER'] : ['BUYER'],
    }));
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(result.conversation).toMatchObject({
      buyerId: SELLER_ID,
      sellerId: BUYER_ID,
    });
    expect(h.conversations.create).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerName: 'Buyer peer',
        sellerName: 'Dual caller',
      }),
    );
  });

  it('infers the caller as BUYER when a dual-role caller talks to a SELLER-only peer', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Name',
      status: 'ACTIVE',
      roles: id === BUYER_ID ? ['BUYER', 'SELLER'] : ['SELLER'],
    }));
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(result.conversation.buyerId).toBe(BUYER_ID);
    expect(result.conversation.sellerId).toBe(SELLER_ID);
  });

  it('requires asRole when both participants have both chat roles', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Dual role',
      status: 'ACTIVE',
      roles: ['BUYER', 'SELLER'],
    }));
    await expectHttpError(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
      BadRequestException,
    );
  });

  it('unarchives only the current Seller view when returning an existing thread', async () => {
    const h = makeHarness();
    const archived = makeConversation({ sellerArchivedAt: OLD_DATE });
    h.conversations.findOne
      .mockResolvedValueOnce(archived)
      .mockResolvedValueOnce(makeConversation());
    const result = await h.service.createConversation(seller, {
      participantId: BUYER_ID,
    });
    expect(h.conversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { sellerArchivedAt: null },
    );
    expect(result.conversation.archived).toBe(false);
  });

  it('supports explicit SELLER mode for a dual-role caller and a dual-role peer', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'Dual role',
      status: 'ACTIVE',
      roles: ['BUYER', 'SELLER'],
    }));
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
      asRole: 'SELLER',
    });
    expect(result.conversation).toMatchObject({
      buyerId: SELLER_ID,
      sellerId: BUYER_ID,
    });
  });

  it('normalizes display names and uses Nexus User when an Identity display name is blank', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: id === BUYER_ID ? '   ' : '  Seller   Display  ',
      status: 'ACTIVE',
      roles: [id === BUYER_ID ? 'BUYER' : 'SELLER'],
    }));
    await h.service.createConversation(buyer, { participantId: SELLER_ID });
    expect(h.conversations.create).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerName: 'Nexus User',
        sellerName: 'Seller Display',
      }),
    );
  });

  it('caps both Identity display names at the database column length', async () => {
    const h = makeHarness();
    h.identity.getChatProfile.mockImplementation(async (id: string) => ({
      id,
      fullName: 'N'.repeat(240),
      status: 'ACTIVE',
      roles: [id === BUYER_ID ? 'BUYER' : 'SELLER'],
    }));
    await h.service.createConversation(buyer, { participantId: SELLER_ID });
    expect(h.conversations.create).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerName: 'N'.repeat(200),
        sellerName: 'N'.repeat(200),
      }),
    );
  });

  it('uses the product as the stable context and persists a bounded title', async () => {
    const h = makeHarness();
    h.catalog.getActiveProduct.mockResolvedValue({
      id: PRODUCT_ID,
      name: 'P'.repeat(250),
      status: 'ACTIVE',
      seller_id: SELLER_ID,
    });
    await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
      productId: PRODUCT_ID,
    });
    expect(h.catalog.getActiveProduct).toHaveBeenCalledWith(PRODUCT_ID);
    expect(h.conversations.create).toHaveBeenCalledWith(
      expect.objectContaining({
        contextType: 'PRODUCT',
        contextId: PRODUCT_ID,
        contextKey: `PRODUCT:${PRODUCT_ID}`,
        contextTitle: 'P'.repeat(200),
      }),
    );
  });

  it('rejects a product whose Catalog seller_id does not match the selected seller', async () => {
    const h = makeHarness();
    h.catalog.getActiveProduct.mockResolvedValue({
      id: PRODUCT_ID,
      name: 'Other seller product',
      status: 'ACTIVE',
      seller_id: OUTSIDER_ID,
    });
    await expectHttpError(
      h.service.createConversation(buyer, {
        participantId: SELLER_ID,
        productId: PRODUCT_ID,
      }),
      ForbiddenException,
    );
    expect(h.conversations.save).not.toHaveBeenCalled();
  });

  it('returns an existing conversation without inserting another one', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(result.created).toBe(false);
    expect(result.conversation.id).toBe(CONVERSATION_ID);
    expect(h.conversations.save).not.toHaveBeenCalled();
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('does not update an already-unarchived existing conversation', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    await h.service.createConversation(buyer, { participantId: SELLER_ID });
    expect(h.conversations.update).not.toHaveBeenCalled();
  });

  it('unarchives only the current Buyer view when returning an existing thread', async () => {
    const h = makeHarness();
    const archived = makeConversation({ buyerArchivedAt: OLD_DATE });
    h.conversations.findOne
      .mockResolvedValueOnce(archived)
      .mockResolvedValueOnce(makeConversation());
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(h.conversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { buyerArchivedAt: null },
    );
    expect(result.conversation.archived).toBe(false);
  });

  it('falls back to the existing entity if the post-unarchive re-read returns no row', async () => {
    const h = makeHarness();
    const archived = makeConversation({ buyerArchivedAt: OLD_DATE });
    h.conversations.findOne
      .mockResolvedValueOnce(archived)
      .mockResolvedValueOnce(null);
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(result.conversation.archived).toBe(true);
  });

  it('recovers a concurrent unique-key insert and returns the winning conversation', async () => {
    const h = makeHarness();
    const uniqueError = {
      code: '23505',
      constraint: 'uq_chat_conversations_parties_context',
    };
    h.conversations.save.mockRejectedValue(uniqueError);
    h.conversations.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeConversation());
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(result.created).toBe(false);
    expect(result.conversation.id).toBe(CONVERSATION_ID);
  });

  it('rethrows a unique violation when the concurrent conversation cannot be found', async () => {
    const h = makeHarness();
    const uniqueError = { code: '23505' };
    h.conversations.save.mockRejectedValue(uniqueError);
    await expect(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
    ).rejects.toBe(uniqueError);
  });

  it('rethrows non-unique persistence errors without masking them', async () => {
    const h = makeHarness();
    const dbError = new Error('database unavailable');
    h.conversations.save.mockRejectedValue(dbError);
    await expect(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
    ).rejects.toBe(dbError);
  });
});

describe('ChatService — list and read operations', () => {
  it('lists only the current participant view, excludes archived by default and calculates unread counts', async () => {
    const h = makeHarness();
    const row = makeConversation({
      lastMessageId: MESSAGE_ID,
      lastMessagePreview: 'latest',
    });
    h.conversationListBuilder.getManyAndCount.mockResolvedValue([[row], 21]);
    h.rawQuery.mockResolvedValue([
      { conversation_id: CONVERSATION_ID, unread_count: '3' },
    ]);

    const result = await h.service.listConversations(buyer, {
      page: 2,
      limit: 10,
    });

    expect(h.conversationListBuilder.where).toHaveBeenCalledWith(
      expect.stringContaining('conversation.buyerId = :currentUserId'),
      { currentUserId: BUYER_ID },
    );
    expect(h.conversationListBuilder.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('buyerArchivedAt IS NULL'),
    );
    expect(h.conversationListBuilder.skip).toHaveBeenCalledWith(10);
    expect(h.conversationListBuilder.take).toHaveBeenCalledWith(10);
    expect(h.rawQuery).toHaveBeenCalledWith(
      expect.stringContaining('sender_id <> $2'),
      [[CONVERSATION_ID], BUYER_ID],
    );
    expect(result.items[0]).toMatchObject({
      unreadCount: 3,
      participantId: SELLER_ID,
    });
    expect(result.pagination).toEqual({
      page: 2,
      limit: 10,
      total: 21,
      totalPages: 3,
    });
  });

  it('includes archived conversations and applies a trimmed search term when requested', async () => {
    const h = makeHarness();
    h.conversationListBuilder.getManyAndCount.mockResolvedValue([
      [makeConversation()],
      1,
    ]);
    await h.service.listConversations(seller, {
      page: 0,
      limit: 500,
      includeArchived: true,
      search: '  product title  ',
    });
    expect(h.conversationListBuilder.andWhere).toHaveBeenCalledTimes(1);
    expect(h.conversationListBuilder.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('contextTitle ILIKE :search'),
      { search: '%product title%' },
    );
    expect(h.conversationListBuilder.skip).toHaveBeenCalledWith(0);
    expect(h.conversationListBuilder.take).toHaveBeenCalledWith(100);
  });

  it('applies default pagination and ignores a search term containing only whitespace', async () => {
    const h = makeHarness();
    h.conversationListBuilder.getManyAndCount.mockResolvedValue([[], 0]);
    await h.service.listConversations(buyer, { search: '   ' });
    expect(h.conversationListBuilder.skip).toHaveBeenCalledWith(0);
    expect(h.conversationListBuilder.take).toHaveBeenCalledWith(20);
    expect(h.conversationListBuilder.andWhere).toHaveBeenCalledTimes(1);
    expect(h.conversationListBuilder.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('buyerArchivedAt IS NULL'),
    );
  });

  it('does not issue unread aggregation SQL when the page has no conversations', async () => {
    const h = makeHarness();
    h.conversationListBuilder.getManyAndCount.mockResolvedValue([[], 0]);
    const result = await h.service.listConversations(buyer, {
      page: 1,
      limit: 20,
    });
    expect(h.rawQuery).not.toHaveBeenCalled();
    expect(result.items).toEqual([]);
    expect(result.pagination.totalPages).toBe(0);
  });

  it('returns zero unreadCount for a conversation missing from the grouped unread query', async () => {
    const h = makeHarness();
    h.conversationListBuilder.getManyAndCount.mockResolvedValue([
      [makeConversation()],
      1,
    ]);
    h.rawQuery.mockResolvedValue([]);
    const result = await h.service.listConversations(buyer, {
      page: 1,
      limit: 20,
    });
    expect(result.items[0].unreadCount).toBe(0);
  });

  it('gets a conversation and exposes the other participant to the Buyer', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const result = await h.service.getConversation(buyer, CONVERSATION_ID);
    expect(result.participant).toEqual({
      id: SELLER_ID,
      displayName: 'Seller Display',
    });
    expect(result.participantId).toBe(SELLER_ID);
  });

  it('gets a conversation and exposes the other participant to the Seller', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const result = await h.service.getConversation(seller, CONVERSATION_ID);
    expect(result.participant).toEqual({
      id: BUYER_ID,
      displayName: 'Buyer Display',
    });
  });

  it('returns NotFound for a missing conversation', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.getConversation(buyer, CONVERSATION_ID),
      NotFoundException,
    );
  });

  it('forbids an outsider from reading a conversation', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    await expectHttpError(
      h.service.getConversation(outsider, CONVERSATION_ID),
      ForbiddenException,
    );
  });

  it('lists the newest message page in chronological order and returns no next cursor when exhausted', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const older = makeMessage({
      id: SECOND_MESSAGE_ID,
      createdAt: new Date('2026-11-19T04:00:00Z'),
    });
    const newer = makeMessage({
      id: MESSAGE_ID,
      createdAt: new Date('2026-11-19T04:30:00Z'),
    });
    h.messageListBuilder.getMany.mockResolvedValue([newer, older]);

    const result = await h.service.listMessages(buyer, CONVERSATION_ID, {
      limit: 2,
    });

    expect(h.messageListBuilder.orderBy).toHaveBeenCalledWith(
      'message.createdAt',
      'DESC',
    );
    expect(h.messageListBuilder.addOrderBy).toHaveBeenCalledWith(
      'message.id',
      'DESC',
    );
    expect(h.messageListBuilder.take).toHaveBeenCalledWith(3);
    expect(result.items.map((item) => item.id)).toEqual([
      SECOND_MESSAGE_ID,
      MESSAGE_ID,
    ]);
    expect(result.pagination).toEqual({
      limit: 2,
      hasMore: false,
      nextBefore: SECOND_MESSAGE_ID,
    });
  });

  it('uses a stable timestamp+UUID cursor and returns the oldest item as nextBefore', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const cursor = makeMessage({
      id: MESSAGE_ID,
      createdAt: new Date('2026-11-19T04:00:00Z'),
    });
    const oldest = makeMessage({
      id: SECOND_MESSAGE_ID,
      createdAt: new Date('2026-11-19T03:00:00Z'),
    });
    const middle = makeMessage({
      id: '77777777-7777-4777-a777-777777777777',
      createdAt: new Date('2026-11-19T03:30:00Z'),
    });
    const extra = makeMessage({
      id: '88888888-8888-4888-a888-888888888888',
      createdAt: new Date('2026-11-19T02:30:00Z'),
    });
    h.messages.findOne.mockResolvedValue(cursor);
    h.messageListBuilder.getMany.mockResolvedValue([middle, oldest, extra]);

    const result = await h.service.listMessages(buyer, CONVERSATION_ID, {
      before: MESSAGE_ID,
      limit: 2,
    });

    expect(h.messages.findOne).toHaveBeenCalledWith({
      where: { id: MESSAGE_ID, conversationId: CONVERSATION_ID },
      select: { id: true, createdAt: true },
    });
    expect(h.messageListBuilder.andWhere).toHaveBeenCalledWith(
      expect.stringContaining(
        'message.createdAt = :cursorCreatedAt AND message.id < :cursorId',
      ),
      expect.objectContaining({
        cursorId: MESSAGE_ID,
        cursorCreatedAt: cursor.createdAt,
      }),
    );
    expect(result.items.map((item) => item.id)).toEqual([
      SECOND_MESSAGE_ID,
      middle.id,
    ]);
    expect(result.pagination).toEqual({
      limit: 2,
      hasMore: true,
      nextBefore: SECOND_MESSAGE_ID,
    });
  });

  it('returns an empty message page with a null cursor when there are no messages', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    h.messageListBuilder.getMany.mockResolvedValue([]);
    const result = await h.service.listMessages(buyer, CONVERSATION_ID, {
      limit: 20,
    });
    expect(result.items).toEqual([]);
    expect(result.pagination).toEqual({
      limit: 20,
      hasMore: false,
      nextBefore: null,
    });
  });

  it('caps the service message page size at 100', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const result = await h.service.listMessages(buyer, CONVERSATION_ID, {
      limit: 500,
    });
    expect(h.messageListBuilder.take).toHaveBeenCalledWith(101);
    expect(result.pagination.limit).toBe(100);
  });

  it('rejects a cursor that does not belong to this conversation', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    h.messages.findOne.mockResolvedValue(null);
    await expectHttpError(
      h.service.listMessages(buyer, CONVERSATION_ID, {
        before: MESSAGE_ID,
        limit: 20,
      }),
      BadRequestException,
    );
    expect(h.messageListBuilder.getMany).not.toHaveBeenCalled();
  });

  it('returns NotFound before message listing when the conversation does not exist', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.listMessages(buyer, CONVERSATION_ID, { limit: 20 }),
      NotFoundException,
    );
  });

  it('forbids an outsider from listing messages even with a valid conversation UUID', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    await expectHttpError(
      h.service.listMessages(outsider, CONVERSATION_ID, { limit: 20 }),
      ForbiddenException,
    );
  });
});

describe('ChatService — sendMessage and idempotency', () => {
  it('rejects empty or whitespace-only text before opening a transaction', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.sendMessage(buyer, CONVERSATION_ID, { content: '   \n  ' }),
      BadRequestException,
    );
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it('persists a trimmed message, updates last-message preview, clears both archives and publishes after commit', async () => {
    const h = makeHarness();
    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content: '  Hello Nexus  ',
      clientMessageId: 'client-msg-001',
    });

    expect(h.transaction).toHaveBeenCalledTimes(1);
    expect(h.manager.getRepository).toHaveBeenCalledWith(
      ChatConversationEntity,
    );
    expect(h.manager.getRepository).toHaveBeenCalledWith(ChatMessageEntity);
    expect(h.manager.getRepository).toHaveBeenCalledWith(ChatBlockEntity);
    expect(h.txMessages.create).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: CONVERSATION_ID,
        senderId: BUYER_ID,
        senderName: 'Buyer Display',
        clientMessageId: 'client-msg-001',
        content: 'Hello Nexus',
      }),
    );
    expect(h.txConversations.save).toHaveBeenCalledWith(
      expect.objectContaining({
        lastMessageId: MESSAGE_ID,
        lastMessagePreview: 'Hello Nexus',
        buyerArchivedAt: null,
        sellerArchivedAt: null,
      }),
    );
    expect(result).toMatchObject({
      created: true,
      message: { content: 'Hello Nexus' },
    });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.created',
      expect.objectContaining({
        conversationId: CONVERSATION_ID,
        senderId: BUYER_ID,
      }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('truncates the stored conversation preview to 300 characters without truncating the message', async () => {
    const h = makeHarness();
    const content = 'x'.repeat(500);
    h.txMessages.save.mockImplementation(
      async (message: ChatMessageEntity) => ({
        ...message,
        id: MESSAGE_ID,
        createdAt: FIXED_NOW,
        updatedAt: FIXED_NOW,
      }),
    );
    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content,
    });
    expect(result.message.content).toHaveLength(500);
    expect(h.txConversations.save).toHaveBeenCalledWith(
      expect.objectContaining({
        lastMessagePreview: 'x'.repeat(300),
      }),
    );
  });

  it('uses one current timestamp when the database mock returns no createdAt for a saved message', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    const h = makeHarness();
    h.txMessages.save.mockImplementation(
      async (message: ChatMessageEntity) => ({
        ...message,
        id: MESSAGE_ID,
        createdAt: null as unknown as Date,
        updatedAt: FIXED_NOW,
      }),
    );

    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content: 'timestamp fallback',
    });

    expect(h.txConversations.save).toHaveBeenCalledWith(
      expect.objectContaining({
        lastMessageAt: FIXED_NOW,
      }),
    );
    expect(result.message.createdAt).toEqual(FIXED_NOW);
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.created',
      expect.objectContaining({ createdAt: FIXED_NOW.toISOString() }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('uses the Seller display name when the Seller sends a message', async () => {
    const h = makeHarness();
    const result = await h.service.sendMessage(seller, CONVERSATION_ID, {
      content: 'seller reply',
    });
    expect(h.txMessages.create).toHaveBeenCalledWith(
      expect.objectContaining({
        senderId: SELLER_ID,
        senderName: 'Seller Display',
        content: 'seller reply',
        clientMessageId: null,
      }),
    );
    expect(result.message.senderId).toBe(SELLER_ID);
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.created',
      expect.objectContaining({ senderId: SELLER_ID }),
      [BUYER_ID, SELLER_ID],
    );
    expect(h.txMessages.findOne).not.toHaveBeenCalled();
  });

  it('returns an existing clientMessageId duplicate without writing or publishing', async () => {
    const h = makeHarness();
    const duplicate = makeMessage({
      id: MESSAGE_ID,
      clientMessageId: 'retry-1',
      content: 'original',
    });
    h.txMessages.findOne.mockResolvedValue(duplicate);
    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content: 'retry body',
      clientMessageId: 'retry-1',
    });
    expect(result.created).toBe(false);
    expect(result.message.content).toBe('original');
    expect(h.txMessages.save).not.toHaveBeenCalled();
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('checks idempotency before closed/blocked state so a retry returns the original result', async () => {
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(
      makeConversation({ status: 'CLOSED' }),
    );
    h.txMessages.findOne.mockResolvedValue(
      makeMessage({ clientMessageId: 'retry-closed' }),
    );
    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content: 'different retry body',
      clientMessageId: 'retry-closed',
    });
    expect(result.created).toBe(false);
    expect(h.txBlocks.findOne).not.toHaveBeenCalled();
  });

  it('rejects a missing conversation inside the transaction', async () => {
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(null);
    await expectHttpError(
      h.service.sendMessage(buyer, CONVERSATION_ID, { content: 'hello' }),
      NotFoundException,
    );
    expect(h.txMessages.save).not.toHaveBeenCalled();
  });

  it('forbids an outsider from sending into an existing conversation', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.sendMessage(outsider, CONVERSATION_ID, {
        content: 'intrusion',
      }),
      ForbiddenException,
    );
    expect(h.txMessages.save).not.toHaveBeenCalled();
  });

  it('rejects new messages in a CLOSED conversation', async () => {
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(
      makeConversation({ status: 'CLOSED' }),
    );
    await expectHttpError(
      h.service.sendMessage(buyer, CONVERSATION_ID, { content: 'hello' }),
      ConflictException,
    );
  });

  it('rejects new messages when either participant has blocked the conversation', async () => {
    const h = makeHarness();
    h.txBlocks.findOne.mockResolvedValue({
      conversationId: CONVERSATION_ID,
      userId: SELLER_ID,
    } as ChatBlockEntity);
    await expectHttpError(
      h.service.sendMessage(buyer, CONVERSATION_ID, { content: 'hello' }),
      ForbiddenException,
    );
    expect(h.txMessages.save).not.toHaveBeenCalled();
  });

  it('recovers a concurrent clientMessageId unique violation and returns the persisted duplicate', async () => {
    const h = makeHarness();
    const duplicate = makeMessage({
      clientMessageId: 'race-1',
      content: 'winning request',
    });
    const error = { code: '23505' };
    h.transaction.mockRejectedValue(error);
    h.messages.findOne.mockResolvedValue(duplicate);
    h.conversations.findOne.mockResolvedValue(makeConversation());

    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content: 'losing retry',
      clientMessageId: 'race-1',
    });

    expect(result.created).toBe(false);
    expect(result.message.content).toBe('winning request');
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('rethrows a unique violation when the duplicate exists but the parent conversation cannot be re-read', async () => {
    const h = makeHarness();
    const error = { code: '23505' };
    h.transaction.mockRejectedValue(error);
    h.messages.findOne.mockResolvedValue(
      makeMessage({ clientMessageId: 'race-parent-missing' }),
    );
    h.conversations.findOne.mockResolvedValue(null);
    await expect(
      h.service.sendMessage(buyer, CONVERSATION_ID, {
        content: 'retry',
        clientMessageId: 'race-parent-missing',
      }),
    ).rejects.toBe(error);
  });

  it('rethrows a unique violation if the duplicate row cannot be resolved', async () => {
    const h = makeHarness();
    const error = { code: '23505' };
    h.transaction.mockRejectedValue(error);
    h.messages.findOne.mockResolvedValue(null);
    h.conversations.findOne.mockResolvedValue(null);
    await expect(
      h.service.sendMessage(buyer, CONVERSATION_ID, {
        content: 'hello',
        clientMessageId: 'race-no-row',
      }),
    ).rejects.toBe(error);
  });

  it('does not attempt the unique-retry lookup for an insert error without clientMessageId', async () => {
    const h = makeHarness();
    const error = { code: '23505' };
    h.transaction.mockRejectedValue(error);
    await expect(
      h.service.sendMessage(buyer, CONVERSATION_ID, {
        content: 'no retry key',
      }),
    ).rejects.toBe(error);
    expect(h.messages.findOne).not.toHaveBeenCalled();
  });

  it('does not swallow QueryFailedError with a non-unique database code', async () => {
    const h = makeHarness();
    const error = new QueryFailedError('INSERT', [], { code: '23503' });
    h.transaction.mockRejectedValue(error);
    await expect(
      h.service.sendMessage(buyer, CONVERSATION_ID, { content: 'hello' }),
    ).rejects.toBe(error);
  });
});

describe('ChatService — markRead, archive, close and block', () => {
  it('marks only incoming, unread, non-deleted messages as read and updates the Buyer read watermark', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const result = await h.service.markRead(buyer, CONVERSATION_ID);

    expect(h.messageUpdateBuilder.update).toHaveBeenCalledWith(
      ChatMessageEntity,
    );
    expect(h.messageUpdateBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({ readAt: expect.any(Date) }),
    );
    expect(h.messageUpdateBuilder.where).toHaveBeenCalledWith(
      'conversation_id = :conversationId',
      { conversationId: CONVERSATION_ID },
    );
    expect(h.messageUpdateBuilder.andWhere).toHaveBeenCalledWith(
      'sender_id <> :userId',
      { userId: BUYER_ID },
    );
    expect(h.messageUpdateBuilder.andWhere).toHaveBeenCalledWith(
      'read_at IS NULL',
    );
    expect(h.messageUpdateBuilder.andWhere).toHaveBeenCalledWith(
      'deleted_at IS NULL',
    );
    expect(h.txConversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { buyerLastReadAt: expect.any(Date) },
    );
    expect(result).toMatchObject({
      conversationId: CONVERSATION_ID,
      success: true,
    });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.read',
      expect.objectContaining({ readerId: BUYER_ID }),
      [SELLER_ID],
    );
  });

  it('updates the Seller read watermark when the Seller marks incoming messages read', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    await h.service.markRead(seller, CONVERSATION_ID);
    expect(h.txConversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { sellerLastReadAt: expect.any(Date) },
    );
    expect(h.messageUpdateBuilder.andWhere).toHaveBeenCalledWith(
      'sender_id <> :userId',
      { userId: SELLER_ID },
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.read',
      expect.any(Object),
      [BUYER_ID],
    );
  });

  it('does not mark read for a missing or unauthorized conversation', async () => {
    const missing = makeHarness();
    await expectHttpError(
      missing.service.markRead(buyer, CONVERSATION_ID),
      NotFoundException,
    );
    expect(missing.transaction).not.toHaveBeenCalled();
    const denied = makeHarness();
    denied.conversations.findOne.mockResolvedValue(makeConversation());
    await expectHttpError(
      denied.service.markRead(outsider, CONVERSATION_ID),
      ForbiddenException,
    );
    expect(denied.transaction).not.toHaveBeenCalled();
  });

  it('archives only the Buyer side and returns the archive timestamp', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const result = await h.service.archive(buyer, CONVERSATION_ID, true);
    expect(h.conversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { buyerArchivedAt: expect.any(Date) },
    );
    expect(result).toMatchObject({
      conversationId: CONVERSATION_ID,
      archived: true,
    });
    expect(result.archivedAt).toBeInstanceOf(Date);
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('unarchives only the Seller side and clears its archive timestamp', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(
      makeConversation({ sellerArchivedAt: OLD_DATE }),
    );
    const result = await h.service.archive(seller, CONVERSATION_ID, false);
    expect(h.conversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { sellerArchivedAt: null },
    );
    expect(result).toEqual({
      conversationId: CONVERSATION_ID,
      archived: false,
      archivedAt: null,
    });
  });

  it('does not allow a non-participant to archive a conversation', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    await expectHttpError(
      h.service.archive(outsider, CONVERSATION_ID, true),
      ForbiddenException,
    );
    expect(h.conversations.update).not.toHaveBeenCalled();
  });

  it('closes a conversation for both participants and publishes the new state', async () => {
    const h = makeHarness();
    h.conversations.findOne
      .mockResolvedValueOnce(makeConversation())
      .mockResolvedValueOnce(makeConversation({ status: 'CLOSED' }));
    const result = await h.service.close(buyer, CONVERSATION_ID, 'CLOSED');
    expect(h.conversations.update).toHaveBeenCalledWith(
      { id: CONVERSATION_ID },
      { status: 'CLOSED' },
    );
    expect(result.status).toBe('CLOSED');
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.conversation.updated',
      { conversationId: CONVERSATION_ID, status: 'CLOSED' },
      [BUYER_ID, SELLER_ID],
    );
  });

  it('reopens a closed conversation for both participants', async () => {
    const h = makeHarness();
    h.conversations.findOne
      .mockResolvedValueOnce(makeConversation({ status: 'CLOSED' }))
      .mockResolvedValueOnce(makeConversation({ status: 'OPEN' }));
    const result = await h.service.close(seller, CONVERSATION_ID, 'OPEN');
    expect(result.status).toBe('OPEN');
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.conversation.updated',
      { conversationId: CONVERSATION_ID, status: 'OPEN' },
      [BUYER_ID, SELLER_ID],
    );
  });

  it('does not update a missing or unauthorized conversation when closing', async () => {
    const missing = makeHarness();
    await expectHttpError(
      missing.service.close(buyer, CONVERSATION_ID, 'CLOSED'),
      NotFoundException,
    );
    const denied = makeHarness();
    denied.conversations.findOne.mockResolvedValue(makeConversation());
    await expectHttpError(
      denied.service.close(outsider, CONVERSATION_ID, 'CLOSED'),
      ForbiddenException,
    );
    expect(denied.conversations.update).not.toHaveBeenCalled();
  });

  it('creates a block idempotently using INSERT ON CONFLICT DO NOTHING and notifies the other participant', async () => {
    const h = makeHarness();
    const result = await h.service.block(buyer, CONVERSATION_ID, true);
    expect(h.blockInsertBuilder.insert).toHaveBeenCalled();
    expect(h.blockInsertBuilder.into).toHaveBeenCalledWith(ChatBlockEntity);
    expect(h.blockInsertBuilder.values).toHaveBeenCalledWith({
      conversationId: CONVERSATION_ID,
      userId: BUYER_ID,
    });
    expect(h.blockInsertBuilder.orIgnore).toHaveBeenCalled();
    expect(result).toEqual({ conversationId: CONVERSATION_ID, blocked: true });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.conversation.blocked',
      { conversationId: CONVERSATION_ID, changedBy: BUYER_ID },
      [SELLER_ID],
    );
  });

  it('removes only the current user block when unblocking', async () => {
    const h = makeHarness();
    const result = await h.service.block(seller, CONVERSATION_ID, false);
    expect(h.txBlocks.delete).toHaveBeenCalledWith({
      conversationId: CONVERSATION_ID,
      userId: SELLER_ID,
    });
    expect(result).toEqual({ conversationId: CONVERSATION_ID, blocked: false });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.conversation.unblocked',
      { conversationId: CONVERSATION_ID, changedBy: SELLER_ID },
      [BUYER_ID],
    );
  });

  it('blocks no one when the conversation is missing and forbids outsider block changes', async () => {
    const missing = makeHarness();
    missing.txConversations.findOne.mockResolvedValue(null);
    await expectHttpError(
      missing.service.block(buyer, CONVERSATION_ID, true),
      NotFoundException,
    );
    const denied = makeHarness();
    await expectHttpError(
      denied.service.block(outsider, CONVERSATION_ID, true),
      ForbiddenException,
    );
    expect(denied.blockInsertBuilder.insert).not.toHaveBeenCalled();
    expect(denied.realtime.publish).not.toHaveBeenCalled();
  });
});

describe('ChatService — editMessage and deleteMessage', () => {
  it('rejects whitespace-only edits', async () => {
    const h = makeHarness();
    await expectHttpError(
      h.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: '   ',
      }),
      BadRequestException,
    );
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it('edits an owned message within the 15-minute window and refreshes preview when it is latest', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(
      makeConversation({ lastMessageId: MESSAGE_ID }),
    );
    h.txMessages.findOne.mockResolvedValue(
      makeMessage({
        senderId: BUYER_ID,
        createdAt: new Date(FIXED_NOW.getTime() - 60_000),
      }),
    );

    const result = await h.service.editMessage(
      buyer,
      CONVERSATION_ID,
      MESSAGE_ID,
      {
        content: '  corrected text  ',
      },
    );

    expect(result.content).toBe('corrected text');
    expect(result.editedAt).toBeInstanceOf(Date);
    expect(h.txMessages.save).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'corrected text',
        editedAt: expect.any(Date),
      }),
    );
    expect(h.txConversations.save).toHaveBeenCalledWith(
      expect.objectContaining({
        lastMessagePreview: 'corrected text',
      }),
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.updated',
      expect.objectContaining({
        conversationId: CONVERSATION_ID,
        messageId: MESSAGE_ID,
      }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('does not overwrite the preview when editing a non-latest message', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(
      makeConversation({ lastMessageId: SECOND_MESSAGE_ID }),
    );
    h.txMessages.findOne.mockResolvedValue(
      makeMessage({
        id: MESSAGE_ID,
        senderId: BUYER_ID,
        createdAt: new Date(FIXED_NOW.getTime() - 60_000),
      }),
    );
    await h.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
      content: 'edited older',
    });
    expect(h.txConversations.save).not.toHaveBeenCalled();
    expect(h.txMessages.save).toHaveBeenCalledTimes(1);
  });

  it('rejects editing a message after the 15-minute edit window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    const h = makeHarness();
    h.txMessages.findOne.mockResolvedValue(
      makeMessage({
        senderId: BUYER_ID,
        createdAt: new Date(FIXED_NOW.getTime() - 15 * 60 * 1000 - 1),
      }),
    );
    await expectHttpError(
      h.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: 'too late',
      }),
      ConflictException,
    );
    expect(h.txMessages.save).not.toHaveBeenCalled();
  });

  it('rejects editing a previously deleted message', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    const h = makeHarness();
    h.txMessages.findOne.mockResolvedValue(
      makeMessage({
        senderId: BUYER_ID,
        deletedAt: OLD_DATE,
      }),
    );
    await expectHttpError(
      h.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: 'revive',
      }),
      ConflictException,
    );
  });

  it('returns NotFound for a missing conversation or message during edit', async () => {
    const noConversation = makeHarness();
    noConversation.txConversations.findOne.mockResolvedValue(null);
    await expectHttpError(
      noConversation.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: 'edit',
      }),
      NotFoundException,
    );
    const noMessage = makeHarness();
    noMessage.txMessages.findOne.mockResolvedValue(null);
    await expectHttpError(
      noMessage.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: 'edit',
      }),
      NotFoundException,
    );
  });

  it('forbids an outsider from editing and forbids editing another participant message', async () => {
    const outsiderCase = makeHarness();
    await expectHttpError(
      outsiderCase.service.editMessage(outsider, CONVERSATION_ID, MESSAGE_ID, {
        content: 'edit',
      }),
      ForbiddenException,
    );
    const otherOwnerCase = makeHarness();
    otherOwnerCase.txMessages.findOne.mockResolvedValue(
      makeMessage({ senderId: SELLER_ID }),
    );
    await expectHttpError(
      otherOwnerCase.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: 'edit',
      }),
      ForbiddenException,
    );
    expect(otherOwnerCase.txMessages.save).not.toHaveBeenCalled();
  });

  it('returns NotFound when deleting a missing message', async () => {
    const h = makeHarness();
    h.txMessages.findOne.mockResolvedValue(null);
    await expectHttpError(
      h.service.deleteMessage(buyer, CONVERSATION_ID, MESSAGE_ID),
      NotFoundException,
    );
  });

  it('forbids an outsider or non-owner from deleting another user message', async () => {
    const outsiderCase = makeHarness();
    await expectHttpError(
      outsiderCase.service.deleteMessage(outsider, CONVERSATION_ID, MESSAGE_ID),
      ForbiddenException,
    );
    const ownerCase = makeHarness();
    ownerCase.txMessages.findOne.mockResolvedValue(
      makeMessage({ senderId: SELLER_ID }),
    );
    await expectHttpError(
      ownerCase.service.deleteMessage(buyer, CONVERSATION_ID, MESSAGE_ID),
      ForbiddenException,
    );
  });

  it('recalls an owned message, replaces content with the recall marker and updates latest preview', async () => {
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(
      makeConversation({ lastMessageId: MESSAGE_ID }),
    );
    h.txMessages.findOne.mockResolvedValue(makeMessage({ senderId: BUYER_ID }));
    const result = await h.service.deleteMessage(
      buyer,
      CONVERSATION_ID,
      MESSAGE_ID,
    );

    expect(result.content).toBe('Tin nhắn đã được thu hồi.');
    expect(result.deletedAt).toBeInstanceOf(Date);
    expect(h.txMessages.save).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Tin nhắn đã được thu hồi.',
        deletedAt: expect.any(Date),
      }),
    );
    expect(h.txConversations.save).toHaveBeenCalledWith(
      expect.objectContaining({
        lastMessagePreview: 'Tin nhắn đã được thu hồi.',
      }),
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.deleted',
      expect.objectContaining({
        conversationId: CONVERSATION_ID,
        messageId: MESSAGE_ID,
      }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('does not alter the conversation preview when recalling an older message', async () => {
    const h = makeHarness();
    h.txConversations.findOne.mockResolvedValue(
      makeConversation({ lastMessageId: SECOND_MESSAGE_ID }),
    );
    h.txMessages.findOne.mockResolvedValue(makeMessage({ senderId: BUYER_ID }));
    await h.service.deleteMessage(buyer, CONVERSATION_ID, MESSAGE_ID);
    expect(h.txConversations.save).not.toHaveBeenCalled();
    expect(h.txMessages.save).toHaveBeenCalledTimes(1);
  });

  it('is idempotent when recalling an already deleted message and does not publish a duplicate event', async () => {
    const h = makeHarness();
    const deleted = makeMessage({ senderId: BUYER_ID, deletedAt: OLD_DATE });
    h.txMessages.findOne.mockResolvedValue(deleted);
    const result = await h.service.deleteMessage(
      buyer,
      CONVERSATION_ID,
      MESSAGE_ID,
    );
    expect(result.deletedAt).toBe(OLD_DATE);
    expect(h.txMessages.save).not.toHaveBeenCalled();
    expect(h.attachmentStorage.remove).not.toHaveBeenCalled();
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('returns NotFound for a missing conversation before edit or delete', async () => {
    const edit = makeHarness();
    edit.txConversations.findOne.mockResolvedValue(null);
    await expectHttpError(
      edit.service.editMessage(buyer, CONVERSATION_ID, MESSAGE_ID, {
        content: 'edit',
      }),
      NotFoundException,
    );
    const remove = makeHarness();
    remove.txConversations.findOne.mockResolvedValue(null);
    await expectHttpError(
      remove.service.deleteMessage(buyer, CONVERSATION_ID, MESSAGE_ID),
      NotFoundException,
    );
  });
});

describe('ChatService — unread aggregation and defensive helpers', () => {
  it('returns an integer unread count when the database returns a string count', async () => {
    const h = makeHarness();
    h.messages.createQueryBuilder.mockReturnValue(h.unreadCountBuilder);
    h.unreadCountBuilder.getRawOne.mockResolvedValue({ count: '17' });
    const result = await h.service.unreadCount(buyer);
    expect(result).toEqual({ unreadCount: 17 });
    expect(h.unreadCountBuilder.innerJoin).toHaveBeenCalledWith(
      ChatConversationEntity,
      'conversation',
      'conversation.id = message.conversation_id',
    );
    expect(h.unreadCountBuilder.where).toHaveBeenCalledWith(
      'message.sender_id <> :userId',
      { userId: BUYER_ID },
    );
    expect(h.unreadCountBuilder.andWhere).toHaveBeenCalledWith(
      'message.read_at IS NULL',
    );
    expect(h.unreadCountBuilder.andWhere).toHaveBeenCalledWith(
      'message.deleted_at IS NULL',
    );
    expect(h.unreadCountBuilder.andWhere).toHaveBeenCalledWith(
      '(conversation.buyer_id = :userId OR conversation.seller_id = :userId)',
    );
  });

  it('returns zero unread count when the aggregate query has no row', async () => {
    const h = makeHarness();
    h.messages.createQueryBuilder.mockReturnValue(h.unreadCountBuilder);
    h.unreadCountBuilder.getRawOne.mockResolvedValue(undefined);
    expect(await h.service.unreadCount(seller)).toEqual({ unreadCount: 0 });
  });

  it('uses zero when aggregate count is absent from a returned row', async () => {
    const h = makeHarness();
    h.messages.createQueryBuilder.mockReturnValue(h.unreadCountBuilder);
    h.unreadCountBuilder.getRawOne.mockResolvedValue({});
    expect(await h.service.unreadCount(buyer)).toEqual({ unreadCount: 0 });
  });

  it('maps QueryFailedError PostgreSQL unique violation code 23505 correctly', async () => {
    const h = makeHarness();
    const error = new QueryFailedError('INSERT', [], { code: '23505' });
    h.conversations.save.mockRejectedValue(error);
    h.conversations.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(makeConversation());
    const result = await h.service.createConversation(buyer, {
      participantId: SELLER_ID,
    });
    expect(result.created).toBe(false);
  });

  it('does not treat an arbitrary object or non-unique QueryFailedError as a unique violation', async () => {
    const h = makeHarness();
    const error = new QueryFailedError('INSERT', [], { code: '23503' });
    h.conversations.save.mockRejectedValue(error);
    await expect(
      h.service.createConversation(buyer, { participantId: SELLER_ID }),
    ).rejects.toBe(error);
  });
});

describe('ChatService — rich messages and participant presence', () => {
  it('checks conversation write access before any attachment is persisted', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    await expect(
      h.service.assertCanSendMessage(buyer, CONVERSATION_ID),
    ).resolves.toMatchObject({ id: CONVERSATION_ID });
    expect(h.blocks.findOne).toHaveBeenCalledWith({
      where: { conversationId: CONVERSATION_ID },
    });
  });

  it('rejects attachment preflight for a non-participant, closed or blocked conversation', async () => {
    const outsiderHarness = makeHarness();
    outsiderHarness.conversations.findOne.mockResolvedValue(makeConversation());
    await expectHttpError(
      outsiderHarness.service.assertCanSendMessage(outsider, CONVERSATION_ID),
      ForbiddenException,
    );

    const closedHarness = makeHarness();
    closedHarness.conversations.findOne.mockResolvedValue(
      makeConversation({ status: 'CLOSED' }),
    );
    await expectHttpError(
      closedHarness.service.assertCanSendMessage(buyer, CONVERSATION_ID),
      ConflictException,
    );
    expect(closedHarness.blocks.findOne).not.toHaveBeenCalled();

    const blockedHarness = makeHarness();
    blockedHarness.conversations.findOne.mockResolvedValue(makeConversation());
    blockedHarness.blocks.findOne.mockResolvedValue({
      conversationId: CONVERSATION_ID,
    } as ChatBlockEntity);
    await expectHttpError(
      blockedHarness.service.assertCanSendMessage(buyer, CONVERSATION_ID),
      ForbiddenException,
    );
  });

  it('stores emoji as a Unicode EMOJI message without treating it as markup', async () => {
    const h = makeHarness();
    const result = await h.service.sendMessage(buyer, CONVERSATION_ID, {
      content: '😊',
      messageType: 'EMOJI',
    });

    expect(result.message).toMatchObject({
      content: '😊',
      messageType: 'EMOJI',
      attachments: [],
    });
    expect(h.txMessages.create).toHaveBeenCalledWith(
      expect.objectContaining({
        content: '😊',
        messageType: 'EMOJI',
        attachments: [],
        productId: null,
        productSnapshot: null,
      }),
    );
  });

  it('returns the existing attachment message if concurrent retries hit the clientMessageId unique index', async () => {
    const h = makeHarness();
    const duplicate = makeMessage({
      clientMessageId: 'attachment-race-001',
      messageType: 'ATTACHMENT',
      attachments: [],
    });
    h.conversations.findOne.mockResolvedValue(makeConversation());
    h.messages.findOne.mockResolvedValue(duplicate);
    h.txMessages.save.mockRejectedValueOnce(
      Object.assign(new Error('duplicate key'), { code: '23505' }),
    );

    const result = await h.service.sendAttachmentMessage(
      buyer,
      CONVERSATION_ID,
      'Ảnh sản phẩm',
      'attachment-race-001',
      [
        {
          id: '77777777-7777-4777-a777-777777777777',
          originalName: 'photo.png',
          storageKey: '77777777-7777-4777-a777-777777777777.png',
          mimeType: 'image/png',
          sizeBytes: 128,
          checksum: 'a'.repeat(64),
          isImage: true,
          createdAt: FIXED_NOW.toISOString(),
        },
      ],
    );

    expect(result.created).toBe(false);
    expect(result.message.id).toBe(MESSAGE_ID);
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('stores attachments and exposes only authorized download metadata, never the private storage key', async () => {
    const h = makeHarness();
    const attachment = {
      id: '77777777-7777-4777-a777-777777777777',
      originalName: 'listing-photo.png',
      storageKey: '77777777-7777-4777-a777-777777777777.png',
      mimeType: 'image/png',
      sizeBytes: 128,
      checksum: 'a'.repeat(64),
      isImage: true,
      createdAt: FIXED_NOW.toISOString(),
    };
    const result = await h.service.sendAttachmentMessage(
      buyer,
      CONVERSATION_ID,
      'Ảnh sản phẩm',
      undefined,
      [attachment],
    );

    expect(result.message).toMatchObject({
      messageType: 'ATTACHMENT',
      content: 'Ảnh sản phẩm',
      attachments: [
        {
          id: attachment.id,
          originalName: 'listing-photo.png',
          mimeType: 'image/png',
          isImage: true,
          downloadPath: `/api/v1/chat/conversations/${CONVERSATION_ID}/messages/${MESSAGE_ID}/attachments/${attachment.id}`,
        },
      ],
    });
    expect(JSON.stringify(result.message)).not.toContain('storageKey');
    expect(h.txMessages.create).toHaveBeenCalledWith(
      expect.objectContaining({
        messageType: 'ATTACHMENT',
        attachments: [attachment],
      }),
    );
  });

  it('shares an active seller-owned product with a stable snapshot and active SKU codes', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const product = {
      id: PRODUCT_ID,
      name: 'Nexus Camera',
      brand: 'Nexus',
      description: 'A camera for product demos',
      status: 'ACTIVE',
      seller_id: SELLER_ID,
      skus: [
        { sku_code: 'CAM-001', price: '1500000', is_active: true },
        { sku_code: 'CAM-002', price: '1700000', is_active: true },
        { sku_code: 'CAM-OLD', price: '900000', is_active: false },
      ],
      images: [
        { url: 'https://cdn.example.test/camera.png', is_primary: true },
      ],
    };
    h.catalog.getActiveProduct.mockImplementation(async () => product as never);

    const result = await h.service.shareProductMessage(
      buyer,
      CONVERSATION_ID,
      PRODUCT_ID,
      'Tư vấn giúp tôi mẫu này',
      'product-share-001',
    );

    expect(result.message).toMatchObject({
      messageType: 'PRODUCT',
      productId: PRODUCT_ID,
      content: 'Tư vấn giúp tôi mẫu này',
      product: {
        id: PRODUCT_ID,
        name: 'Nexus Camera',
        sellerId: SELLER_ID,
        price: 1_500_000,
        currency: 'VND',
        imageUrl: 'https://cdn.example.test/camera.png',
        skuCodes: ['CAM-001', 'CAM-002'],
      },
    });
    expect(h.txMessages.create).toHaveBeenCalledWith(
      expect.objectContaining({
        messageType: 'PRODUCT',
        productId: PRODUCT_ID,
        clientMessageId: 'product-share-001',
        productSnapshot: expect.objectContaining({ price: 1_500_000 }),
      }),
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.message.created',
      expect.objectContaining({
        messageType: 'PRODUCT',
        productId: PRODUCT_ID,
      }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('returns an existing product message on a retried clientMessageId without publishing twice', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const duplicate = makeMessage({
      content: 'Mình muốn tư vấn mẫu này',
      clientMessageId: 'product-share-retry-01',
      messageType: 'PRODUCT',
      productId: PRODUCT_ID,
      productSnapshot: {
        id: PRODUCT_ID,
        name: 'Nexus Product',
        brand: null,
        description: null,
        status: 'ACTIVE',
        sellerId: SELLER_ID,
        price: 120000,
        currency: 'VND',
        imageUrl: null,
        skuCodes: ['NEX-001'],
      },
    });
    h.messages.findOne.mockResolvedValue(duplicate);

    const result = await h.service.shareProductMessage(
      buyer,
      CONVERSATION_ID,
      PRODUCT_ID,
      'Mình muốn tư vấn mẫu này',
      'product-share-retry-01',
    );

    expect(result.created).toBe(false);
    expect(result.message).toMatchObject({
      messageType: 'PRODUCT',
      productId: PRODUCT_ID,
    });
    expect(h.catalog.getActiveProduct).not.toHaveBeenCalled();
    expect(h.txMessages.save).not.toHaveBeenCalled();
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('returns the existing product message if concurrent retries hit the clientMessageId unique index', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const duplicate = makeMessage({
      clientMessageId: 'product-race-001',
      messageType: 'PRODUCT',
      productId: PRODUCT_ID,
      productSnapshot: {
        id: PRODUCT_ID,
        name: 'Nexus Product',
        brand: null,
        description: null,
        status: 'ACTIVE',
        sellerId: SELLER_ID,
        price: 120000,
        currency: 'VND',
        imageUrl: null,
        skuCodes: [],
      },
    });
    h.messages.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(duplicate);
    h.txMessages.save.mockRejectedValueOnce(
      Object.assign(new Error('duplicate key'), { code: '23505' }),
    );

    const result = await h.service.shareProductMessage(
      buyer,
      CONVERSATION_ID,
      PRODUCT_ID,
      'Tư vấn giúp tôi',
      'product-race-001',
    );

    expect(result.created).toBe(false);
    expect(result.message.id).toBe(MESSAGE_ID);
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('rejects sharing a product owned by a different seller', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    h.catalog.getActiveProduct.mockImplementation(async () => ({
      id: PRODUCT_ID,
      name: 'Foreign product',
      status: 'ACTIVE',
      seller_id: OUTSIDER_ID,
    }));

    await expectHttpError(
      h.service.shareProductMessage(buyer, CONVERSATION_ID, PRODUCT_ID),
      ForbiddenException,
    );
    expect(h.txMessages.save).not.toHaveBeenCalled();
  });

  it('reports the other participant presence and computes last-active minutes', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const lastActiveAt = new Date(
      Date.now() - 3 * 60_000 - 15_000,
    ).toISOString();
    const getPresence = vi
      .fn()
      .mockResolvedValue({ online: false, lastActiveAt });
    Object.assign(h.realtime, { getPresence });

    const result = await h.service.getParticipantPresence(
      buyer,
      CONVERSATION_ID,
    );

    expect(getPresence).toHaveBeenCalledWith(SELLER_ID);
    expect(result).toMatchObject({
      participantId: SELLER_ID,
      online: false,
      lastActiveAt,
      lastActiveMinutes: 3,
      status: 'OFFLINE',
    });
  });

  it('marks presence as UNKNOWN when the Gateway does not have a last-seen record', async () => {
    const h = makeHarness();
    h.conversations.findOne.mockResolvedValue(makeConversation());
    const getPresence = vi.fn().mockResolvedValue(null);
    Object.assign(h.realtime, { getPresence });

    await expect(
      h.service.getParticipantPresence(buyer, CONVERSATION_ID),
    ).resolves.toMatchObject({
      participantId: SELLER_ID,
      online: false,
      lastActiveAt: null,
      lastActiveMinutes: null,
      status: 'UNKNOWN',
    });
  });

  it('hides file and product preview metadata when a message has been recalled', async () => {
    const h = makeHarness();
    // Start from a live rich message: the first recall must remove its
    // stored files. The already-recalled/idempotent path is tested separately.
    const deleted = makeMessage({
      senderId: BUYER_ID,
      deletedAt: null,
      attachments: [
        {
          id: '77777777-7777-4777-a777-777777777777',
          originalName: 'secret.png',
          storageKey: '77777777-7777-4777-a777-777777777777.png',
          mimeType: 'image/png',
          sizeBytes: 100,
          checksum: 'b'.repeat(64),
          isImage: true,
          createdAt: FIXED_NOW.toISOString(),
        },
      ],
      productId: PRODUCT_ID,
      productSnapshot: {
        id: PRODUCT_ID,
        name: 'Private product preview',
        brand: null,
        description: null,
        status: 'ACTIVE',
        sellerId: SELLER_ID,
        price: 100,
        currency: 'VND',
        imageUrl: 'https://cdn.example.test/private.png',
        skuCodes: [],
      },
    });
    h.txMessages.findOne.mockResolvedValue(deleted);

    const result = await h.service.deleteMessage(
      buyer,
      CONVERSATION_ID,
      MESSAGE_ID,
    );

    expect(result).toMatchObject({
      deletedAt: expect.any(Date),
      attachments: [],
      productId: null,
      product: null,
    });
    expect(JSON.stringify(result)).not.toContain('secret.png');
    expect(JSON.stringify(result)).not.toContain('Private product preview');
    expect(h.attachmentStorage.remove).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          storageKey: '77777777-7777-4777-a777-777777777777.png',
        }),
      ]),
    );
  });
});

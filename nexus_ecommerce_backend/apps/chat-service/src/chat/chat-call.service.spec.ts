import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { ChatAuthenticatedUser } from '../auth/jwt-auth.guard.js';
import { ChatCallService } from './chat-call.service.js';

const BUYER_ID = '11111111-1111-4111-a111-111111111111';
const SELLER_ID = '22222222-2222-4222-b222-222222222222';
const CONVERSATION_ID = '33333333-3333-4333-a333-333333333333';
const CALL_ID = '44444444-4444-4444-a444-444444444444';

const buyer: ChatAuthenticatedUser = {
  id: BUYER_ID,
  email: 'buyer@example.test',
  fullName: 'Buyer',
  roles: ['BUYER'],
  permissions: [],
  sessionId: 'buyer-session',
};
const seller: ChatAuthenticatedUser = {
  ...buyer,
  id: SELLER_ID,
  email: 'seller@example.test',
  fullName: 'Seller',
  roles: ['SELLER'],
  sessionId: 'seller-session',
};

const conversation = {
  id: CONVERSATION_ID,
  buyer_id: BUYER_ID,
  seller_id: SELLER_ID,
  status: 'OPEN',
};

function callRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CALL_ID,
    conversation_id: CONVERSATION_ID,
    caller_id: BUYER_ID,
    callee_id: SELLER_ID,
    status: 'RINGING',
    expires_at: new Date(Date.now() + 60_000),
    answered_at: null,
    ended_at: null,
    created_at: new Date(),
    ...overrides,
  };
}

function makeHarness(
  options: {
    buyerCount?: number;
    sellerCount?: number;
    call?: Record<string, unknown>;
    activeCall?: Record<string, unknown>;
  } = {},
) {
  const incomingCall = options.call ?? callRow();
  const managerQuery = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.includes('FROM chat_conversations')) return [conversation];
    if (sql.includes('FROM chat_blocks')) return [];
    if (sql.includes('FROM chat_calls'))
      return options.activeCall ? [options.activeCall] : [];
    if (sql.includes('FROM chat_messages')) {
      return [
        { sender_id: BUYER_ID, message_count: options.buyerCount ?? 11 },
        { sender_id: SELLER_ID, message_count: options.sellerCount ?? 12 },
      ];
    }
    if (sql.includes('INSERT INTO chat_calls')) return [incomingCall];
    if (sql.includes("SET status = 'MISSED'")) {
      return [{ ...incomingCall, status: 'MISSED', ended_at: new Date() }];
    }
    if (sql.includes('UPDATE chat_calls'))
      return [{ ...incomingCall, status: 'ACCEPTED', answered_at: new Date() }];
    return [];
  });
  const manager = { query: managerQuery };
  const transaction = vi.fn(
    async (work: (manager: unknown) => Promise<unknown>) => work(manager),
  );
  const databaseQuery = vi.fn(async (sql: string) => {
    if (sql.includes('FROM chat_calls')) {
      // A query mock must honor SQL predicates: a RINGING call cannot satisfy
      // the getIceServers() lookup that explicitly requires ACCEPTED.
      if (sql.includes("status = 'ACCEPTED'")) {
        return incomingCall.status === 'ACCEPTED'
          ? [{ id: incomingCall.id }]
          : [];
      }
      return [incomingCall];
    }
    if (sql.includes('FROM chat_conversations')) return [conversation];
    return [];
  });
  const realtime = { publish: vi.fn().mockResolvedValue(undefined) };
  const config = {
    get: vi.fn((key: string) =>
      key === 'CHAT_CALL_RING_TIMEOUT_SECONDS' ? '60' : undefined,
    ),
  };
  const service = new ChatCallService(
    { transaction, query: databaseQuery } as unknown as DataSource,
    realtime as never,
    config as never,
  );
  return {
    service,
    transaction,
    managerQuery,
    databaseQuery,
    realtime,
    incomingCall,
  };
}

describe('ChatCallService', () => {
  it('starts an audio call only after both sides have sent more than ten messages', async () => {
    const h = makeHarness();
    const result = await h.service.createCall(buyer, CONVERSATION_ID);

    expect(result).toMatchObject({
      id: CALL_ID,
      status: 'RINGING',
      mediaType: 'AUDIO',
      peerId: SELLER_ID,
    });
    expect(h.managerQuery).toHaveBeenCalledWith(
      expect.stringContaining('COUNT(*)::int AS message_count'),
      [CONVERSATION_ID],
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.call.incoming',
      expect.objectContaining({
        callId: CALL_ID,
        callerId: BUYER_ID,
        calleeId: SELLER_ID,
      }),
      [SELLER_ID],
    );
  });

  it('blocks a call if either participant has only ten messages', async () => {
    const h = makeHarness({ buyerCount: 10, sellerCount: 25 });
    await expect(
      h.service.createCall(buyer, CONVERSATION_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      h.managerQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO chat_calls'),
      ),
    ).toBe(false);
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('does not transition an expired ringing call when the message threshold is not met', async () => {
    const expired = callRow({ expires_at: new Date(Date.now() - 1_000) });
    const h = makeHarness({
      buyerCount: 10,
      sellerCount: 11,
      activeCall: expired,
    });

    await expect(
      h.service.createCall(buyer, CONVERSATION_ID),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      h.managerQuery.mock.calls.some(([sql]) =>
        String(sql).includes("SET status = 'MISSED'"),
      ),
    ).toBe(false);
    expect(
      h.managerQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO chat_calls'),
      ),
    ).toBe(false);
  });

  it('commits an expired call as MISSED before returning CHAT_CALL_EXPIRED', async () => {
    const expired = callRow({ expires_at: new Date(Date.now() - 1_000) });
    const h = makeHarness({ call: expired });
    // transitionCall locks and reads an already expired call, then the UPDATE returns its committed state.
    h.managerQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM chat_calls')) return [expired];
      if (sql.includes("SET status = 'MISSED'"))
        return [{ ...expired, status: 'MISSED', ended_at: new Date() }];
      return [];
    });

    await expect(
      h.service.acceptCall(seller, CONVERSATION_ID, CALL_ID),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.transaction).toHaveBeenCalledTimes(1);
    expect(h.managerQuery).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'MISSED'"),
      [CALL_ID],
    );
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.call.missed',
      expect.objectContaining({ callId: CALL_ID }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('returns the call state and uses a single WHERE clause when reading a call', async () => {
    const h = makeHarness();
    h.managerQuery.mockImplementationOnce(async () => [h.incomingCall]);
    const result = await h.service.getCall(buyer, CONVERSATION_ID, CALL_ID);
    expect(result).toMatchObject({
      id: CALL_ID,
      status: 'RINGING',
      peerId: SELLER_ID,
    });
    const sql = String(h.managerQuery.mock.calls[0]?.[0]);
    expect(sql.match(/WHERE/g)).toHaveLength(1);
  });

  it('does not expose ICE/TURN configuration until a call is accepted', async () => {
    const h = makeHarness();
    await expect(
      h.service.getIceServers(buyer, CONVERSATION_ID),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(
      h.databaseQuery.mock.calls.some(([sql]) =>
        String(sql).includes('FROM chat_calls'),
      ),
    ).toBe(true);
  });

  it('returns validated ICE servers to a participant in an accepted call', async () => {
    const accepted = callRow({ status: 'ACCEPTED', answered_at: new Date() });
    const h = makeHarness({ call: accepted });
    const result = await h.service.getIceServers(buyer, CONVERSATION_ID);
    expect(result).toEqual({
      iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
    });
  });

  it('relays an ICE candidate only for an accepted call and only to the peer', async () => {
    const accepted = callRow({ status: 'ACCEPTED', answered_at: new Date() });
    const h = makeHarness({ call: accepted });
    h.managerQuery.mockImplementationOnce(async () => [accepted]);

    const result = await h.service.sendSignal(buyer, CONVERSATION_ID, CALL_ID, {
      signalType: 'ICE_CANDIDATE',
      payload: { candidate: 'candidate:demo' },
    });

    expect(result).toMatchObject({
      accepted: true,
      callId: CALL_ID,
      signalType: 'ICE_CANDIDATE',
    });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.call.signal',
      expect.objectContaining({
        fromUserId: BUYER_ID,
        signalType: 'ICE_CANDIDATE',
      }),
      [SELLER_ID],
    );
  });

  it('rejects signaling once a call is no longer accepted', async () => {
    const ended = callRow({ status: 'ENDED' });
    const h = makeHarness({ call: ended });
    h.managerQuery.mockImplementationOnce(async () => [ended]);

    await expect(
      h.service.sendSignal(buyer, CONVERSATION_ID, CALL_ID, {
        signalType: 'ICE_CANDIDATE',
        payload: { candidate: 'candidate:demo' },
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('allows the caller to send OFFER but prevents the callee from impersonating the caller', async () => {
    const accepted = callRow({ status: 'ACCEPTED', answered_at: new Date() });
    const h = makeHarness({ call: accepted });
    h.managerQuery.mockImplementationOnce(async () => [accepted]);

    await expect(
      h.service.sendSignal(seller, CONVERSATION_ID, CALL_ID, {
        signalType: 'OFFER',
        payload: { type: 'offer', sdp: 'demo-sdp' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(h.realtime.publish).not.toHaveBeenCalled();
  });

  it('does not re-publish a missed-call event every time an already-missed call is read', async () => {
    const missed = callRow({
      status: 'MISSED',
      expires_at: new Date(Date.now() - 60_000),
    });
    const h = makeHarness({ call: missed });
    h.managerQuery.mockImplementationOnce(async () => [missed]);
    const result = await h.service.getCall(buyer, CONVERSATION_ID, CALL_ID);
    expect(result.status).toBe('MISSED');
    expect(h.realtime.publish).not.toHaveBeenCalled();
    expect(
      h.managerQuery.mock.calls.some(([sql]) =>
        String(sql).includes("SET status = 'MISSED'"),
      ),
    ).toBe(false);
  });
});

describe('ChatCallService PostgreSQL timestamp normalization', () => {
  it('serializes canonical UTC timestamps without depending on the pg Date parser', async () => {
    const h = makeHarness();
    const sample = callRow({
      status: 'MISSED',
      expires_at: '2026-11-23 00:10:00+07',
      created_at: '2026-11-23 00:09:00+07',
    });
    h.managerQuery.mockImplementationOnce(async () => [sample]);
    const result = await h.service.getCall(buyer, CONVERSATION_ID, CALL_ID);
    expect(result).toMatchObject({
      expiresAt: '2026-11-22T17:10:00.000Z',
      createdAt: '2026-11-22T17:09:00.000Z',
    });
    expect(String(h.managerQuery.mock.calls[0]?.[0])).toContain(
      'to_char(expires_at AT TIME ZONE',
    );
    expect(String(h.managerQuery.mock.calls[0]?.[0])).toContain(
      'to_char(created_at AT TIME ZONE',
    );
  });

  it('reports which stored timestamp is invalid instead of throwing RangeError', async () => {
    const h = makeHarness();
    h.managerQuery.mockImplementationOnce(async () => [
      callRow({ created_at: 'infinity' }),
    ]);
    await expect(
      h.service.getCall(buyer, CONVERSATION_ID, CALL_ID),
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'CHAT_CALL_INVALID_TIMESTAMP',
        details: { field: 'created_at' },
      }),
    });
  });
});

describe('ChatCallService PostgreSQL parameter typing', () => {
  const transitions = [
    {
      target: 'ACCEPTED',
      initialStatus: 'RINGING',
      invoke: (service: ChatCallService) =>
        service.acceptCall(seller, CONVERSATION_ID, CALL_ID),
    },
    {
      target: 'REJECTED',
      initialStatus: 'RINGING',
      invoke: (service: ChatCallService) =>
        service.declineCall(seller, CONVERSATION_ID, CALL_ID),
    },
    {
      target: 'CANCELLED',
      initialStatus: 'RINGING',
      invoke: (service: ChatCallService) =>
        service.cancelCall(buyer, CONVERSATION_ID, CALL_ID),
    },
    {
      target: 'ENDED',
      initialStatus: 'ACCEPTED',
      invoke: (service: ChatCallService) =>
        service.endCall(buyer, CONVERSATION_ID, CALL_ID),
    },
  ] as const;

  it.each(transitions)(
    'explicitly casts every reused status parameter for $target',
    async ({ target, initialStatus, invoke }) => {
      const row = callRow({
        status: initialStatus,
        answered_at: initialStatus === 'ACCEPTED' ? new Date() : null,
      });
      const updated = {
        ...row,
        status: target,
        answered_at: target === 'ACCEPTED' ? new Date() : row.answered_at,
        ended_at: target === 'ACCEPTED' ? null : new Date(),
      };
      const h = makeHarness();
      h.managerQuery.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM chat_calls')) return [row];
        if (sql.includes('UPDATE chat_calls')) return [updated];
        return [];
      });

      const result = await invoke(h.service);
      expect(result.status).toBe(target);
      const updateCall = h.managerQuery.mock.calls.find(([sql]) =>
        String(sql).includes('UPDATE chat_calls'),
      );
      expect(updateCall).toBeDefined();
      const [updateSql, args] = updateCall!;
      expect(args).toEqual([CALL_ID, target]);
      const occurrences = String(updateSql).match(/\$2\b/g) ?? [];
      const explicitCasts =
        String(updateSql).match(/\$2::varchar\(16\)/g) ?? [];
      expect(occurrences).toHaveLength(3);
      expect(explicitCasts).toHaveLength(occurrences.length);
    },
  );
});

describe('ChatCallService UTC timestamps in query projections', () => {
  it('uses the same UTC timestamp projection for all call SELECT and RETURNING queries', async () => {
    const h = makeHarness();
    await h.service.createCall(buyer, CONVERSATION_ID);
    const callQueries = h.managerQuery.mock.calls
      .map(([sql]) => String(sql))
      .filter(
        (sql) =>
          sql.includes('FROM chat_calls') ||
          sql.includes('RETURNING id, conversation_id'),
      );
    expect(callQueries.length).toBeGreaterThan(0);
    for (const sql of callQueries) {
      for (const field of [
        'expires_at',
        'answered_at',
        'ended_at',
        'created_at',
      ]) {
        expect(sql).toContain(`to_char(${field} AT TIME ZONE 'UTC'`);
      }
    }
  });

  it('accepts and serializes UTC timestamps for a new call, including answeredAt realtime event', async () => {
    const future = new Date(Date.now() + 60000).toISOString();
    const start = new Date().toISOString();
    const answered = new Date().toISOString();
    const ringing = callRow({ expires_at: future, created_at: start });
    const accepted = { ...ringing, status: 'ACCEPTED', answered_at: answered };
    const h = makeHarness();
    h.managerQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM chat_calls')) return [ringing];
      if (sql.includes('UPDATE chat_calls')) return [accepted];
      return [];
    });
    const result = await h.service.acceptCall(seller, CONVERSATION_ID, CALL_ID);
    expect(result).toMatchObject({
      status: 'ACCEPTED',
      answeredAt: answered,
      expiresAt: future,
      createdAt: start,
    });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.call.accepted',
      expect.objectContaining({ answeredAt: answered }),
      [BUYER_ID],
    );
    const update = h.managerQuery.mock.calls.find(([sql]) =>
      String(sql).includes('UPDATE chat_calls'),
    );
    expect(String(update?.[0])).toContain(
      `to_char(answered_at AT TIME ZONE 'UTC'`,
    );
  });
});

describe('ChatCallService TypeORM UPDATE ... RETURNING row structure', () => {
  // PostgreSQL QueryRunner.query() returns [records, rowCount] for UPDATE,
  // while SELECT and INSERT return records directly.
  const cases = [
    {
      name: 'accept',
      status: 'RINGING',
      target: 'ACCEPTED',
      actor: seller,
      recipient: BUYER_ID,
    },
    {
      name: 'decline',
      status: 'RINGING',
      target: 'REJECTED',
      actor: seller,
      recipient: BUYER_ID,
    },
    {
      name: 'cancel',
      status: 'RINGING',
      target: 'CANCELLED',
      actor: buyer,
      recipient: SELLER_ID,
    },
    {
      name: 'end',
      status: 'ACCEPTED',
      target: 'ENDED',
      actor: buyer,
      recipient: SELLER_ID,
    },
  ] as const;

  it.each(cases)(
    'returns a CallRow and correct realtime audience after $name',
    async ({ name, status, target, actor, recipient }) => {
      const original = callRow({
        status,
        answered_at: status === 'ACCEPTED' ? new Date() : null,
      });
      const updated = callRow({
        status: target,
        answered_at: target === 'ACCEPTED' ? new Date() : original.answered_at,
        ended_at: target === 'ACCEPTED' ? null : new Date(),
      });
      const h = makeHarness();
      h.managerQuery.mockImplementation(async (sql: string) => {
        if (sql.includes('FROM chat_calls')) return [original];
        if (sql.includes('UPDATE chat_calls')) return [[updated], 1];
        return [];
      });
      const service = h.service;
      const result =
        name === 'accept'
          ? await service.acceptCall(actor, CONVERSATION_ID, CALL_ID)
          : name === 'decline'
            ? await service.declineCall(actor, CONVERSATION_ID, CALL_ID)
            : name === 'cancel'
              ? await service.cancelCall(actor, CONVERSATION_ID, CALL_ID)
              : await service.endCall(actor, CONVERSATION_ID, CALL_ID);
      expect(result).toMatchObject({
        id: CALL_ID,
        status: target,
        callerId: BUYER_ID,
        calleeId: SELLER_ID,
      });
      expect(h.realtime.publish).toHaveBeenCalledWith(
        `chat.call.${name === 'accept' ? 'accepted' : name === 'decline' ? 'declined' : name === 'cancel' ? 'cancelled' : 'ended'}`,
        expect.objectContaining({
          callId: CALL_ID,
          conversationId: CONVERSATION_ID,
        }),
        [recipient],
      );
    },
  );

  it('serializes expired calls correctly with TypeORM nested UPDATE result', async () => {
    const expired = callRow({ expires_at: new Date(Date.now() - 1000) });
    const missed = { ...expired, status: 'MISSED', ended_at: new Date() };
    const h = makeHarness();
    h.managerQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM chat_calls')) return [expired];
      if (sql.includes('UPDATE chat_calls')) return [[missed], 1];
      return [];
    });
    const result = await h.service.getCall(buyer, CONVERSATION_ID, CALL_ID);
    expect(result).toMatchObject({ id: CALL_ID, status: 'MISSED' });
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.call.missed',
      expect.objectContaining({ callId: CALL_ID }),
      [BUYER_ID, SELLER_ID],
    );
  });

  it('handles a stale call returned by UPDATE and still creates the next call', async () => {
    const expired = callRow({ expires_at: new Date(Date.now() - 5000) });
    const missed = { ...expired, status: 'MISSED', ended_at: new Date() };
    const next = callRow({ id: '55555555-5555-4555-a555-555555555555' });
    const h = makeHarness({ activeCall: expired });
    h.managerQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM chat_conversations')) return [conversation];
      if (sql.includes('FROM chat_blocks')) return [];
      if (sql.includes('FROM chat_calls')) return [expired];
      if (sql.includes('FROM chat_messages'))
        return [
          { sender_id: BUYER_ID, message_count: 11 },
          { sender_id: SELLER_ID, message_count: 11 },
        ];
      if (sql.includes("SET status = 'MISSED'")) return [[missed], 1];
      if (sql.includes('INSERT INTO chat_calls')) return [next];
      return [];
    });
    const result = await h.service.createCall(buyer, CONVERSATION_ID);
    expect(result.id).toBe(next.id);
    expect(h.realtime.publish).toHaveBeenCalledWith(
      'chat.call.missed',
      expect.objectContaining({ callId: CALL_ID, callerId: BUYER_ID }),
      [BUYER_ID, SELLER_ID],
    );
  });
});

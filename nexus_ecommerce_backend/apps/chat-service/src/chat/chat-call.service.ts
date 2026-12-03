import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError } from 'typeorm';
import { randomUUID } from 'node:crypto';
import type { ChatAuthenticatedUser } from '../auth/jwt-auth.guard.js';
import type { ChatCallSignalDto } from './dto/chat-call.dto.js';
import { ChatRealtimePublisher } from '../common/chat-realtime.publisher.js';

type CallStatus =
  'RINGING' | 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'MISSED' | 'ENDED';
type SignalType = 'OFFER' | 'ANSWER' | 'ICE_CANDIDATE';

/**
 * Format timestamptz values in PostgreSQL as canonical ISO-8601 UTC before
 * returning them to Node. `timestamp::text` depends on the database session's
 * TimeZone and can vary by OS/driver; JavaScript Date.parse is not guaranteed
 * to interpret every PostgreSQL timestamp representation consistently.
 *
 * Use one projection for SELECT and INSERT/UPDATE RETURNING so every call
 * lifecycle path receives the same timestamp representation.
 */
const CALL_COLUMNS = [
  'id',
  'conversation_id',
  'caller_id',
  'callee_id',
  'status',
  ...['expires_at', 'answered_at', 'ended_at', 'created_at'].map(
    (field) =>
      `to_char(${field} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${field}`,
  ),
].join(', ');

interface CallRow {
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  status: CallStatus;
  expires_at: Date | string;
  answered_at: Date | string | null;
  ended_at: Date | string | null;
  created_at: Date | string;
}

interface ConversationRow {
  id: string;
  buyer_id: string;
  seller_id: string;
  status: string;
}

@Injectable()
export class ChatCallService {
  private readonly logger = new Logger(ChatCallService.name);
  private readonly minMessagesPerParticipant = 11;

  constructor(
    private readonly db: DataSource,
    private readonly realtime: ChatRealtimePublisher,
    private readonly config: ConfigService,
  ) {}

  async createCall(user: ChatAuthenticatedUser, conversationId: string) {
    let expiredCall: CallRow | null = null;
    let call: CallRow;
    try {
      call = await this.db.transaction(async (manager) => {
        const conversations = (await manager.query(
          `SELECT id, buyer_id, seller_id, status
             FROM chat_conversations
            WHERE id = $1
            FOR UPDATE`,
          [conversationId],
        )) as ConversationRow[];
        const conversation = conversations[0];
        if (!conversation) throw this.conversationNotFound();
        this.assertParticipant(conversation, user.id);
        if (conversation.status !== 'OPEN') {
          throw new ConflictException({
            code: 'CHAT_CALL_CONVERSATION_CLOSED',
            message: 'Voice calls are unavailable in a closed conversation.',
          });
        }
        const blockRows = (await manager.query(
          'SELECT 1 FROM chat_blocks WHERE conversation_id = $1 LIMIT 1',
          [conversationId],
        )) as unknown[];
        if (blockRows.length) {
          throw new ForbiddenException({
            code: 'CHAT_CALL_CONVERSATION_BLOCKED',
            message:
              'Voice calls are unavailable while this conversation is blocked.',
          });
        }

        const activeRows = (await manager.query(
          `SELECT ${CALL_COLUMNS}
             FROM chat_calls
            WHERE conversation_id = $1 AND status IN ('RINGING', 'ACCEPTED')
            FOR UPDATE`,
          [conversationId],
        )) as CallRow[];
        const activeCall = activeRows[0];
        let staleCall: CallRow | null = null;
        if (activeCall) {
          if (
            activeCall.status === 'RINGING' &&
            this.toDate(activeCall.expires_at).getTime() <= Date.now()
          ) {
            staleCall = activeCall;
          } else {
            throw new ConflictException({
              code: 'CHAT_CALL_ALREADY_ACTIVE',
              message: 'This conversation already has an active voice call.',
            });
          }
        }

        const counts = (await manager.query(
          `SELECT sender_id, COUNT(*)::int AS message_count
             FROM chat_messages
            WHERE conversation_id = $1 AND deleted_at IS NULL
            GROUP BY sender_id`,
          [conversationId],
        )) as Array<{ sender_id: string; message_count: number | string }>;
        const countBySender = new Map(
          counts.map((row) => [row.sender_id, Number(row.message_count)]),
        );
        const buyerCount = countBySender.get(conversation.buyer_id) ?? 0;
        const sellerCount = countBySender.get(conversation.seller_id) ?? 0;
        if (
          buyerCount < this.minMessagesPerParticipant ||
          sellerCount < this.minMessagesPerParticipant
        ) {
          throw new BadRequestException({
            code: 'CHAT_CALL_MESSAGE_THRESHOLD_NOT_MET',
            message:
              'Voice calling unlocks after both participants have sent more than 10 messages in this conversation.',
            details: {
              requiredPerParticipant: this.minMessagesPerParticipant,
              buyerMessageCount: buyerCount,
              sellerMessageCount: sellerCount,
            },
          });
        }

        if (staleCall) {
          const expiredRows = this.unwrapUpdatedCalls(
            await manager.query(
              `UPDATE chat_calls
                SET status = 'MISSED', ended_at = now()
              WHERE id = $1
              RETURNING ${CALL_COLUMNS}`,
              [staleCall.id],
            ),
          );
          if (!expiredRows[0]) throw this.callNotFound();
          expiredCall = expiredRows[0];
        }

        const callerId = user.id;
        const calleeId =
          callerId === conversation.buyer_id
            ? conversation.seller_id
            : conversation.buyer_id;
        const timeoutSeconds = this.callTimeoutSeconds();
        const inserted = (await manager.query(
          `INSERT INTO chat_calls (
             id, conversation_id, caller_id, callee_id, status, expires_at
           ) VALUES ($1, $2, $3, $4, 'RINGING', now() + ($5::int * interval '1 second'))
           RETURNING ${CALL_COLUMNS}`,
          [randomUUID(), conversationId, callerId, calleeId, timeoutSeconds],
        )) as CallRow[];
        if (!inserted[0])
          throw new Error('Chat call insert returned no record.');
        return inserted[0];
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'CHAT_CALL_ALREADY_ACTIVE',
          message: 'This conversation already has an active voice call.',
        });
      }
      throw error;
    }

    if (expiredCall) {
      void this.realtime.publish(
        'chat.call.missed',
        {
          conversationId,
          callId: expiredCall.id,
          callerId: expiredCall.caller_id,
        },
        [expiredCall.caller_id, expiredCall.callee_id],
      );
    }
    void this.realtime.publish(
      'chat.call.incoming',
      {
        conversationId,
        callId: call.id,
        callerId: call.caller_id,
        calleeId: call.callee_id,
        expiresAt: this.toIso(call.expires_at),
        mediaType: 'AUDIO',
      },
      [call.callee_id],
    );
    return this.serializeCall(call, user.id);
  }

  async getCall(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
  ) {
    const outcome = await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT ${CALL_COLUMNS}
           FROM chat_calls
          WHERE id = $1 AND conversation_id = $2
          FOR UPDATE`,
        [callId, conversationId],
      )) as CallRow[];
      const call = rows[0];
      if (!call) throw this.callNotFound();
      this.assertCallParticipant(call, user.id);
      if (
        call.status === 'RINGING' &&
        this.toDate(call.expires_at).getTime() <= Date.now()
      ) {
        const updatedRows = this.unwrapUpdatedCalls(
          await manager.query(
            `UPDATE chat_calls
              SET status = 'MISSED', ended_at = now()
            WHERE id = $1
            RETURNING ${CALL_COLUMNS}`,
            [call.id],
          ),
        );
        if (!updatedRows[0]) throw this.callNotFound();
        return { call: updatedRows[0], expired: true };
      }
      return { call, expired: false };
    });
    if (outcome.expired) {
      void this.realtime.publish(
        'chat.call.missed',
        { conversationId, callId, callerId: outcome.call.caller_id },
        [outcome.call.caller_id, outcome.call.callee_id],
      );
    }
    return this.serializeCall(outcome.call, user.id);
  }

  async acceptCall(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
  ) {
    const call = await this.transitionCall(
      user,
      conversationId,
      callId,
      'ACCEPTED',
    );
    void this.realtime.publish(
      'chat.call.accepted',
      {
        conversationId,
        callId,
        acceptedBy: user.id,
        answeredAt: this.toIso(call.answered_at ?? new Date(), 'answered_at'),
      },
      [call.caller_id],
    );
    return this.serializeCall(call, user.id);
  }

  async declineCall(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
  ) {
    const call = await this.transitionCall(
      user,
      conversationId,
      callId,
      'REJECTED',
    );
    void this.realtime.publish(
      'chat.call.declined',
      { conversationId, callId, declinedBy: user.id },
      [call.caller_id],
    );
    return this.serializeCall(call, user.id);
  }

  async cancelCall(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
  ) {
    const call = await this.transitionCall(
      user,
      conversationId,
      callId,
      'CANCELLED',
    );
    void this.realtime.publish(
      'chat.call.cancelled',
      { conversationId, callId, cancelledBy: user.id },
      [call.callee_id],
    );
    return this.serializeCall(call, user.id);
  }

  async endCall(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
  ) {
    const call = await this.transitionCall(
      user,
      conversationId,
      callId,
      'ENDED',
    );
    const recipientId =
      user.id === call.caller_id ? call.callee_id : call.caller_id;
    void this.realtime.publish(
      'chat.call.ended',
      {
        conversationId,
        callId,
        endedBy: user.id,
        endedAt: this.toIso(call.ended_at ?? new Date(), 'ended_at'),
      },
      [recipientId],
    );
    return this.serializeCall(call, user.id);
  }

  async sendSignal(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
    dto: ChatCallSignalDto,
  ) {
    const payloadSize = Buffer.byteLength(JSON.stringify(dto.payload), 'utf8');
    if (
      !Number.isFinite(payloadSize) ||
      payloadSize < 2 ||
      payloadSize > 16 * 1024
    ) {
      throw new BadRequestException({
        code: 'CHAT_CALL_SIGNAL_TOO_LARGE',
        message: 'WebRTC signaling payload must not exceed 16 KB.',
      });
    }
    const signalType = dto.signalType as SignalType;
    await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT ${CALL_COLUMNS}
           FROM chat_calls
          WHERE id = $1 AND conversation_id = $2
          FOR UPDATE`,
        [callId, conversationId],
      )) as CallRow[];
      const call = rows[0];
      if (!call) throw this.callNotFound();
      this.assertCallParticipant(call, user.id);
      if (call.status !== 'ACCEPTED') {
        throw new ConflictException({
          code: 'CHAT_CALL_NOT_ACCEPTED',
          message:
            'WebRTC signaling is only allowed after the other participant accepts the call.',
        });
      }
      if (signalType === 'OFFER' && user.id !== call.caller_id) {
        throw new ForbiddenException({
          code: 'CHAT_CALL_OFFER_CALLER_ONLY',
          message: 'Only the caller may send the initial WebRTC offer.',
        });
      }
      if (signalType === 'ANSWER' && user.id !== call.callee_id) {
        throw new ForbiddenException({
          code: 'CHAT_CALL_ANSWER_CALLEE_ONLY',
          message: 'Only the callee may send the WebRTC answer.',
        });
      }
      const recipientId =
        user.id === call.caller_id ? call.callee_id : call.caller_id;
      // Keep the row lock until the signal has been handed to Gateway, so endCall
      // cannot close the call between the state check and signal publication.
      await this.realtime.publish(
        'chat.call.signal',
        {
          conversationId,
          callId,
          fromUserId: user.id,
          signalType,
          payload: dto.payload,
        },
        [recipientId],
      );
    });
    return { conversationId, callId, signalType, accepted: true };
  }

  async getIceServers(user: ChatAuthenticatedUser, conversationId: string) {
    const rows = (await this.db.query(
      `SELECT id, buyer_id, seller_id FROM chat_conversations WHERE id = $1`,
      [conversationId],
    )) as Array<{ id: string; buyer_id: string; seller_id: string }>;
    const conversation = rows[0];
    if (!conversation) throw this.conversationNotFound();
    if (
      conversation.buyer_id !== user.id &&
      conversation.seller_id !== user.id
    ) {
      throw new ForbiddenException({
        code: 'CHAT_CONVERSATION_FORBIDDEN',
        message: 'You are not a participant in this conversation.',
      });
    }
    const acceptedCalls = (await this.db.query(
      `SELECT id FROM chat_calls
        WHERE conversation_id = $1
          AND status = 'ACCEPTED'
          AND (caller_id = $2 OR callee_id = $2)
        LIMIT 1`,
      [conversationId, user.id],
    )) as Array<{ id: string }>;
    if (!acceptedCalls.length) {
      throw new ConflictException({
        code: 'CHAT_CALL_NOT_ACCEPTED',
        message:
          'ICE server credentials are available only to participants in an accepted call.',
      });
    }

    const configured = this.config.get<string>('CHAT_ICE_SERVERS');
    if (!configured?.trim()) {
      return { iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }] };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(configured);
    } catch {
      throw new ServiceUnavailableException({
        code: 'CHAT_ICE_SERVERS_INVALID',
        message:
          'CHAT_ICE_SERVERS must be a valid JSON array of WebRTC ICE server definitions.',
      });
    }
    if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 10) {
      throw new ServiceUnavailableException({
        code: 'CHAT_ICE_SERVERS_INVALID',
        message:
          'CHAT_ICE_SERVERS must contain between 1 and 10 ICE server definitions.',
      });
    }
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || !('urls' in item)) {
        throw new ServiceUnavailableException({
          code: 'CHAT_ICE_SERVERS_INVALID',
          message: 'Each ICE server requires a urls property.',
        });
      }
      const urls = (item as { urls?: unknown }).urls;
      const values = typeof urls === 'string' ? [urls] : urls;
      if (
        !Array.isArray(values) ||
        values.length < 1 ||
        values.length > 10 ||
        !values.every(
          (url) =>
            typeof url === 'string' && /^(stun|stuns|turn|turns):/i.test(url),
        )
      ) {
        throw new ServiceUnavailableException({
          code: 'CHAT_ICE_SERVERS_INVALID',
          message:
            'ICE server URLs must use stun:, stuns:, turn: or turns: schemes.',
        });
      }
    }
    return { iceServers: parsed };
  }

  private async transitionCall(
    user: ChatAuthenticatedUser,
    conversationId: string,
    callId: string,
    target: 'ACCEPTED' | 'REJECTED' | 'CANCELLED' | 'ENDED',
  ): Promise<CallRow> {
    const outcome = await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT ${CALL_COLUMNS}
           FROM chat_calls
          WHERE id = $1 AND conversation_id = $2
          FOR UPDATE`,
        [callId, conversationId],
      )) as CallRow[];
      const call = rows[0];
      if (!call) throw this.callNotFound();
      this.assertCallParticipant(call, user.id);

      if (
        call.status === 'RINGING' &&
        this.toDate(call.expires_at).getTime() <= Date.now()
      ) {
        const expiredRows = this.unwrapUpdatedCalls(
          await manager.query(
            `UPDATE chat_calls
              SET status = 'MISSED', ended_at = now()
            WHERE id = $1
            RETURNING ${CALL_COLUMNS}`,
            [call.id],
          ),
        );
        if (!expiredRows[0]) throw this.callNotFound();
        return { call: expiredRows[0], expired: true };
      }

      if (target === 'ACCEPTED' || target === 'REJECTED') {
        if (user.id !== call.callee_id) {
          throw new ForbiddenException({
            code: 'CHAT_CALL_CALLEE_ONLY',
            message:
              'Only the invited participant may accept or decline this call.',
          });
        }
        if (call.status !== 'RINGING')
          throw this.invalidCallTransition(call.status, target);
      } else if (target === 'CANCELLED') {
        if (user.id !== call.caller_id) {
          throw new ForbiddenException({
            code: 'CHAT_CALL_CALLER_ONLY',
            message: 'Only the caller may cancel a ringing call.',
          });
        }
        if (call.status !== 'RINGING')
          throw this.invalidCallTransition(call.status, target);
      } else if (call.status !== 'ACCEPTED') {
        throw this.invalidCallTransition(call.status, target);
      }

      const updatedRows = this.unwrapUpdatedCalls(
        await manager.query(
          `UPDATE chat_calls
            SET status = $2::varchar(16),
                answered_at = CASE WHEN $2::varchar(16) = 'ACCEPTED' THEN now() ELSE answered_at END,
                ended_at = CASE WHEN $2::varchar(16) IN ('REJECTED', 'CANCELLED', 'ENDED') THEN now() ELSE ended_at END
          WHERE id = $1
          RETURNING ${CALL_COLUMNS}`,
          [call.id, target],
        ),
      );
      if (!updatedRows[0]) throw this.callNotFound();
      return { call: updatedRows[0], expired: false };
    });

    if (outcome.expired) {
      void this.realtime.publish(
        'chat.call.missed',
        { conversationId, callId, callerId: outcome.call.caller_id },
        [outcome.call.caller_id, outcome.call.callee_id],
      );
      throw new ConflictException({
        code: 'CHAT_CALL_EXPIRED',
        message: 'This incoming call has expired.',
      });
    }
    return outcome.call;
  }

  /**
   * TypeORM's PostgreSQL raw query API returns UPDATE ... RETURNING as
   * [rows, affectedCount], unlike SELECT and INSERT which return rows.
   * Extract the records before serializing/publishing call state so a
   * nested array can never masquerade as a CallRow.
   * Keep compatibility with drivers/mocks which return rows directly.
   */
  private unwrapUpdatedCalls(result: unknown): CallRow[] {
    if (!Array.isArray(result)) return [];
    const rows = Array.isArray(result[0]) ? result[0] : result;
    return rows.filter(
      (row): row is CallRow =>
        typeof row === 'object' &&
        row !== null &&
        !Array.isArray(row) &&
        typeof row.id === 'string' &&
        typeof row.caller_id === 'string' &&
        typeof row.callee_id === 'string',
    );
  }

  private assertParticipant(
    conversation: ConversationRow,
    userId: string,
  ): void {
    if (conversation.buyer_id !== userId && conversation.seller_id !== userId) {
      throw new ForbiddenException({
        code: 'CHAT_CONVERSATION_FORBIDDEN',
        message: 'You are not a participant in this conversation.',
      });
    }
  }

  private assertCallParticipant(call: CallRow, userId: string): void {
    if (call.caller_id !== userId && call.callee_id !== userId) {
      throw new ForbiddenException({
        code: 'CHAT_CALL_FORBIDDEN',
        message: 'You are not a participant in this voice call.',
      });
    }
  }

  private serializeCall(call: CallRow, userId: string) {
    return {
      id: call.id,
      conversationId: call.conversation_id,
      callerId: call.caller_id,
      calleeId: call.callee_id,
      peerId: userId === call.caller_id ? call.callee_id : call.caller_id,
      status: call.status,
      mediaType: 'AUDIO',
      expiresAt: this.toIso(call.expires_at),
      answeredAt: call.answered_at
        ? this.toIso(call.answered_at, 'answered_at')
        : null,
      endedAt: call.ended_at ? this.toIso(call.ended_at, 'ended_at') : null,
      createdAt: this.toIso(call.created_at, 'created_at'),
    };
  }

  /**
   * SQL returns canonical ISO-8601 UTC timestamp strings, independently of the
   * PostgreSQL session timezone and the global pg timestamp parser.
   * Invalid or unrepresentable values must fail with a field name rather than
   * leaking a RangeError from Date.toISOString().
   */
  private toDate(value: Date | string, field = 'expires_at'): Date {
    const parsed = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(parsed.getTime())) {
      this.logger.error(`Invalid chat call database timestamp: ${field}`);
      throw new ServiceUnavailableException({
        code: 'CHAT_CALL_INVALID_TIMESTAMP',
        message: 'Voice call contains an invalid stored timestamp.',
        details: { field },
      });
    }
    return parsed;
  }

  private toIso(value: Date | string, field = 'expires_at'): string {
    return this.toDate(value, field).toISOString();
  }

  private callTimeoutSeconds(): number {
    const configured = Number(
      this.config.get<string>('CHAT_CALL_RING_TIMEOUT_SECONDS') || 60,
    );
    return Number.isInteger(configured) && configured >= 15 && configured <= 180
      ? configured
      : 60;
  }

  private invalidCallTransition(
    status: CallStatus,
    target: CallStatus,
  ): ConflictException {
    return new ConflictException({
      code: 'CHAT_CALL_INVALID_STATE',
      message: `Cannot change a call from ${status} to ${target}.`,
    });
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

  private callNotFound(): NotFoundException {
    return new NotFoundException({
      code: 'CHAT_CALL_NOT_FOUND',
      message: 'Voice call was not found in this conversation.',
    });
  }
}

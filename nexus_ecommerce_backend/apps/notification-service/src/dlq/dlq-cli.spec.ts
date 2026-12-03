import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { EVENT_LOG_MASK } from '../event-log/event-log.constants.js';
import { isEventLogSensitiveField } from '../event-log/event-log-masking.js';

/**
 * Unit tests of the DLQ CLI helpers (NEB-77). The CLI is CommonJS (it runs
 * straight from `tools/` like the other repo tools), so it is loaded through
 * createRequire. No broker and no database are touched here: the commands that
 * need one are covered by apps/notification-service/test/dlq-replay.integration
 * .spec.ts.
 */

const commonJsRequire = createRequire(import.meta.url);

interface FakeAmqpMessage {
  content: Buffer;
  properties: { headers?: Record<string, unknown> };
}

interface DescribedMessage {
  index: number;
  parseable: boolean;
  eventId: string | null;
  eventType: string | null;
  eventVersion: number | null;
  producer: string | null;
  timestamp: string | null;
  traceId: string | null;
  deadLetterReason: string | null;
  retryCount: number;
  replayCount: number;
  bytes: number;
  payload: Record<string, unknown> | null;
}

interface ParsedArgs {
  _: string[];
  limit: number;
  json: boolean;
  yes: boolean;
  queue?: string;
  eventId?: string;
  brokerUrl?: string;
}

interface DlqCli {
  SERVICE: string;
  EXCHANGE_EVENTS: string;
  DLQ_ROUTING_KEY: string;
  RETRY_COUNT_HEADER: string;
  DEAD_LETTER_REASON_HEADER: string;
  REPLAY_HEADER_COUNT: string;
  REPLAY_HEADER_AT: string;
  REPLAY_HEADER_FROM: string;
  REPLAY_HEADER_ORIGINAL_REASON: string;
  REPLAY_HEADER_BY: string;
  REPLAY_ACTOR: string;
  EVENT_DOMAINS: Map<string, string>;
  isSensitiveField(name: string): boolean;
  maskValue(value: unknown): unknown;
  maskBrokerUrl(url: string): string;
  normalizeDlqName(value: string): string;
  serviceDlqQueues(): string[];
  replayHeaders(
    message: FakeAmqpMessage,
    queue: string,
  ): Record<string, unknown>;
  routingKeyFor(envelope: { eventType: string }): string;
  describeMessage(message: FakeAmqpMessage, index: number): DescribedMessage;
  parseArgs(argv: string[]): ParsedArgs;
  UsageError: new (message?: string) => Error;
  NotFoundError: new (message?: string) => Error;
  RefusedError: new (message?: string) => Error;
}

const cli = commonJsRequire('../../../../tools/notification-dlq.cjs') as DlqCli;

function message(
  body: unknown,
  headers: Record<string, unknown> = {},
): FakeAmqpMessage {
  const content =
    typeof body === 'string'
      ? Buffer.from(body, 'utf8')
      : Buffer.from(JSON.stringify(body), 'utf8');
  return { content, properties: { headers } };
}

function envelope(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    eventId: '2b6f0d95-8d3a-4b6e-9b4f-2f4a3c9d8e21',
    eventType: 'OrderPaid',
    eventVersion: 1,
    producer: 'commerce-service',
    timestamp: '2026-11-07T08:00:00.000Z',
    traceId: 'trace-1',
    payload: { orderId: 'ORD-1', amount: '1000' },
    ...overrides,
  };
}

describe('DLQ CLI masking (drift guard against the event-log policy)', () => {
  const SENSITIVE_FIELDS = [
    'password',
    'passwordHash',
    'secret',
    'token',
    'accessToken',
    'refreshToken',
    'resetTokenEncrypted',
    'privateKey',
    'cardNumber',
    'cvv',
    'pin',
    'identityNumberCiphertext',
    'email',
    'recipientEmail',
    'phone',
    'mobile',
    'address',
    'shippingAddress',
    'dateOfBirth',
    'dob',
    'idNumber',
    'identityNumber',
    'nationalId',
    'authorization',
  ];
  const PLAIN_FIELDS = [
    'notificationId',
    'orderId',
    'amount',
    'currency',
    'status',
    'channel',
    'eventType',
  ];

  it('agrees with isEventLogSensitiveField on every sensitive field', () => {
    for (const field of SENSITIVE_FIELDS) {
      expect(cli.isSensitiveField(field), `CLI must mask ${field}`).toBe(true);
      expect(
        isEventLogSensitiveField(field),
        `event-log policy must mask ${field}`,
      ).toBe(true);
    }
  });

  it('agrees with isEventLogSensitiveField on non-sensitive fields', () => {
    for (const field of PLAIN_FIELDS) {
      expect(cli.isSensitiveField(field), `${field} must stay readable`).toBe(
        false,
      );
      expect(isEventLogSensitiveField(field)).toBe(false);
    }
  });

  it('uses the same redaction mask as the event log', () => {
    const masked = cli.maskValue({ email: 'nguyen@example.com' }) as Record<
      string,
      unknown
    >;
    expect(masked.email).toBe(EVENT_LOG_MASK);
  });

  it('masks nested objects and arrays deeply, leaving plain values intact', () => {
    const masked = cli.maskValue({
      orderId: 'ORD-1',
      amount: '1000',
      recipient: { email: 'a@example.com', city: 'Hanoi' },
      devices: [{ token: 'raw-token', platform: 'ANDROID' }],
      empty: null,
    }) as Record<string, unknown>;

    expect(masked.orderId).toBe('ORD-1');
    expect(masked.amount).toBe('1000');
    expect(masked.recipient).toEqual({
      email: EVENT_LOG_MASK,
      city: 'Hanoi',
    });
    expect(masked.devices).toEqual([
      { token: EVENT_LOG_MASK, platform: 'ANDROID' },
    ]);
    expect(masked.empty).toBeNull();
  });

  it('returns primitives untouched instead of wrapping them', () => {
    expect(cli.maskValue('text')).toBe('text');
    expect(cli.maskValue(42)).toBe(42);
    expect(cli.maskValue(null)).toBeNull();
  });

  it('strips credentials from a broker URL and leaves a clean URL alone', () => {
    expect(cli.maskBrokerUrl('amqp://user:pass@localhost:5672')).toBe(
      'amqp://[REDACTED]@localhost:5672',
    );
    expect(cli.maskBrokerUrl('amqp://localhost:5672')).toBe(
      'amqp://localhost:5672',
    );
    // The masked form must not keep any part of the secret.
    expect(cli.maskBrokerUrl('amqp://user:pass@localhost:5672')).not.toContain(
      'pass',
    );
  });
});

describe('DLQ CLI queue naming', () => {
  it('accepts a source queue name and an explicit DLQ name', () => {
    expect(cli.normalizeDlqName('notification-service.events')).toBe(
      'notification-service.events.dlq',
    );
    expect(cli.normalizeDlqName('notification-service.events.dlq')).toBe(
      'notification-service.events.dlq',
    );
    expect(cli.normalizeDlqName('  some.queue  ')).toBe('some.queue.dlq');
  });

  it('lists only this service DLQs', () => {
    const queues = cli.serviceDlqQueues();
    expect(queues).toContain('notification-service.events.dlq');
    expect(queues).toContain('notification-service.event-log.dlq');
    expect(queues.length).toBeGreaterThan(0);
    for (const queue of queues) {
      expect(queue.endsWith('.dlq')).toBe(true);
      expect(queue.startsWith(`${cli.SERVICE}.`)).toBe(true);
    }
    // Another service's DLQ must never be offered by this tool.
    expect(queues).not.toContain('commerce-service.events.dlq');
  });
});

describe('DLQ CLI routing key', () => {
  it('derives the domain from the event definition, never from the producer', () => {
    // identity-service produces UserRegistered but the domain is `user`.
    expect(cli.routingKeyFor({ eventType: 'UserRegistered' })).toBe(
      'user.UserRegistered',
    );
    expect(cli.routingKeyFor({ eventType: 'OrderPaid' })).toBe(
      'commerce.OrderPaid',
    );
    expect(cli.routingKeyFor({ eventType: 'MessageBrokerUnavailable' })).toBe(
      'system.MessageBrokerUnavailable',
    );
    expect(cli.routingKeyFor({ eventType: 'MessageBrokerRecovered' })).toBe(
      'system.MessageBrokerRecovered',
    );
    expect(cli.routingKeyFor({ eventType: 'NotificationSent' })).toBe(
      'notification.NotificationSent',
    );
  });

  it('never builds a key out of a producer name', () => {
    for (const [eventType, domain] of cli.EVENT_DOMAINS) {
      expect(domain).not.toMatch(/-service$/);
      expect(cli.routingKeyFor({ eventType })).toBe(`${domain}.${eventType}`);
    }
    expect(cli.EVENT_DOMAINS.get('UserRegistered')).not.toBe(
      'identity-service',
    );
  });

  it('refuses to guess a routing key for an unknown eventType', () => {
    expect(() => cli.routingKeyFor({ eventType: 'NotARealEvent' })).toThrow(
      cli.RefusedError,
    );
    expect(() => cli.routingKeyFor({ eventType: 'NotARealEvent' })).toThrow(
      /refusing to guess a routing key/,
    );
  });
});

describe('DLQ CLI replay headers', () => {
  it('resets the retry counter and adds replay metadata', () => {
    const original = message(envelope(), {
      [cli.RETRY_COUNT_HEADER]: 3,
      [cli.DEAD_LETTER_REASON_HEADER]: 'EXHAUSTED',
      'x-death': [{ reason: 'rejected', queue: 'notification-service.events' }],
    });

    const headers = cli.replayHeaders(
      original,
      'notification-service.events.dlq',
    );

    expect(headers[cli.RETRY_COUNT_HEADER]).toBeUndefined();
    expect(headers[cli.DEAD_LETTER_REASON_HEADER]).toBeUndefined();
    expect(headers[cli.REPLAY_HEADER_ORIGINAL_REASON]).toBe('EXHAUSTED');
    expect(headers[cli.REPLAY_HEADER_COUNT]).toBe(1);
    expect(headers[cli.REPLAY_HEADER_FROM]).toBe(
      'notification-service.events.dlq',
    );
    expect(headers[cli.REPLAY_HEADER_BY]).toBe(cli.REPLAY_ACTOR);
    expect(headers['x-death']).toEqual([
      { reason: 'rejected', queue: 'notification-service.events' },
    ]);
    // ISO 8601 UTC with a Z suffix, matching the envelope convention.
    expect(headers[cli.REPLAY_HEADER_AT]).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
  });

  it('increments an existing replay count', () => {
    const headers = cli.replayHeaders(
      message(envelope(), { [cli.REPLAY_HEADER_COUNT]: 4 }),
      'q.dlq',
    );
    expect(headers[cli.REPLAY_HEADER_COUNT]).toBe(5);
  });

  it('omits the original-reason header when the message carried none', () => {
    const headers = cli.replayHeaders(message(envelope()), 'q.dlq');
    expect(
      Object.prototype.hasOwnProperty.call(
        headers,
        cli.REPLAY_HEADER_ORIGINAL_REASON,
      ),
    ).toBe(false);
  });

  it('does not mutate the headers of the message being replayed', () => {
    const original = message(envelope(), {
      [cli.RETRY_COUNT_HEADER]: 2,
      [cli.DEAD_LETTER_REASON_HEADER]: 'HANDLER_REJECTED',
    });
    cli.replayHeaders(original, 'q.dlq');
    expect(original.properties.headers).toEqual({
      [cli.RETRY_COUNT_HEADER]: 2,
      [cli.DEAD_LETTER_REASON_HEADER]: 'HANDLER_REJECTED',
    });
  });
});

describe('DLQ CLI describeMessage', () => {
  it('extracts envelope fields and masks the payload', () => {
    const described = cli.describeMessage(
      message(
        envelope({
          eventType: 'UserRegistered',
          producer: 'identity-service',
          payload: {
            userId: 'u-1',
            recipientEmail: 'nguyen@example.com',
            nested: { phone: '0900000000' },
          },
        }),
        {
          [cli.DEAD_LETTER_REASON_HEADER]: 'PARSE_FAILED',
          [cli.RETRY_COUNT_HEADER]: '2',
        },
      ),
      7,
    );

    expect(described.index).toBe(7);
    expect(described.parseable).toBe(true);
    expect(described.eventType).toBe('UserRegistered');
    expect(described.producer).toBe('identity-service');
    expect(described.eventVersion).toBe(1);
    expect(described.traceId).toBe('trace-1');
    expect(described.timestamp).toBe('2026-11-07T08:00:00.000Z');
    expect(described.deadLetterReason).toBe('PARSE_FAILED');
    // A numeric header is accepted as a string too (AMQP long vs string).
    expect(described.retryCount).toBe(2);
    expect(described.replayCount).toBe(0);
    expect(described.payload).toEqual({
      userId: 'u-1',
      recipientEmail: EVENT_LOG_MASK,
      nested: { phone: EVENT_LOG_MASK },
    });
  });

  it('reports the byte size of the raw content', () => {
    const raw = message(envelope());
    expect(cli.describeMessage(raw, 0).bytes).toBe(raw.content.length);
  });

  it('describes unparseable poison without throwing', () => {
    const described = cli.describeMessage(
      message('this is not json', {
        [cli.DEAD_LETTER_REASON_HEADER]: 'PARSE_FAILED',
      }),
      0,
    );
    expect(described.parseable).toBe(false);
    expect(described.eventId).toBeNull();
    expect(described.eventType).toBeNull();
    expect(described.payload).toBeNull();
    expect(described.deadLetterReason).toBe('PARSE_FAILED');
    expect(described.bytes).toBeGreaterThan(0);
  });

  it('treats a JSON scalar as unparseable poison', () => {
    expect(cli.describeMessage(message('42'), 0).parseable).toBe(false);
  });

  it('tolerates missing headers entirely', () => {
    const bare: FakeAmqpMessage = {
      content: Buffer.from(JSON.stringify(envelope()), 'utf8'),
      properties: {},
    };
    const described = cli.describeMessage(bare, 0);
    expect(described.deadLetterReason).toBeNull();
    expect(described.retryCount).toBe(0);
    expect(described.replayCount).toBe(0);
  });
});

describe('DLQ CLI parseArgs', () => {
  it('reads the command, flags and valued options', () => {
    const args = cli.parseArgs([
      'replay',
      '--queue',
      'notification-service.events',
      '--event-id',
      'abc-123',
      '--limit',
      '10',
      '--broker-url',
      'amqp://localhost',
      '--json',
      '--yes',
    ]);
    expect(args._).toEqual(['replay']);
    expect(args.queue).toBe('notification-service.events');
    expect(args.eventId).toBe('abc-123');
    expect(args.limit).toBe(10);
    expect(args.brokerUrl).toBe('amqp://localhost');
    expect(args.json).toBe(true);
    expect(args.yes).toBe(true);
  });

  it('accepts -y as the confirmation shorthand', () => {
    expect(cli.parseArgs(['replay-all', '-y']).yes).toBe(true);
  });

  it('defaults the limit and falls back on a garbage value', () => {
    expect(cli.parseArgs(['list']).limit).toBe(50);
    expect(cli.parseArgs(['list', '--limit', 'abc']).limit).toBe(50);
    expect(cli.parseArgs(['list', '--limit', '0']).limit).toBe(50);
    expect(cli.parseArgs(['list', '--limit', '-3']).limit).toBe(50);
    expect(cli.parseArgs(['list', '--limit', '5']).limit).toBe(5);
  });

  it('defaults json and yes to false so nothing mutates by accident', () => {
    const args = cli.parseArgs(['queues']);
    expect(args.json).toBe(false);
    expect(args.yes).toBe(false);
  });

  it('rejects an unknown option', () => {
    expect(() => cli.parseArgs(['list', '--nope'])).toThrow(cli.UsageError);
    expect(() => cli.parseArgs(['list', '--nope'])).toThrow(
      /unknown option --nope/,
    );
  });
});

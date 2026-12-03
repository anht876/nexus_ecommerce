import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { DeviceTokensService } from '../device-tokens/device-tokens.service.js';
import { DeviceTokenEncryptionError } from '../device-tokens/token-encryption.js';
import type {
  ChannelAdapter,
  ChannelSendRequest,
  ChannelSendResult,
} from './channel-adapter.interface.js';
import { ChannelAdapterRegistry } from './channel-registry.js';
import {
  NotificationDispatchService,
  NotificationNotFoundError,
  maskDeliveryErrorDetail,
  notificationRetryLimit,
} from './dispatch.service.js';

const NOTIFICATION_ID = 'cccccccc-3333-4333-8333-333333333333';
const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const ATTEMPT_ID = 'eeeeeeee-5555-4555-8555-555555555555';

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const SHA_C = 'c'.repeat(64);

interface NotificationRow {
  id: string;
  user_id: string | null;
  type: string;
  channel: string;
  status: string;
  content: string;
  trace_id: string | null;
}

function notificationRow(
  overrides: Partial<NotificationRow> = {},
): NotificationRow {
  return {
    id: NOTIFICATION_ID,
    user_id: USER_ID,
    type: 'AUCTION_ACTIVITY',
    channel: 'PUSH',
    status: 'PENDING',
    title: 'Bạn đã bị vượt giá',
    content: 'You were outbid',
    trace_id: 'trace-1',
    ...overrides,
  };
}

interface FakeState {
  notificationRows: NotificationRow[];
  inFlightAttempts: unknown[];
  maxAttemptNo: number;
  latestDeviceResults: Array<{
    token_sha256: string;
    status: string;
    error_code: string | null;
  }>;
  sentDeviceRows: unknown[];
}

interface FakeDb {
  db: DataSource;
  insertedAttempts: unknown[][];
  insertedDevices: unknown[][];
  attemptUpdates: unknown[][];
  notificationUpdates: unknown[][];
  notificationUpdateSql: string[];
}

function buildDb(state: Partial<FakeState> = {}): FakeDb {
  const full: FakeState = {
    notificationRows: [notificationRow()],
    inFlightAttempts: [],
    maxAttemptNo: 0,
    latestDeviceResults: [],
    sentDeviceRows: [],
    ...state,
  };
  const insertedAttempts: unknown[][] = [];
  const insertedDevices: unknown[][] = [];
  const attemptUpdates: unknown[][] = [];
  const notificationUpdates: unknown[][] = [];
  const notificationUpdateSql: string[] = [];

  const route = async (sql: string, params: unknown[]): Promise<unknown[]> => {
    if (
      /SELECT id, user_id, type, channel, status, title, content, trace_id/.test(
        sql,
      )
    )
      return full.notificationRows;
    if (/SELECT id FROM notifications WHERE id = \$1 FOR UPDATE/.test(sql))
      return [{ id: NOTIFICATION_ID }];
    if (
      /FROM delivery_attempts\s+WHERE notification_id = \$1 AND status = 'PENDING'/.test(
        sql,
      )
    )
      return full.inFlightAttempts;
    if (/MAX\(attempt_no\)/.test(sql)) return [{ max_no: full.maxAttemptNo }];
    if (/DISTINCT ON \(token_sha256\)/.test(sql))
      return full.latestDeviceResults;
    if (/FROM delivery_attempt_devices/.test(sql)) return full.sentDeviceRows;
    if (/INSERT INTO delivery_attempt_devices/.test(sql)) {
      insertedDevices.push(params);
      return [];
    }
    if (/INSERT INTO delivery_attempts/.test(sql)) {
      insertedAttempts.push(params);
      return [{ id: ATTEMPT_ID }];
    }
    if (/UPDATE delivery_attempts/.test(sql)) {
      attemptUpdates.push(params);
      return [];
    }
    if (/UPDATE notifications/.test(sql)) {
      notificationUpdates.push(params);
      notificationUpdateSql.push(sql);
      return [];
    }
    return [];
  };

  const manager = { query: route };
  const db = {
    query: route,
    transaction: async (work: (m: typeof manager) => Promise<unknown>) =>
      work(manager),
  } as unknown as DataSource;
  return {
    db,
    insertedAttempts,
    insertedDevices,
    attemptUpdates,
    notificationUpdates,
    notificationUpdateSql,
  };
}

function buildAdapter(response: ChannelSendResult | Error): {
  adapter: ChannelAdapter;
  requests: ChannelSendRequest[];
} {
  const requests: ChannelSendRequest[] = [];
  const adapter: ChannelAdapter = {
    channel: 'PUSH',
    send: vi.fn(async (request: ChannelSendRequest) => {
      requests.push(request);
      if (response instanceof Error) throw response;
      return response;
    }),
  };
  return { adapter, requests };
}

function buildService(options: {
  fake: FakeDb;
  adapter?: ChannelAdapter | null;
  tokens?: Array<{ id: string; tokenSha256: string; token: string }>;
  listForSendError?: Error;
  retryLimit?: string;
}) {
  const registry = new ChannelAdapterRegistry(
    options.adapter ? [options.adapter] : [],
  );
  const listForSend = vi.fn(async () => {
    if (options.listForSendError) throw options.listForSendError;
    return options.tokens ?? [];
  });
  const deviceTokens = { listForSend } as unknown as DeviceTokensService;
  const config = {
    get: (key: string) =>
      key === 'NOTIFICATION_RETRY_LIMIT' ? options.retryLimit : undefined,
  } as unknown as ConfigService;
  const service = new NotificationDispatchService(
    options.fake.db,
    registry,
    deviceTokens,
    config,
  );
  return { service, listForSend };
}

function deviceResult(
  key: string,
  status: 'SENT' | 'FAILED',
  errorCode: string | null = null,
) {
  return { targetId: key, correlationKey: key, status, errorCode };
}

describe('NotificationDispatchService', () => {
  it('throws NotificationNotFoundError for an unknown id', async () => {
    const fake = buildDb({ notificationRows: [] });
    const { service } = buildService({ fake });
    await expect(service.dispatch(NOTIFICATION_ID)).rejects.toBeInstanceOf(
      NotificationNotFoundError,
    );
  });

  it('skips terminal notifications without creating an attempt', async () => {
    const fake = buildDb({
      notificationRows: [notificationRow({ status: 'FAILED' })],
    });
    const { adapter } = buildAdapter({ deviceResults: [] });
    const { service } = buildService({ fake, adapter });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('SKIPPED_TERMINAL');
    expect(outcome.notificationStatus).toBe('FAILED');
    expect(fake.insertedAttempts).toHaveLength(0);
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('skips while another attempt is still PENDING (in flight)', async () => {
    const fake = buildDb({ inFlightAttempts: [{ id: 'other-attempt' }] });
    const { adapter } = buildAdapter({ deviceResults: [] });
    const { service } = buildService({ fake, adapter });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('SKIPPED_IN_FLIGHT');
    expect(fake.insertedAttempts).toHaveLength(0);
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('claims attempt_no = MAX+1 as PENDING before sending', async () => {
    const fake = buildDb({
      maxAttemptNo: 1,
      // A retry claim requires a transiently failed device from the previous
      // attempt; otherwise dispatch resolves without sending.
      latestDeviceResults: [
        { token_sha256: SHA_A, status: 'FAILED', error_code: 'UNAVAILABLE' },
      ],
    });
    const { adapter, requests } = buildAdapter({
      deviceResults: [deviceResult(SHA_A, 'SENT')],
    });
    const { service } = buildService({
      fake,
      adapter,
      tokens: [{ id: 'd1', tokenSha256: SHA_A, token: 'raw-a' }],
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.attemptNo).toBe(2);
    expect(fake.insertedAttempts).toEqual([
      [NOTIFICATION_ID, 2, 'PUSH'], // status PENDING is a SQL literal
    ]);
    expect(requests[0].targets).toEqual([
      { id: 'd1', correlationKey: SHA_A, value: 'raw-a' },
    ]);
  });

  it('records SENT + sent_at when every device accepted', async () => {
    const fake = buildDb();
    const { adapter } = buildAdapter({
      deviceResults: [deviceResult(SHA_A, 'SENT'), deviceResult(SHA_B, 'SENT')],
    });
    const { service } = buildService({
      fake,
      adapter,
      tokens: [
        { id: 'd1', tokenSha256: SHA_A, token: 'raw-a' },
        { id: 'd2', tokenSha256: SHA_B, token: 'raw-b' },
      ],
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome).toEqual({
      status: 'SENT',
      attemptNo: 1,
      notificationStatus: 'SENT',
      classification: null,
      errorCode: null,
    });
    expect(fake.attemptUpdates[0][0]).toBe('SENT');
    expect(fake.notificationUpdates[0]).toEqual([
      'SENT',
      'SENT',
      NOTIFICATION_ID,
    ]);
    // sent_at is set exactly once (idempotent CASE WHEN guard in SQL).
    expect(fake.notificationUpdateSql[0]).toContain(
      "WHEN $2 = 'SENT' AND sent_at IS NULL THEN now()",
    );
    // One device row per target: 2 rows x 6 columns.
    expect(fake.insertedDevices[0]).toHaveLength(12);
  });

  it('stays PENDING for NEB-77 when a transient failure remains (partial success)', async () => {
    const fake = buildDb();
    const { adapter } = buildAdapter({
      deviceResults: [
        deviceResult(SHA_A, 'SENT'),
        deviceResult(SHA_B, 'FAILED', 'UNAVAILABLE'),
      ],
    });
    const { service } = buildService({
      fake,
      adapter,
      tokens: [
        { id: 'd1', tokenSha256: SHA_A, token: 'raw-a' },
        { id: 'd2', tokenSha256: SHA_B, token: 'raw-b' },
      ],
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('PENDING_RETRY');
    expect(outcome.classification).toBe('transient');
    expect(outcome.errorCode).toBe('UNAVAILABLE');
    expect(fake.attemptUpdates[0][0]).toBe('PARTIAL');
    expect(fake.notificationUpdates[0]).toEqual([
      'PENDING',
      'PENDING',
      NOTIFICATION_ID,
    ]);
    const detail = JSON.parse(String(fake.attemptUpdates[0][2]));
    expect(detail).toEqual({
      targets: 2,
      sent: 1,
      failedTransient: 1,
      failedPermanent: 0,
      errorCodes: ['UNAVAILABLE'],
    });
  });

  it('fails terminally when every device failed permanently', async () => {
    const fake = buildDb();
    const { adapter } = buildAdapter({
      deviceResults: [
        deviceResult(SHA_A, 'FAILED', 'UNREGISTERED'),
        deviceResult(SHA_B, 'FAILED', 'SENDER_ID_MISMATCH'),
      ],
    });
    const { service } = buildService({
      fake,
      adapter,
      tokens: [
        { id: 'd1', tokenSha256: SHA_A, token: 'raw-a' },
        { id: 'd2', tokenSha256: SHA_B, token: 'raw-b' },
      ],
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('FAILED');
    expect(outcome.classification).toBe('permanent');
    expect(fake.attemptUpdates[0][0]).toBe('FAILED');
    expect(fake.notificationUpdates[0]).toEqual([
      'FAILED',
      'FAILED',
      NOTIFICATION_ID,
    ]);
  });

  it('records a permanent aggregate failure when the channel has no adapter (EMAIL before NEB-75)', async () => {
    const fake = buildDb({
      notificationRows: [notificationRow({ channel: 'EMAIL', type: 'ORDER' })],
    });
    const { service } = buildService({ fake, adapter: null });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome).toMatchObject({
      status: 'FAILED',
      errorCode: 'CHANNEL_ADAPTER_NOT_REGISTERED',
      classification: 'permanent',
      notificationStatus: 'FAILED',
    });
    expect(JSON.parse(String(fake.attemptUpdates[0][2]))).toEqual({
      error: 'CHANNEL_ADAPTER_NOT_REGISTERED',
    });
    expect(fake.insertedDevices).toHaveLength(0);
  });

  it('records PUSH_NO_DEVICES as permanent when the user has no devices', async () => {
    const fake = buildDb();
    const { adapter } = buildAdapter({
      deviceResults: [],
      errorCode: 'PUSH_NO_DEVICES',
    });
    const { service } = buildService({ fake, adapter, tokens: [] });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('FAILED');
    expect(outcome.errorCode).toBe('PUSH_NO_DEVICES');
    expect(outcome.classification).toBe('permanent');
    expect(fake.notificationUpdates[0]).toEqual([
      'FAILED',
      'FAILED',
      NOTIFICATION_ID,
    ]);
  });

  it('treats encryption misconfiguration as a permanent aggregate failure', async () => {
    const fake = buildDb();
    const { adapter } = buildAdapter({ deviceResults: [] });
    const { service } = buildService({
      fake,
      adapter,
      listForSendError: new DeviceTokenEncryptionError(
        'DEVICE_TOKEN_ENCRYPTION_NOT_CONFIGURED',
        'key missing',
      ),
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome).toMatchObject({
      status: 'FAILED',
      errorCode: 'TOKEN_DECRYPTION_NOT_CONFIGURED',
      classification: 'permanent',
    });
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('keeps the notification retryable when the adapter throws, with a masked detail', async () => {
    const fake = buildDb();
    const { adapter } = buildAdapter(
      new Error(`send failed for ${SHA_A} and raw payload`),
    );
    const { service } = buildService({
      fake,
      adapter,
      tokens: [{ id: 'd1', tokenSha256: SHA_A, token: 'raw-a' }],
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('PENDING_RETRY');
    expect(outcome.classification).toBe('transient');
    expect(outcome.errorCode).toBe('ADAPTER_ERROR');
    const detail = String(fake.attemptUpdates[0][2]);
    expect(detail).toContain('ADAPTER_ERROR');
    expect(detail).toContain('[REDACTED]');
    expect(detail).not.toContain(SHA_A);
  });

  describe('retry target selection', () => {
    it('retries ONLY devices whose latest result failed transiently', async () => {
      const fake = buildDb({
        maxAttemptNo: 1,
        latestDeviceResults: [
          { token_sha256: SHA_A, status: 'FAILED', error_code: 'UNAVAILABLE' },
          { token_sha256: SHA_B, status: 'SENT', error_code: null },
          { token_sha256: SHA_C, status: 'FAILED', error_code: 'UNREGISTERED' },
        ],
      });
      const { adapter, requests } = buildAdapter({
        deviceResults: [deviceResult(SHA_A, 'SENT')],
      });
      const { service, listForSend } = buildService({
        fake,
        adapter,
        tokens: [{ id: 'd1', tokenSha256: SHA_A, token: 'raw-a' }],
      });

      const outcome = await service.dispatch(NOTIFICATION_ID);

      // The sha set handed to listForSend contains ONLY the transient device.
      const onlySha256 = listForSend.mock.calls[0][1] as ReadonlySet<string>;
      expect([...onlySha256]).toEqual([SHA_A]);
      expect(requests[0].targets).toHaveLength(1);
      expect(outcome.status).toBe('SENT');
      expect(fake.notificationUpdates[0]).toEqual([
        'SENT',
        'SENT',
        NOTIFICATION_ID,
      ]);
    });

    it('uses the LATEST result per device (a later SENT clears an older failure)', async () => {
      const fake = buildDb({
        maxAttemptNo: 2,
        latestDeviceResults: [
          { token_sha256: SHA_A, status: 'SENT', error_code: null },
        ],
        sentDeviceRows: [{ '?column?': 1 }],
      });
      const { adapter } = buildAdapter({ deviceResults: [] });
      const { service } = buildService({ fake, adapter, tokens: [] });

      const outcome = await service.dispatch(NOTIFICATION_ID);

      expect(outcome.status).toBe('RESOLVED_WITHOUT_SEND');
      expect(outcome.notificationStatus).toBe('SENT');
      expect(fake.insertedAttempts).toHaveLength(0);
      expect(adapter.send).not.toHaveBeenCalled();
    });

    it('trims bpchar padding when matching stored hashes', async () => {
      const fake = buildDb({
        maxAttemptNo: 1,
        // char(64) values come back blank-padded from PostgreSQL.
        latestDeviceResults: [
          {
            token_sha256: `${SHA_A}  `,
            status: 'FAILED',
            error_code: 'INTERNAL',
          },
        ],
      });
      const { adapter } = buildAdapter({
        deviceResults: [deviceResult(SHA_A, 'SENT')],
      });
      const { service, listForSend } = buildService({
        fake,
        adapter,
        tokens: [{ id: 'd1', tokenSha256: SHA_A, token: 'raw-a' }],
      });

      await service.dispatch(NOTIFICATION_ID);

      const onlySha256 = listForSend.mock.calls[0][1] as ReadonlySet<string>;
      expect([...onlySha256]).toEqual([SHA_A]);
    });

    it('resolves FAILED without an attempt when nothing retryable remains and nothing was ever sent', async () => {
      const fake = buildDb({
        maxAttemptNo: 1,
        latestDeviceResults: [
          { token_sha256: SHA_A, status: 'FAILED', error_code: 'UNREGISTERED' },
        ],
        sentDeviceRows: [],
      });
      const { adapter } = buildAdapter({ deviceResults: [] });
      const { service } = buildService({ fake, adapter, tokens: [] });

      const outcome = await service.dispatch(NOTIFICATION_ID);

      expect(outcome.status).toBe('RESOLVED_WITHOUT_SEND');
      expect(outcome.notificationStatus).toBe('FAILED');
      expect(outcome.classification).toBe('permanent');
      expect(fake.insertedAttempts).toHaveLength(0);
      expect(fake.notificationUpdates[0]).toEqual([
        'FAILED',
        'FAILED',
        NOTIFICATION_ID,
      ]);
    });

    it('marks SENT from history when the last transient device vanished before the retry send', async () => {
      // claim computes a non-empty retryable set, but the token row was
      // deleted in the meantime -> adapter sees no targets -> PUSH_NO_DEVICES
      // aggregate; history shows a device that already received it -> SENT.
      const fake = buildDb({
        maxAttemptNo: 1,
        latestDeviceResults: [
          { token_sha256: SHA_A, status: 'FAILED', error_code: 'UNAVAILABLE' },
        ],
        sentDeviceRows: [{ '?column?': 1 }],
      });
      const { adapter } = buildAdapter({
        deviceResults: [],
        errorCode: 'PUSH_NO_DEVICES',
      });
      const { service } = buildService({ fake, adapter, tokens: [] });

      const outcome = await service.dispatch(NOTIFICATION_ID);

      expect(outcome.status).toBe('SENT');
      expect(outcome.errorCode).toBe('PUSH_NO_DEVICES');
      expect(fake.notificationUpdates[0]).toEqual([
        'SENT',
        'SENT',
        NOTIFICATION_ID,
      ]);
    });
  });
});

describe('retry cap (NOTIFICATION_RETRY_LIMIT, NEB-75)', () => {
  it('refuses the send beyond the limit, records a RETRY_LIMIT_EXCEEDED marker and fails the notification', async () => {
    // 3 attempts already used (default limit 3): attemptNo would be 4.
    const fake = buildDb({ maxAttemptNo: 3 });
    const { adapter } = buildAdapter({ deviceResults: [] });
    const { service } = buildService({ fake, adapter, tokens: [] });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('RETRY_LIMIT_EXCEEDED');
    expect(outcome.attemptNo).toBe(4);
    expect(outcome.notificationStatus).toBe('FAILED');
    expect(outcome.classification).toBe('permanent');
    expect(outcome.errorCode).toBe('RETRY_LIMIT_EXCEEDED');
    expect(adapter.send).not.toHaveBeenCalled();
    // Marker attempt row inserted with FAILED + RETRY_LIMIT_EXCEEDED.
    expect(fake.insertedAttempts).toHaveLength(1);
    expect(fake.insertedAttempts[0][1]).toBe(4);
    expect(fake.insertedAttempts[0][3]).toContain('RETRY_LIMIT_EXCEEDED');
    expect(fake.notificationUpdates[0]).toEqual([
      'FAILED',
      'FAILED',
      NOTIFICATION_ID,
    ]);
  });

  it('honors a custom NOTIFICATION_RETRY_LIMIT from env', async () => {
    const fake = buildDb({ maxAttemptNo: 1 });
    const { adapter } = buildAdapter({ deviceResults: [] });
    const { service } = buildService({ fake, adapter, retryLimit: '1' });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('RETRY_LIMIT_EXCEEDED');
    expect(adapter.send).not.toHaveBeenCalled();
  });

  it('still sends when attemptNo equals the limit', async () => {
    // 2 attempts used, limit 3: attemptNo 3 is the LAST allowed send.
    const fake = buildDb({
      maxAttemptNo: 2,
      latestDeviceResults: [
        { token_sha256: SHA_A, status: 'FAILED', error_code: 'UNAVAILABLE' },
      ],
    });
    const { adapter } = buildAdapter({
      deviceResults: [deviceResult(SHA_A, 'SENT')],
    });
    const { service } = buildService({
      fake,
      adapter,
      tokens: [{ id: 'dev-1', tokenSha256: SHA_A, token: 'tok' }],
    });

    const outcome = await service.dispatch(NOTIFICATION_ID);

    expect(outcome.status).toBe('SENT');
    expect(adapter.send).toHaveBeenCalledTimes(1);
  });
});

describe('notificationRetryLimit', () => {
  const configWith = (value?: string) =>
    ({
      get: (key: string) =>
        key === 'NOTIFICATION_RETRY_LIMIT' ? value : undefined,
    }) as unknown as ConfigService;

  it('defaults to 3 when unset, empty or invalid', () => {
    expect(notificationRetryLimit(configWith(undefined))).toBe(3);
    expect(notificationRetryLimit(configWith(''))).toBe(3);
    expect(notificationRetryLimit(configWith('abc'))).toBe(3);
    expect(notificationRetryLimit(configWith('0'))).toBe(3);
    expect(notificationRetryLimit(configWith('-2'))).toBe(3);
  });

  it('accepts a positive integer', () => {
    expect(notificationRetryLimit(configWith('5'))).toBe(5);
    expect(notificationRetryLimit(configWith('1'))).toBe(1);
  });
});

describe('terminal webhook statuses (NEB-75)', () => {
  it.each(['DELIVERED', 'BOUNCED'])(
    'skips %s notifications as terminal without a new attempt',
    async (status) => {
      const fake = buildDb({
        notificationRows: [notificationRow({ status })],
      });
      const { adapter } = buildAdapter({ deviceResults: [] });
      const { service } = buildService({ fake, adapter });

      const outcome = await service.dispatch(NOTIFICATION_ID);

      expect(outcome.status).toBe('SKIPPED_TERMINAL');
      expect(outcome.notificationStatus).toBe(status);
      expect(fake.insertedAttempts).toHaveLength(0);
      expect(adapter.send).not.toHaveBeenCalled();
    },
  );
});

describe('maskDeliveryErrorDetail', () => {
  it('scrubs long token-like runs', () => {
    const masked = maskDeliveryErrorDetail(`failed for ${SHA_A} ok`);
    expect(masked).not.toContain(SHA_A);
    expect(masked).toContain('[REDACTED]');
    expect(masked).toContain('failed for');
  });

  it('caps the stored length', () => {
    expect(maskDeliveryErrorDetail('x'.repeat(39) + ' short')).toHaveLength(45);
    expect(maskDeliveryErrorDetail('word '.repeat(300))).toHaveLength(500);
    expect(maskDeliveryErrorDetail('y'.repeat(2000))).toBe('[REDACTED]');
  });
});

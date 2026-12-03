import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { RabbitMQPublisher } from '@nexus/rabbitmq';
import { IdentityOutboxRelayService } from './identity-outbox-relay.service.js';

// Keep this unit test independent of the RabbitMQ module barrel.
// The service only requires an injectable publisher token; publishing is mocked below.
vi.mock('@nexus/rabbitmq', () => ({
  RabbitMQPublisher: class RabbitMQPublisher {},
}));

const userId = '10000000-0000-4000-8000-000000000001';
const rows = [
  {
    id: '20000000-0000-4000-8000-000000000001',
    event_id: 'ReputationScoreUpdated',
    aggregate_id: userId,
    payload: { userId, score: 55, trustLevel: 'STANDARD' },
    occurred_at: '2026-11-12T00:00:00.000Z',
    attempts: 0,
  },
  {
    id: '20000000-0000-4000-8000-000000000002',
    event_id: 'TrustLevelChanged',
    aggregate_id: userId,
    payload: {
      userId,
      previousTrustLevel: 'NEW',
      trustLevel: 'STANDARD',
      score: 55,
    },
    occurred_at: '2026-11-12T00:00:01.000Z',
    attempts: 0,
  },
];

describe('IdentityOutboxRelayService', () => {
  it('publishes valid event envelopes and isolates a failed row from the batch', async () => {
    let candidateIndex = 0;
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('FOR UPDATE SKIP LOCKED'))
        return [rows[candidateIndex++]];
      return [];
    });
    const dbQueryMock = vi.fn(async () => rows);
    const db = {
      query: dbQueryMock,
      transaction: vi.fn(
        async (run: (manager: { query: typeof managerQuery }) => unknown) =>
          run({ query: managerQuery }),
      ),
    } as unknown as DataSource;
    const publishMock = vi
      .fn<RabbitMQPublisher['publish']>()
      .mockRejectedValueOnce(new Error('broker unavailable'))
      .mockResolvedValueOnce(undefined);
    const publisher = { publish: publishMock } as unknown as RabbitMQPublisher;
    const config = {
      get: vi.fn((key: string) =>
        key === 'RABBITMQ_EXCHANGE' ? 'nexus.events' : undefined,
      ),
    } as unknown as ConfigService;
    const service = new IdentityOutboxRelayService(db, publisher, config);

    await expect(service.relayBatch()).resolves.toEqual({
      processed: 2,
      succeeded: 1,
      failed: 1,
    });
    expect(publishMock).toHaveBeenCalledTimes(2);
    expect(dbQueryMock).toHaveBeenCalledWith(
      expect.stringContaining('attempts=attempts+1'),
      [rows[0].id, 'Error'],
    );
    const call = publishMock.mock.calls[1];
    expect(call[0]).toBe('nexus.events');
    expect(call[1]).toBe('user.TrustLevelChanged');
    expect(JSON.parse((call[2] as Buffer).toString('utf8'))).toMatchObject({
      eventId: rows[1].id,
      eventType: 'TrustLevelChanged',
      eventVersion: 1,
      producer: 'identity-service',
      timestamp: rows[1].occurred_at,
      payload: rows[1].payload,
    });
  });

  it('publishes only scoped system policy updates on the system routing domain', async () => {
    const configRow = {
      id: '20000000-0000-4000-8000-000000000003',
      event_id: 'SystemConfigUpdated',
      aggregate_id: 'MIN_REPUTATION_TO_BID',
      payload: {
        key: 'MIN_REPUTATION_TO_BID',
        configValue: 45,
        updatedBy: '10000000-0000-4000-8000-000000000002',
      },
      occurred_at: '2026-11-12T00:00:02.000Z',
      attempts: 0,
    };
    const managerQuery = vi.fn(async (sql: string) =>
      sql.includes('FOR UPDATE SKIP LOCKED') ? [configRow] : [],
    );
    const dbQueryMock = vi.fn(async () => [configRow]);
    const db = {
      query: dbQueryMock,
      transaction: vi.fn(
        async (run: (manager: { query: typeof managerQuery }) => unknown) =>
          run({ query: managerQuery }),
      ),
    } as unknown as DataSource;
    const publishMock = vi
      .fn<RabbitMQPublisher['publish']>()
      .mockResolvedValue(undefined);
    const publisher = { publish: publishMock } as unknown as RabbitMQPublisher;
    const config = {
      get: vi.fn(() => undefined),
    } as unknown as ConfigService;
    const service = new IdentityOutboxRelayService(db, publisher, config);

    await expect(service.relayBatch()).resolves.toMatchObject({ succeeded: 1 });
    expect(dbQueryMock.mock.calls[0][1]).toEqual([
      10,
      expect.arrayContaining(['SystemConfigUpdated']),
      [
        'FEATURE_REPUTATION_ENFORCEMENT',
        'MIN_REPUTATION_TO_BID',
        'MIN_REPUTATION_TO_SELL',
      ],
      50,
    ]);
    expect(publishMock.mock.calls[0][1]).toBe('system.SystemConfigUpdated');
  });
});

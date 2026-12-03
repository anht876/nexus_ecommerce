import { describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { NotificationRetryService } from './notification-retry.service.js';
import { STALE_ATTEMPT_ERROR_CODE } from './retry.constants.js';

function build(query: ReturnType<typeof vi.fn>) {
  const db = { query } as unknown as DataSource;
  return { service: new NotificationRetryService(db), query };
}

describe('NotificationRetryService.selectCandidates', () => {
  it('selects PENDING notifications with no attempt in flight, oldest first', async () => {
    const query = vi.fn(async () => [
      {
        id: 'n-1',
        attempt_count: 1,
        last_activity_at: new Date('2026-11-07T08:00:00.000Z'),
        channel: 'PUSH',
        type: 'AUCTION',
      },
    ]);
    const { service } = build(query);

    const candidates = await service.selectCandidates({
      minIdleMs: 60000,
      limit: 25,
    });

    expect(candidates).toEqual([
      {
        id: 'n-1',
        attemptCount: 1,
        lastActivityAt: new Date('2026-11-07T08:00:00.000Z'),
        channel: 'PUSH',
        type: 'AUCTION',
      },
    ]);

    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([60000, 25]);
    // Only notifications that still have transient failures are eligible:
    // dispatch marks permanent outcomes FAILED, so PENDING is the retry set.
    expect(sql).toContain(`n.status = 'PENDING'`);
    // A notification with an attempt in flight must never be picked up.
    expect(sql).toContain(`BOOL_OR(status = 'PENDING')`);
    expect(sql).toContain(`COALESCE(a.in_flight, false) = false`);
    // The cap stays dispatch's job; the scheduler must not lock rows across the
    // provider HTTP call, which is why there is no FOR UPDATE here.
    expect(sql).not.toContain('FOR UPDATE');
    expect(sql).toContain('ORDER BY');
  });

  it('never passes a negative idle window', async () => {
    const query = vi.fn(async () => []);
    const { service } = build(query);
    await service.selectCandidates({ minIdleMs: -5, limit: 1 });
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe(0);
  });
});

describe('NotificationRetryService.reclaimStaleAttempts', () => {
  it('finalizes stale in-flight attempts with a masked detail and counts them', async () => {
    const query = vi.fn(async () => [[{ id: 'a-1' }, { id: 'a-2' }], 2]);
    const { service } = build(query);

    const affected = await service.reclaimStaleAttempts(300000);

    expect(affected).toBe(2);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe(300000);
    expect(params[1]).toBe(STALE_ATTEMPT_ERROR_CODE);
    // The attempt keeps counting towards NOTIFICATION_RETRY_LIMIT: only its
    // status changes, never its attempt_no.
    expect(sql).not.toContain('attempt_no');
    expect(sql).toContain(`SET status = 'FAILED'`);
    expect(sql).toContain('RETURNING id');

    const detail = JSON.parse(params[2] as string) as Record<string, unknown>;
    expect(detail.reason).toBe(STALE_ATTEMPT_ERROR_CODE);
    expect(String(detail.reclaimedAt).endsWith('Z')).toBe(true);
    // Masked: no provider message, no token, no recipient.
    expect(Object.keys(detail).sort()).toEqual(['reason', 'reclaimedAt']);
  });

  it('reports zero when nothing was stale', async () => {
    const query = vi.fn(async () => [[], 0]);
    const { service } = build(query);
    await expect(service.reclaimStaleAttempts(300000)).resolves.toBe(0);
  });
});

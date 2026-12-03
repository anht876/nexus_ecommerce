import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { NotificationHistoryQueryDto } from './notification-history-query.dto.js';

async function validateQuery(raw: Record<string, unknown>) {
  const dto = plainToInstance(NotificationHistoryQueryDto, raw);
  return { dto, errors: await validate(dto) };
}

describe('NotificationHistoryQueryDto', () => {
  it('accepts an empty query (all defaults)', async () => {
    const { errors } = await validateQuery({});
    expect(errors).toHaveLength(0);
  });

  it('accepts a full valid query and transforms page/limit to numbers', async () => {
    const { dto, errors } = await validateQuery({
      type: 'AUCTION_WON',
      channel: 'PUSH',
      status: 'SENT',
      unreadOnly: 'true',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T23:59:59.999Z',
      page: '2',
      limit: '50',
    });
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(50);
    expect(dto.unreadOnly).toBe('true');
  });

  it('rejects an unknown type, channel and status', async () => {
    const { errors } = await validateQuery({
      type: 'MARKETING',
      channel: 'SMS',
      status: 'READ',
    });
    expect(errors.map((e) => e.property).sort()).toEqual([
      'channel',
      'status',
      'type',
    ]);
  });

  it('rejects unreadOnly values outside the true/false enum', async () => {
    const { errors } = await validateQuery({ unreadOnly: 'yes' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('unreadOnly');
  });

  it('rejects page < 1, limit > 100 and non-ISO dates', async () => {
    const { errors } = await validateQuery({
      page: '0',
      limit: '500',
      from: 'yesterday',
    });
    expect(errors.map((e) => e.property).sort()).toEqual([
      'from',
      'limit',
      'page',
    ]);
  });
});

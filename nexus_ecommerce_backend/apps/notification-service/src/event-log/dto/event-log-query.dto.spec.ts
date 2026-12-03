import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { EventLogQueryDto } from './event-log-query.dto.js';

async function validateQuery(raw: Record<string, unknown>) {
  const dto = plainToInstance(EventLogQueryDto, raw);
  return { dto, errors: await validate(dto) };
}

describe('EventLogQueryDto', () => {
  it('accepts an empty query (all defaults)', async () => {
    const { errors } = await validateQuery({});
    expect(errors).toHaveLength(0);
  });

  it('accepts a full valid query and transforms page/limit to numbers', async () => {
    const { dto, errors } = await validateQuery({
      search: 'OrderPaid',
      eventType: 'OrderPaid',
      action: 'RECEIVE',
      traceId: 'trace-1',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T23:59:59.999Z',
      sortBy: 'createdAt',
      sortOrder: 'DESC',
      page: '2',
      limit: '50',
    });
    expect(errors).toHaveLength(0);
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(50);
  });

  it('rejects an unknown action', async () => {
    const { errors } = await validateQuery({ action: 'DELETE' });
    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('action');
  });

  it('rejects an unknown sort field and direction', async () => {
    const { errors } = await validateQuery({
      sortBy: 'message',
      sortOrder: 'SIDEWAYS',
    });
    expect(errors.map((e) => e.property).sort()).toEqual([
      'sortBy',
      'sortOrder',
    ]);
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

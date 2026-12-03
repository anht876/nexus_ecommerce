import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { CommerceHealthController } from './commerce-health.controller.js';

describe('CommerceHealthController', () => {
  it('reports database health when the query succeeds', async () => {
    const query = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const db = { query } as unknown as DataSource;
    const controller = new CommerceHealthController(db);

    await expect(controller.getHealth()).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('returns a service-unavailable error when the database query fails', async () => {
    const query = vi.fn().mockRejectedValue(new Error('connection refused'));
    const db = { query } as unknown as DataSource;
    const controller = new CommerceHealthController(db);

    await expect(controller.getHealth()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

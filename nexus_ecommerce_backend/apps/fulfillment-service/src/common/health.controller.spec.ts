import { describe, it, expect, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { HealthController } from './health.controller.js';
import { WarehouseEntity } from '../database/entities/fulfillment.entities.js';

interface DbOptions {
  dbFails?: boolean;
  warehousePresent?: boolean;
  schemaMissing?: boolean;
}

function makeDb(opts: DbOptions = {}): DataSource {
  const qb = {
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    getRawOne: vi.fn(async () => {
      if (opts.dbFails) throw new Error('DB connection failed');
      return { ok: 1 };
    }),
  };

  const repo = {
    createQueryBuilder: vi.fn().mockReturnValue(qb),
    findOne: vi.fn(async () => {
      if (opts.schemaMissing) {
        throw Object.assign(
          new Error('relation "fulfillment.warehouses" does not exist'),
          { code: '42P01' },
        );
      }
      if (opts.warehousePresent === false) return null;
      return { id: 'wh-001', code: 'WH_001' };
    }),
  };

  const getRepository = vi.fn().mockReturnValue(repo);
  return { getRepository, repo, qb } as unknown as DataSource;
}

describe('HealthController — FUL-01', () => {
  async function build(db: DataSource) {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: DataSource, useValue: db }],
    }).compile();
    return module.get(HealthController);
  }

  describe('live()', () => {
    it('returns ok without touching the database', async () => {
      const db = makeDb();
      const controller = await build(db);
      const result = controller.live();
      expect(result).toMatchObject({
        status: 'ok',
        service: 'fulfillment-service',
      });
      expect(vi.mocked(db.getRepository)).not.toHaveBeenCalled();
    });
  });

  describe('ready()', () => {
    it('returns ready when DB and default warehouse are present', async () => {
      const controller = await build(makeDb({ warehousePresent: true }));
      const result = await controller.ready();
      expect(result.status).toBe('ready');
      expect(result.checks).toEqual({
        fulfillmentDatabase: 'UP',
        defaultWarehouse: 'PRESENT',
      });
      expect(result.defaultWarehouse).toEqual({ id: 'wh-001', code: 'WH_001' });
    });

    it('returns 503 FULFILLMENT_DEFAULT_WAREHOUSE_MISSING when seed did not run', async () => {
      const controller = await build(makeDb({ warehousePresent: false }));
      try {
        await controller.ready();
        expect.fail('ready() should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ServiceUnavailableException);
        expect((err as { response: { code: string } }).response.code).toBe(
          'FULFILLMENT_DEFAULT_WAREHOUSE_MISSING',
        );
      }
    });

    it('returns 503 FULFILLMENT_SCHEMA_MISSING when warehouses table is absent (42P01)', async () => {
      const controller = await build(makeDb({ schemaMissing: true }));
      try {
        await controller.ready();
        expect.fail('ready() should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ServiceUnavailableException);
        expect((err as { response: { code: string } }).response.code).toBe(
          'FULFILLMENT_SCHEMA_MISSING',
        );
      }
    });

    it('propagates a generic DB connection failure so NestJS returns 500', async () => {
      const controller = await build(makeDb({ dbFails: true }));
      await expect(controller.ready()).rejects.toThrow('DB connection failed');
    });
  });
});

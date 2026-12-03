import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { HealthController } from './health.controller.js';
import { CatalogConfigEntity } from '../database/entities/catalog-config.entity.js';

function makeDb(shouldFail = false) {
  const getRawOne = shouldFail
    ? vi.fn().mockRejectedValue(new Error('DB connection failed'))
    : vi.fn().mockResolvedValue({ ok: 1 });
  const qb = {
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    getRawOne,
  };
  const getRepository = vi.fn().mockReturnValue({
    createQueryBuilder: vi.fn().mockReturnValue(qb),
  });
  return { getRepository, _qb: qb } as unknown as DataSource;
}

describe('HealthController', () => {
  let controller: HealthController;
  let db: DataSource;

  describe('when database is reachable', () => {
    beforeEach(async () => {
      db = makeDb(false);
      const module: TestingModule = await Test.createTestingModule({
        controllers: [HealthController],
        providers: [{ provide: DataSource, useValue: db }],
      }).compile();
      controller = module.get(HealthController);
    });

    it('live() returns status=ok without touching the database', () => {
      const result = controller.live();
      expect(result.status).toBe('ok');
      expect(result.service).toBe('catalog-service');
      expect(vi.mocked(db.getRepository)).not.toHaveBeenCalled();
    });

    it('ready() returns status=ready with catalogDatabase=UP', async () => {
      const result = await controller.ready();
      expect(result.status).toBe('ready');
      expect(result.checks.catalogDatabase).toBe('UP');
      expect(result.checkedAt).toBeDefined();
      expect(vi.mocked(db.getRepository)).toHaveBeenCalledWith(
        CatalogConfigEntity,
      );
    });
  });

  describe('when database is unreachable', () => {
    beforeEach(async () => {
      db = makeDb(true);
      const module: TestingModule = await Test.createTestingModule({
        controllers: [HealthController],
        providers: [{ provide: DataSource, useValue: db }],
      }).compile();
      controller = module.get(HealthController);
    });

    it('ready() propagates the database error (let NestJS return 500)', async () => {
      await expect(controller.ready()).rejects.toThrow('DB connection failed');
    });

    it('live() still responds even if database is down', () => {
      expect(() => controller.live()).not.toThrow();
      expect(controller.live().status).toBe('ok');
    });
  });
});

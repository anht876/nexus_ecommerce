import {
  Global,
  Module,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

import { SystemModule } from '../src/common/system.module.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';

function makeMockDataSource(): DataSource {
  const query = vi.fn(async (sql: string) => {
    if (sql.trim() === 'SELECT 1') return [{ '?column?': 1 }];
    if (sql.includes('fulfillment.warehouses')) {
      return [{ id: 'wh-001', code: 'WH_001' }];
    }
    return [];
  });
  return { query } as unknown as DataSource;
}

const mockDataSource = makeMockDataSource();

@Global()
@Module({
  providers: [{ provide: DataSource, useValue: mockDataSource }],
  exports: [DataSource],
})
class TestInfraModule {}

describe('Fulfillment Service (e2e) — FUL-01 skeleton', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [TestInfraModule, SystemModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalInterceptors(new ApiResponseInterceptor());
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /api/v1/health/live returns ok', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200);
    expect(res.body).toMatchObject({
      data: { status: 'ok', service: 'fulfillment-service' },
      error: null,
    });
    expect(res.body.meta).toHaveProperty('requestId');
  });

  it('GET /api/v1/health/ready reports database + default warehouse', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200);
    expect(res.body.data.status).toBe('ready');
    expect(res.body.data.checks).toEqual({
      fulfillmentDatabase: 'UP',
      defaultWarehouse: 'PRESENT',
    });
    expect(res.body.data.defaultWarehouse).toEqual({
      id: 'wh-001',
      code: 'WH_001',
    });
    expect(res.body.error).toBeNull();
  });

  it('routes outside /api/v1 are not served', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(404);
  });
});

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

import { CategoriesModule } from '../src/categories/categories.module.js';
import { ProductsModule } from '../src/products/products.module.js';
import { SkusModule } from '../src/skus/skus.module.js';
import { SystemModule } from '../src/common/system.module.js';
import { JwtAuthGuard } from '../src/common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../src/common/privilege.guard.js';
import { ApiExceptionFilter } from '../src/common/api-exception.filter.js';
import { ApiResponseInterceptor } from '../src/common/api-response.interceptor.js';

const alwaysAllow = { canActivate: () => true };

function makeMockDataSource(): DataSource {
  const query = vi.fn().mockResolvedValue([{ total: 0 }]);
  return {
    query,
    transaction: vi.fn(
      async (cb: (m: { query: typeof query }) => Promise<unknown>) =>
        cb({ query }),
    ),
    manager: { query },
    destroy: vi.fn().mockResolvedValue(undefined),
    isInitialized: false,
  } as unknown as DataSource;
}

const mockDataSource = makeMockDataSource();

@Global()
@Module({
  providers: [
    { provide: DataSource, useValue: mockDataSource },
    { provide: JwtAuthGuard, useValue: alwaysAllow },
    { provide: PrivilegeGuard, useValue: alwaysAllow },
  ],
  exports: [DataSource, JwtAuthGuard, PrivilegeGuard],
})
class TestInfraModule {}

describe('Catalog Service (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        TestInfraModule,
        CategoriesModule,
        ProductsModule,
        SkusModule,
        SystemModule,
      ],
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

  describe('GET /api/v1/health/live', () => {
    it('returns status ok without querying the database', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health/live')
        .expect(200);

      expect(res.body).toMatchObject({
        data: { status: 'ok', service: 'catalog-service' },
        error: null,
      });
      expect(res.body.meta).toHaveProperty('requestId');
    });
  });

  describe('GET /api/v1/health/ready', () => {
    it('reports the catalog database as UP', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health/ready')
        .expect(200);

      expect(res.body.data.status).toBe('ready');
      expect(res.body.data.checks).toEqual({ catalogDatabase: 'UP' });
      expect(res.body.data.checkedAt).toBeDefined();
      expect(res.body.error).toBeNull();
    });
  });

  describe('GET /api/v1/categories', () => {
    it('returns the standard paginated envelope', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/categories')
        .expect(200);

      expect(res.body.error).toBeNull();
      expect(res.body.data).toHaveProperty('items');
      expect(res.body.data).toHaveProperty('pagination');
      expect(res.body.data.pagination).toMatchObject({
        page: 1,
        limit: 50,
      });
    });
  });

  describe('GET /api/v1/categories/:id', () => {
    it('rejects a malformed UUID with 400 BAD_REQUEST', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/categories/not-a-uuid')
        .expect(400);

      expect(res.body.data).toBeNull();
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('POST /api/v1/categories', () => {
    it('rejects an empty body via ValidationPipe with 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/categories')
        .send({})
        .expect(400);

      expect(res.body.data).toBeNull();
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects a slug that does not match the DTO regex', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/categories')
        .send({ name: 'Bad Slug', slug: 'Not A Slug!' })
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects unexpected fields (whitelist + forbidNonWhitelisted)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/categories')
        .send({ name: 'Valid Name', unexpected: 'nope' })
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  // === FIX NEX-CAT-03 === Products API smoke / validation tests.
  // These exercise DTO validation and guard wiring without hitting real SQL —
  // the mock DataSource below never returns anything meaningful, so we only
  // assert on cases that fail before reaching ProductsService.

  describe('POST /api/v1/products', () => {
    it('rejects an empty body via ValidationPipe with 400', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({})
        .expect(400);
      expect(res.body.data).toBeNull();
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects unexpected fields (whitelist + forbidNonWhitelisted)', async () => {
      // AC2: sellerId must NEVER be accepted from the client body.
      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({
          name: 'Valid',
          sellerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        })
        .expect(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects a non-numeric price in the SKU sub-DTO', async () => {
      // AC3: string price payloads (including literal "NaN") must be rejected
      // before reaching the service layer.
      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({ name: 'X', skus: [{ skuCode: 'S1', price: 'NaN' }] })
        .expect(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });

    it('rejects a SKU with negative price', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/products')
        .send({ name: 'X', skus: [{ skuCode: 'S1', price: -1 }] })
        .expect(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('GET /api/v1/products/:id', () => {
    it('rejects a malformed UUID with 400 BAD_REQUEST', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/products/not-a-uuid')
        .expect(400);
      expect(res.body.data).toBeNull();
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('POST /api/v1/products/:id/status', () => {
    it('rejects an unknown status value with 400', async () => {
      // AC1: only DRAFT/ACTIVE/INACTIVE/ARCHIVED are valid targets.
      const res = await request(app.getHttpServer())
        .post('/api/v1/products/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/status')
        .send({ newStatus: 'INVALID' })
        .expect(400);
      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('global prefix', () => {
    it('does NOT serve routes outside /api/v1', async () => {
      await request(app.getHttpServer()).get('/health/live').expect(404);
    });
  });
});

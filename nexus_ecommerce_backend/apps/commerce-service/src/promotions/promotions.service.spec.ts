import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { CreatePromotionDto } from './dto/promotion.dto.js';
import { PromotionsService } from './promotions.service.js';

function createDto(
  overrides: Partial<CreatePromotionDto> = {},
): CreatePromotionDto {
  return {
    code: ' sale10 ',
    discountType: 'PERCENT',
    discountValue: 1_000,
    scope: 'PLATFORM',
    startsAt: '2026-10-20T00:00:00.000Z',
    endsAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

describe('PromotionsService', () => {
  it('normalizes code and preserves VND limits as exact integer strings', async () => {
    const query = vi.fn(async () => [
      {
        id: 'promotion-1',
        code: 'SALE10',
        description: null,
        discount_type: 'PERCENT',
        discount_value: 1_000,
        maximum_discount_amount: '9007199254740993',
        minimum_order_amount: '9007199254740993',
        usage_limit: null,
        per_user_limit: 1,
        scope: 'SHOP',
        shop_id: 'shop-1',
        starts_at: new Date('2026-10-20T00:00:00.000Z'),
        ends_at: new Date('2026-11-20T00:00:00.000Z'),
        status: 'DRAFT',
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);
    const db = { query } as unknown as DataSource;
    const service = new PromotionsService(db);

    await service.create(
      createDto({
        maximumDiscountAmount: '9007199254740993',
        minimumOrderAmount: '9007199254740993',
        scope: 'SHOP',
        shopId: ' shop-1 ',
      }),
    );

    expect(query.mock.calls[0][1]).toContain('SALE10');
    expect(query.mock.calls[0][1]).toContain('9007199254740993');
    expect(query.mock.calls[0][1]).toContain('shop-1');
  });

  it('rejects platform/shop scope mismatches before writing to the database', async () => {
    const query = vi.fn();
    const db = { query } as unknown as DataSource;
    const service = new PromotionsService(db);

    await expect(
      service.create(createDto({ scope: 'SHOP' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns a conflict for a duplicate normalized campaign code', async () => {
    const query = vi.fn(async () => {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    });
    const db = { query } as unknown as DataSource;
    const service = new PromotionsService(db);

    await expect(service.create(createDto())).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('lists active public vouchers wrapped for buyers and converts PERCENT basis points', async () => {
    const query = vi.fn(async () => [
      {
        id: 'promo-1',
        code: 'NEXUS10',
        description: 'Giam 10% toan san',
        discount_type: 'PERCENT',
        discount_value: 1000,
        maximum_discount_amount: '100000',
        minimum_order_amount: '300000',
        usage_limit: 100,
        per_user_limit: 2,
        scope: 'PLATFORM',
        shop_id: null,
        starts_at: new Date('2026-11-01T00:00:00.000Z'),
        ends_at: new Date('2026-12-01T00:00:00.000Z'),
        status: 'ACTIVE',
        created_at: new Date(),
        updated_at: new Date(),
      },
      {
        id: 'promo-2',
        code: 'SHOP50K',
        description: null,
        discount_type: 'FIXED_VND',
        discount_value: 50000,
        maximum_discount_amount: null,
        minimum_order_amount: '500000',
        usage_limit: null,
        per_user_limit: null,
        scope: 'SHOP',
        shop_id: 'shop-gom-an',
        starts_at: new Date('2026-11-01T00:00:00.000Z'),
        ends_at: new Date('2026-12-01T00:00:00.000Z'),
        status: 'ACTIVE',
        created_at: new Date(),
        updated_at: new Date(),
      },
    ]);
    const db = { query } as unknown as DataSource;
    const service = new PromotionsService(db);

    const result = await service.listPublicVouchers();

    expect(query.mock.calls[0][0]).toContain("p.status = 'ACTIVE'");
    expect(query.mock.calls[0][0]).toContain('p.starts_at <= NOW()');
    expect(query.mock.calls[0][0]).toContain('p.ends_at > NOW()');
    expect(result).toEqual({
      data: [
        {
          id: 'promo-1',
          code: 'NEXUS10',
          title: 'Giam 10% toan san',
          kind: 'PERCENT',
          scope: 'PLATFORM',
          discountValue: 10,
          maxDiscount: 100000,
          minOrderValue: 300000,
          startsAt: '2026-11-01T00:00:00.000Z',
          endsAt: '2026-12-01T00:00:00.000Z',
          conditions: [
            'Mỗi tài khoản được sử dụng tối đa 2 lần.',
            'Không cộng dồn với mã giảm giá khác.',
            'Không áp dụng cho sản phẩm đấu giá.',
          ],
        },
        {
          id: 'promo-2',
          code: 'SHOP50K',
          title: 'Giảm 50.000đ',
          kind: 'FIXED',
          scope: 'SHOP',
          shopId: 'shop-gom-an',
          shopName: 'shop-gom-an',
          discountValue: 50000,
          minOrderValue: 500000,
          startsAt: '2026-11-01T00:00:00.000Z',
          endsAt: '2026-12-01T00:00:00.000Z',
          conditions: [
            'Chỉ áp dụng cho sản phẩm thuộc cửa hàng áp dụng mã.',
            'Không cộng dồn với mã giảm giá khác.',
            'Không áp dụng cho sản phẩm đấu giá.',
          ],
        },
      ],
    });
  });
});

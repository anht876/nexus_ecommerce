import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CreatePromotionDto, UpdatePromotionDto } from './dto/promotion.dto.js';

interface PromotionRow {
  id: string;
  code: string;
  description: string | null;
  discount_type: 'PERCENT' | 'FIXED_VND';
  discount_value: number;
  maximum_discount_amount: string | null;
  minimum_order_amount: string;
  usage_limit: number | null;
  per_user_limit: number | null;
  scope: 'PLATFORM' | 'SHOP';
  shop_id: string | null;
  starts_at: Date | string;
  ends_at: Date | string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'EXPIRED';
  created_at: Date | string;
  updated_at: Date | string;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505'
  );
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface PublicVoucher {
  id: string;
  code: string;
  title: string;
  kind: 'PERCENT' | 'FIXED';
  scope: 'PLATFORM' | 'SHOP';
  shopId?: string;
  shopName?: string;
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number;
  startsAt: string;
  endsAt: string;
  conditions: string[];
}

const SELECT_PROMOTION = `SELECT id, code, description, discount_type, discount_value,
  maximum_discount_amount, minimum_order_amount, usage_limit, per_user_limit,
  scope, shop_id, starts_at, ends_at, status, created_at, updated_at
  FROM commerce.promotions`;

@Injectable()
export class PromotionsService {
  constructor(private readonly db: DataSource) {}

  async listPublicVouchers(): Promise<{ data: PublicVoucher[] }> {
    const rows = (await this.db.query(
      `SELECT p.id, p.code, p.description, p.discount_type, p.discount_value,
              p.maximum_discount_amount, p.minimum_order_amount, p.usage_limit,
              p.per_user_limit, p.scope, p.shop_id, p.starts_at, p.ends_at,
              p.status, p.created_at, p.updated_at
       FROM commerce.promotions p
       WHERE p.status = 'ACTIVE'
         AND p.starts_at <= NOW()
         AND p.ends_at > NOW()
         AND (
           p.usage_limit IS NULL
           OR (
             SELECT COUNT(*)
             FROM commerce.promotion_redemptions r
             LEFT JOIN commerce.checkout_sessions cs ON cs.id = r.checkout_session_id
             WHERE r.promotion_id = p.id
               AND (
                 r.status = 'COMMITTED'
                 OR (r.status = 'RESERVED' AND cs.expires_at > NOW())
               )
           ) < p.usage_limit
         )
       ORDER BY p.ends_at ASC, p.created_at DESC, p.id`,
    )) as PromotionRow[];
    return {
      data: rows.map((row) => this.toPublicVoucher(row)),
    };
  }

  async list(status?: string) {
    if (status && !['DRAFT', 'ACTIVE', 'PAUSED', 'EXPIRED'].includes(status)) {
      throw new BadRequestException({
        code: 'PROMOTION_STATUS_INVALID',
        message: 'status must be DRAFT, ACTIVE, PAUSED, or EXPIRED.',
      });
    }
    const rows = (await this.db.query(
      `${SELECT_PROMOTION}${status ? ' WHERE status = $1' : ''} ORDER BY created_at DESC, id`,
      status ? [status] : [],
    )) as PromotionRow[];
    return rows.map((row) => this.toPromotion(row));
  }

  async get(id: string) {
    const rows = (await this.db.query(`${SELECT_PROMOTION} WHERE id = $1`, [
      id,
    ])) as PromotionRow[];
    if (!rows[0]) {
      throw new NotFoundException({
        code: 'PROMOTION_NOT_FOUND',
        message: 'Promotion was not found.',
      });
    }
    return this.toPromotion(rows[0]);
  }

  async create(dto: CreatePromotionDto) {
    const promotion = this.normalizeAndValidate({
      code: dto.code,
      description: dto.description,
      discountType: dto.discountType,
      discountValue: dto.discountValue,
      maximumDiscountAmount: dto.maximumDiscountAmount ?? null,
      minimumOrderAmount: dto.minimumOrderAmount ?? '0',
      usageLimit: dto.usageLimit ?? null,
      perUserLimit: dto.perUserLimit ?? null,
      scope: dto.scope,
      shopId: dto.shopId ?? null,
      startsAt: dto.startsAt,
      endsAt: dto.endsAt,
      status: dto.status ?? 'DRAFT',
    });
    try {
      const rows = (await this.db.query(
        `INSERT INTO commerce.promotions (
           id, code, description, discount_type, discount_value,
           maximum_discount_amount, minimum_order_amount, usage_limit,
           per_user_limit, scope, shop_id, starts_at, ends_at, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id, code, description, discount_type, discount_value,
           maximum_discount_amount, minimum_order_amount, usage_limit, per_user_limit,
           scope, shop_id, starts_at, ends_at, status, created_at, updated_at`,
        [
          randomUUID(),
          promotion.code,
          promotion.description ?? null,
          promotion.discountType,
          promotion.discountValue,
          promotion.maximumDiscountAmount,
          promotion.minimumOrderAmount,
          promotion.usageLimit,
          promotion.perUserLimit,
          promotion.scope,
          promotion.shopId,
          promotion.startsAt,
          promotion.endsAt,
          promotion.status,
        ],
      )) as PromotionRow[];
      return this.toPromotion(rows[0]);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({
          code: 'PROMOTION_CODE_ALREADY_EXISTS',
          message: 'A promotion with this normalized code already exists.',
        });
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdatePromotionDto) {
    return this.db.transaction(async (manager) => {
      const currentRows = (await manager.query(
        `${SELECT_PROMOTION} WHERE id = $1 FOR UPDATE`,
        [id],
      )) as PromotionRow[];
      const current = currentRows[0];
      if (!current) {
        throw new NotFoundException({
          code: 'PROMOTION_NOT_FOUND',
          message: 'Promotion was not found.',
        });
      }

      const merged = this.normalizeAndValidate({
        code: dto.code ?? current.code,
        description:
          dto.description === undefined ? current.description : dto.description,
        discountType: dto.discountType ?? current.discount_type,
        discountValue: dto.discountValue ?? current.discount_value,
        maximumDiscountAmount:
          dto.maximumDiscountAmount === undefined
            ? current.maximum_discount_amount
            : dto.maximumDiscountAmount,
        minimumOrderAmount:
          dto.minimumOrderAmount ?? current.minimum_order_amount,
        usageLimit:
          dto.usageLimit === undefined ? current.usage_limit : dto.usageLimit,
        perUserLimit:
          dto.perUserLimit === undefined
            ? current.per_user_limit
            : dto.perUserLimit,
        scope: dto.scope ?? current.scope,
        shopId: dto.shopId === undefined ? current.shop_id : dto.shopId,
        startsAt: dto.startsAt ?? current.starts_at,
        endsAt: dto.endsAt ?? current.ends_at,
        status: dto.status ?? current.status,
      });
      let rows: PromotionRow[];
      try {
        rows = (await manager.query(
          `UPDATE commerce.promotions
         SET code = $2, description = $3, discount_type = $4, discount_value = $5,
             maximum_discount_amount = $6, minimum_order_amount = $7,
             usage_limit = $8, per_user_limit = $9, scope = $10, shop_id = $11,
             starts_at = $12, ends_at = $13, status = $14, updated_at = NOW()
         WHERE id = $1
         RETURNING id, code, description, discount_type, discount_value,
           maximum_discount_amount, minimum_order_amount, usage_limit, per_user_limit,
           scope, shop_id, starts_at, ends_at, status, created_at, updated_at`,
          [
            id,
            merged.code,
            merged.description,
            merged.discountType,
            merged.discountValue,
            merged.maximumDiscountAmount,
            merged.minimumOrderAmount,
            merged.usageLimit,
            merged.perUserLimit,
            merged.scope,
            merged.shopId,
            merged.startsAt,
            merged.endsAt,
            merged.status,
          ],
        )) as PromotionRow[];
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'PROMOTION_CODE_ALREADY_EXISTS',
            message: 'A promotion with this normalized code already exists.',
          });
        }
        throw error;
      }
      return this.toPromotion(rows[0]);
    });
  }

  async remove(id: string): Promise<{ id: string; deleted: true }> {
    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        'SELECT id FROM commerce.promotions WHERE id = $1 FOR UPDATE',
        [id],
      )) as Array<{ id: string }>;
      if (!rows[0]) {
        throw new NotFoundException({
          code: 'PROMOTION_NOT_FOUND',
          message: 'Promotion was not found.',
        });
      }
      const redemptions = await manager.query(
        'SELECT 1 FROM commerce.promotion_redemptions WHERE promotion_id = $1 LIMIT 1',
        [id],
      );
      if (redemptions.length > 0) {
        throw new ConflictException({
          code: 'PROMOTION_HAS_REDEMPTION_HISTORY',
          message:
            'A promotion with redemption history cannot be deleted; set its status to PAUSED instead.',
        });
      }
      await manager.query('DELETE FROM commerce.promotions WHERE id = $1', [
        id,
      ]);
      return { id, deleted: true };
    });
  }

  private normalizeAndValidate(input: {
    code: string;
    description?: string | null;
    discountType: 'PERCENT' | 'FIXED_VND';
    discountValue: number;
    maximumDiscountAmount: string | null;
    minimumOrderAmount: string;
    usageLimit: number | null;
    perUserLimit: number | null;
    scope: 'PLATFORM' | 'SHOP';
    shopId: string | null;
    startsAt: string | Date;
    endsAt: string | Date;
    status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'EXPIRED';
  }) {
    const code = input.code.trim().toUpperCase();
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    if (!/^[A-Z0-9_-]+$/.test(code) || code.length > 64) {
      throw new BadRequestException({
        code: 'PROMOTION_CODE_INVALID',
        message: 'Promotion code must have 1 to 64 characters.',
      });
    }
    if (
      !Number.isInteger(input.discountValue) ||
      input.discountValue > 2_147_483_647 ||
      (input.discountType === 'PERCENT' && input.discountValue > 10_000)
    ) {
      throw new BadRequestException({
        code: 'PROMOTION_VALUE_INVALID',
        message:
          'PERCENT values must be 1–10000 basis points; fixed VND values must be positive integers.',
      });
    }
    if (
      input.maximumDiscountAmount !== null &&
      (!/^\d+$/.test(String(input.maximumDiscountAmount)) ||
        BigInt(input.maximumDiscountAmount) > 9_223_372_036_854_775_807n)
    ) {
      throw new BadRequestException({
        code: 'PROMOTION_MAXIMUM_INVALID',
        message:
          'maximumDiscountAmount must be a positive whole VND amount within BIGINT range.',
      });
    }
    if (
      !/^(0|[1-9]\d*)$/.test(String(input.minimumOrderAmount)) ||
      BigInt(input.minimumOrderAmount) > 9_223_372_036_854_775_807n
    ) {
      throw new BadRequestException({
        code: 'PROMOTION_MINIMUM_INVALID',
        message:
          'minimumOrderAmount must be a non-negative whole VND amount within BIGINT range.',
      });
    }
    if (
      Number.isNaN(startsAt.getTime()) ||
      Number.isNaN(endsAt.getTime()) ||
      endsAt <= startsAt
    ) {
      throw new BadRequestException({
        code: 'PROMOTION_WINDOW_INVALID',
        message: 'endsAt must be a valid timestamp later than startsAt.',
      });
    }
    const shopId = input.shopId?.trim() || null;
    if (
      (input.scope === 'SHOP' && !shopId) ||
      (input.scope === 'PLATFORM' && shopId)
    ) {
      throw new BadRequestException({
        code: 'PROMOTION_SCOPE_INVALID',
        message:
          'SHOP promotions require shopId; PLATFORM promotions must not include shopId.',
      });
    }
    return {
      ...input,
      code,
      shopId,
      startsAt,
      endsAt,
      maximumDiscountAmount: input.maximumDiscountAmount,
      minimumOrderAmount: String(input.minimumOrderAmount),
    };
  }

  private toPromotion(row: PromotionRow) {
    return {
      id: row.id,
      code: row.code,
      description: row.description,
      discountType: row.discount_type,
      discountValue: Number(row.discount_value),
      maximumDiscountAmount: row.maximum_discount_amount,
      minimumOrderAmount: row.minimum_order_amount,
      usageLimit: row.usage_limit,
      perUserLimit: row.per_user_limit,
      scope: row.scope,
      shopId: row.shop_id,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private toPublicVoucher(row: PromotionRow): PublicVoucher {
    const kind = row.discount_type === 'PERCENT' ? 'PERCENT' : 'FIXED';
    const discountValue =
      row.discount_type === 'PERCENT'
        ? Number((Number(row.discount_value) / 100).toFixed(2))
        : Number(row.discount_value);
    const title =
      row.description?.trim() ||
      (kind === 'PERCENT'
        ? `Giảm ${discountValue}%`
        : `Giảm ${discountValue.toLocaleString('vi-VN')}đ`);
    const conditions: string[] = [];
    if (row.scope === 'SHOP') {
      conditions.push('Chỉ áp dụng cho sản phẩm thuộc cửa hàng áp dụng mã.');
    }
    if (row.per_user_limit !== null && row.per_user_limit !== undefined) {
      conditions.push(
        `Mỗi tài khoản được sử dụng tối đa ${Number(row.per_user_limit)} lần.`,
      );
    }
    conditions.push('Không cộng dồn với mã giảm giá khác.');
    conditions.push('Không áp dụng cho sản phẩm đấu giá.');

    const shopId = row.shop_id?.trim() || undefined;
    const shopName =
      row.scope === 'SHOP' && shopId
        ? UUID_PATTERN.test(shopId)
          ? 'Shop đối tác'
          : shopId
        : undefined;

    return {
      id: row.id,
      code: row.code,
      title,
      kind,
      scope: row.scope,
      ...(shopId ? { shopId } : {}),
      ...(shopName ? { shopName } : {}),
      discountValue,
      ...(row.maximum_discount_amount !== null
        ? { maxDiscount: Number(row.maximum_discount_amount) }
        : {}),
      minOrderValue: Number(row.minimum_order_amount),
      startsAt: new Date(row.starts_at).toISOString(),
      endsAt: new Date(row.ends_at).toISOString(),
      conditions,
    };
  }
}

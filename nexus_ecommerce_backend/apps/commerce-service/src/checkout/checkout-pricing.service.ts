import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { CatalogSkuClient } from '../cart/catalog-sku.client.js';
import { assertNotSellerPurchase } from '../cart/purchase-policy.js';
import { calculatePromotionDiscount } from './pricing.js';

interface CartHeaderRow {
  id: string;
}

interface CartLineRow {
  id: string;
  sku_id: string;
  quantity: number;
  updated_at: Date | string;
}

interface PromotionRow {
  id: string;
  code: string;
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
  database_now: Date | string;
  status: string;
}

interface QuoteLine {
  cartItemId?: string;
  skuId: string;
  quantity: number;
  unitPriceAmount: string;
  lineTotalAmount: string;
  productSnapshot: Record<string, unknown>;
}

interface QuoteSku {
  unitPriceAmount: string;
  productSnapshot: Record<string, unknown>;
  availableStock?: number;
}

interface CheckoutSessionRow {
  id: string;
  cart_id: string | null;
  status: string;
  expires_at: Date | string;
  pricing_snapshot: Record<string, unknown> | string;
}

const MAX_VND = 9_223_372_036_854_775_807n;

@Injectable()
export class CheckoutPricingService {
  private readonly expirationMinutes: number;

  constructor(
    private readonly db: DataSource,
    config: ConfigService,
    private readonly catalog: CatalogSkuClient,
  ) {
    const expirationMinutes = Number(
      config.get<string>('CHECKOUT_TIMEOUT_MINUTES') ?? 15,
    );
    if (!Number.isInteger(expirationMinutes) || expirationMinutes < 1) {
      throw new Error('CHECKOUT_TIMEOUT_MINUTES must be a positive integer.');
    }
    this.expirationMinutes = expirationMinutes;
  }

  async createQuote(
    userId: string,
    idempotencyKey: string,
    promotionCode: string | undefined,
    selectedCartItemIds: string[] | undefined,
    directBuy?: { skuId: string; quantity: number },
  ) {
    const key = idempotencyKey.trim();
    if (!key || key.length > 255) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message:
          'Idempotency-Key must contain 1 to 255 non-whitespace characters.',
      });
    }
    const normalizedCode = promotionCode?.trim().toUpperCase() || null;
    const hasCartPayload = Array.isArray(selectedCartItemIds);
    const hasCartSelection = hasCartPayload && selectedCartItemIds.length > 0;
    const hasDirectBuy = Boolean(directBuy);
    if (!hasCartSelection && !hasDirectBuy && hasCartPayload) {
      throw new BadRequestException({
        code: 'CHECKOUT_SELECTION_EMPTY',
        message: 'Select at least one cart item or one direct-buy item.',
      });
    }
    if (hasCartSelection === hasDirectBuy) {
      throw new BadRequestException({
        code: 'CHECKOUT_SELECTION_INVALID',
        message: 'Choose cart items or one direct-buy item before checkout.',
      });
    }
    const selectedIds = hasCartSelection
      ? [...new Set(selectedCartItemIds)].sort()
      : [];
    if (hasCartSelection && selectedIds.length !== selectedCartItemIds.length) {
      throw new BadRequestException({
        code: 'CHECKOUT_SELECTION_INVALID',
        message: 'Selected cart item IDs must be unique.',
      });
    }
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          promotionCode: normalizedCode,
          selectedCartItemIds: selectedIds,
          directBuy: directBuy ?? null,
        }),
      )
      .digest('hex');
    const existing = await this.findIdempotentSession(userId, key);
    if (existing) return this.replay(existing, requestHash);

    const carts = hasCartSelection
      ? ((await this.db.query(
          `SELECT id FROM commerce.carts
           WHERE owner_user_id = $1 AND status = 'ACTIVE' AND expires_at > NOW()`,
          [userId],
        )) as CartHeaderRow[])
      : [];
    const cart = carts[0];
    if (hasCartSelection && !cart) {
      throw new NotFoundException({
        code: 'ACTIVE_CART_NOT_FOUND',
        message: 'An active user cart is required to create a price quote.',
      });
    }

    const cartItems = hasCartSelection
      ? ((await this.db.query(
          `SELECT id, sku_id, quantity, updated_at
           FROM commerce.cart_items
           WHERE cart_id = $1
             AND id = ANY($2::uuid[])
           ORDER BY sku_id`,
          [cart.id, selectedIds],
        )) as CartLineRow[])
      : [];
    if (hasCartSelection && cartItems.length === 0) {
      throw new BadRequestException({
        code: 'CHECKOUT_SELECTION_EMPTY',
        message: 'Select at least one item that belongs to the active cart.',
      });
    }
    if (hasCartSelection && cartItems.length !== selectedIds.length) {
      throw new BadRequestException({
        code: 'CHECKOUT_SELECTION_INVALID',
        message: 'One or more selected items do not belong to the active cart.',
      });
    }

    if (
      directBuy &&
      (!Number.isSafeInteger(directBuy.quantity) ||
        directBuy.quantity < 1 ||
        directBuy.quantity > 999)
    ) {
      throw new BadRequestException({
        code: 'DIRECT_BUY_QUANTITY_INVALID',
        message: 'Direct-buy quantity must be an integer from 1 to 999.',
      });
    }

    const directBuyItems = hasDirectBuy && directBuy ? [directBuy] : [];
    const currentLines = hasCartSelection
      ? await Promise.all(
          cartItems.map(async (item): Promise<QuoteLine> => {
            const sku = await this.catalog.getActiveSku(item.sku_id);
            assertNotSellerPurchase(userId, sku);
            return this.createQuoteLine(
              sku,
              item.sku_id,
              Number(item.quantity),
              item.id,
            );
          }),
        )
      : await Promise.all(
          directBuyItems.map(async (item): Promise<QuoteLine> => {
            const sku = await this.catalog.getActiveSku(item.skuId);
            assertNotSellerPurchase(userId, sku);
            if (
              sku.availableStock !== undefined &&
              sku.availableStock < item.quantity
            ) {
              throw new ConflictException({
                code: 'INSUFFICIENT_STOCK',
                message: 'The requested quantity is not available.',
              });
            }
            return this.createQuoteLine(sku, item.skuId, item.quantity);
          }),
        );

    const subtotalAmount = currentLines.reduce(
      (sum, line) => sum + BigInt(line.lineTotalAmount),
      0n,
    );
    if (subtotalAmount > MAX_VND) {
      throw new BadRequestException({
        code: 'PRICE_TOTAL_OUT_OF_RANGE',
        message: 'Selected item subtotal exceeds the supported amount.',
      });
    }
    const shopSubtotals = new Map<string, bigint>();
    for (const line of currentLines) {
      const shopId = line.productSnapshot.shopId;
      if (typeof shopId === 'string' && shopId.trim()) {
        shopSubtotals.set(
          shopId,
          (shopSubtotals.get(shopId) ?? 0n) + BigInt(line.lineTotalAmount),
        );
      }
    }

    const checkoutSessionId = randomUUID();
    const result = await this.db.transaction(async (manager) => {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [`checkout-quote:${userId}:${key}`],
      );
      const replayRows = (await manager.query(
        `SELECT id, cart_id, status, expires_at, pricing_snapshot, request_hash
         FROM commerce.checkout_sessions
         WHERE buyer_user_id = $1 AND idempotency_key = $2`,
        [userId, key],
      )) as CheckoutSessionRow[];
      if (replayRows[0]) return this.replay(replayRows[0], requestHash);

      const idempotencyRecord = await this.persistIdempotencyRecord(
        manager,
        'checkout.quote',
        key,
        requestHash,
      );
      if (!idempotencyRecord.isNew) {
        const previous = await manager.query(
          `SELECT id, cart_id, status, expires_at, pricing_snapshot, request_hash
           FROM commerce.checkout_sessions
           WHERE buyer_user_id = $1 AND idempotency_key = $2`,
          [userId, key],
        );
        if (previous[0]) return this.replay(previous[0], requestHash);
      }

      if (hasCartSelection) {
        const activeCartRows = (await manager.query(
          `SELECT id FROM commerce.carts
           WHERE id = $1 AND owner_user_id = $2
             AND status = 'ACTIVE' AND expires_at > NOW()
           FOR UPDATE`,
          [cart.id, userId],
        )) as CartHeaderRow[];
        if (!activeCartRows[0]) {
          throw new ConflictException({
            code: 'CART_CHANGED_DURING_PRICING',
            message:
              'The active cart changed while its prices were being checked. Request a new quote.',
          });
        }
        const latestItems = (await manager.query(
          `SELECT id, sku_id, quantity, updated_at
           FROM commerce.cart_items
           WHERE cart_id = $1
             AND id = ANY($2::uuid[])
           ORDER BY sku_id FOR UPDATE`,
          [cart.id, selectedIds],
        )) as CartLineRow[];
        if (!this.sameCartContents(cartItems, latestItems)) {
          throw new ConflictException({
            code: 'CART_CHANGED_DURING_PRICING',
            message:
              'The cart changed while its prices were being checked. Request a new quote.',
          });
        }
      }

      const promotion = await this.selectPromotion(
        manager,
        userId,
        normalizedCode,
        subtotalAmount,
        shopSubtotals,
      );
      const discountAmount = promotion?.discountAmount ?? 0n;
      const totalBeforeDeferredCharges = subtotalAmount - discountAmount;
      const pricing = {
        currencyCode: 'VND',
        subtotalAmount: subtotalAmount.toString(),
        discountAmount: discountAmount.toString(),
        taxAmount: '0',
        shippingAmount: '0',
        totalAmount: totalBeforeDeferredCharges.toString(),
        taxStatus: 'DEFERRED',
        shippingStatus: 'DEFERRED',
        promotion: promotion
          ? {
              id: promotion.row.id,
              code: promotion.row.code,
              scope: promotion.row.scope,
              shopId: promotion.row.shop_id,
              discountType: promotion.row.discount_type,
              discountValue: promotion.row.discount_value,
              maximumDiscountAmount: promotion.row.maximum_discount_amount,
            }
          : null,
      };
      const pricingSnapshot = {
        ...pricing,
        finalTotal: false,
        ...(hasCartSelection
          ? {
              selectedCartItemIds: currentLines.map(
                (line) => line.cartItemId as string,
              ),
            }
          : { directBuy }),
        lines: currentLines.map((line) => ({
          skuId: line.skuId,
          quantity: line.quantity,
          unitPriceAmount: line.unitPriceAmount,
          lineTotalAmount: line.lineTotalAmount,
          productSnapshot: line.productSnapshot,
        })),
        deferredComponents: ['tax', 'shipping'],
        priceRevalidatedAt: new Date().toISOString(),
      };
      const savedRows = (await manager.query(
        `INSERT INTO commerce.checkout_sessions (
           id, buyer_user_id, cart_id, status, currency_code,
           address_snapshot, pricing_snapshot, subtotal_amount,
           discount_amount, shipping_amount, tax_amount, total_amount,
           expires_at, idempotency_key, request_hash
         )
         VALUES (
           $1, $2, $3, 'OPEN', 'VND', '{}'::jsonb, $4::jsonb,
           $5, $6, 0, 0, $7,
           NOW() + make_interval(mins => $8::int), $9, $10
         )
         RETURNING expires_at`,
        [
          checkoutSessionId,
          userId,
          cart?.id ?? null,
          JSON.stringify(pricingSnapshot),
          subtotalAmount.toString(),
          discountAmount.toString(),
          totalBeforeDeferredCharges.toString(),
          this.expirationMinutes,
          key,
          requestHash,
        ],
      )) as Array<{ expires_at: Date | string }>;

      if (promotion && discountAmount > 0n) {
        await manager.query(
          `INSERT INTO commerce.promotion_redemptions (
             id, promotion_id, order_id, checkout_session_id, buyer_user_id,
             discount_amount, redeemed_at, status
           )
           VALUES ($1, $2, NULL, $3, $4, $5, NOW(), 'RESERVED')`,
          [
            randomUUID(),
            promotion.row.id,
            checkoutSessionId,
            userId,
            discountAmount.toString(),
          ],
        );
      }

      await manager.query(
        `UPDATE commerce.idempotency_records
         SET state = 'COMPLETED', response_status = $1, response_body = $2::jsonb,
             updated_at = NOW()
         WHERE scope = $3 AND idempotency_key = $4`,
        [
          201,
          JSON.stringify({
            checkoutSessionId,
            cartId: cart?.id ?? null,
            status: 'OPEN',
            finalTotal: false,
            expiresAt: savedRows[0].expires_at,
            lines: currentLines.map(
              ({ cartItemId: _cartItemId, ...line }) => line,
            ),
            pricing,
          }),
          'checkout.quote',
          key,
        ],
      );

      return {
        checkoutSessionId,
        cartId: cart?.id ?? null,
        status: 'OPEN',
        finalTotal: false,
        expiresAt: savedRows[0].expires_at,
        lines: currentLines.map(({ cartItemId: _cartItemId, ...line }) => line),
        pricing,
      };
    });
    return result;
  }

  private createQuoteLine(
    sku: QuoteSku,
    skuId: string,
    quantity: number,
    cartItemId?: string,
  ): QuoteLine {
    const lineTotal = BigInt(sku.unitPriceAmount) * BigInt(quantity);
    if (lineTotal > MAX_VND) {
      throw new BadRequestException({
        code: 'PRICE_TOTAL_OUT_OF_RANGE',
        message: `The current total for SKU ${skuId} exceeds the supported amount.`,
      });
    }
    return {
      ...(cartItemId ? { cartItemId } : {}),
      skuId,
      quantity,
      unitPriceAmount: sku.unitPriceAmount,
      lineTotalAmount: lineTotal.toString(),
      productSnapshot: sku.productSnapshot,
    };
  }

  private async selectPromotion(
    manager: EntityManager,
    userId: string,
    code: string | null,
    subtotalAmount: bigint,
    shopSubtotals: Map<string, bigint>,
  ): Promise<{ row: PromotionRow; discountAmount: bigint } | null> {
    if (!code) return null;

    const shopIds = [...shopSubtotals.keys()];
    const rows = (await manager.query(
      `SELECT id, code, discount_type, discount_value, maximum_discount_amount,
              minimum_order_amount, usage_limit, per_user_limit, scope, shop_id,
              starts_at, ends_at, status, NOW() AS database_now
       FROM commerce.promotions
       WHERE (scope = 'PLATFORM' OR (scope = 'SHOP' AND shop_id = ANY($1::text[])))
         AND ($2::text IS NULL OR lower(btrim(code)) = lower(btrim($2)))
       ORDER BY id
       FOR UPDATE`,
      [shopIds, code],
    )) as PromotionRow[];

    if (code && rows.length === 0) {
      throw new BadRequestException({
        code: 'PROMOTION_NOT_FOUND',
        message:
          'The promotion code does not exist or does not apply to items in this cart.',
      });
    }

    const candidates: Array<{ row: PromotionRow; discountAmount: bigint }> = [];
    for (const row of rows) {
      const notApplicable = (reason: string): never => {
        throw new BadRequestException({
          code: 'PROMOTION_NOT_APPLICABLE',
          message: `The promotion code cannot be applied: ${reason}.`,
          details: { reason },
        });
      };
      if (row.status !== 'ACTIVE') {
        if (code) notApplicable('inactive');
        continue;
      }
      const now = new Date(row.database_now).getTime();
      if (new Date(row.starts_at).getTime() > now) {
        if (code) notApplicable('not_started');
        continue;
      }
      if (new Date(row.ends_at).getTime() <= now) {
        if (code) notApplicable('expired');
        continue;
      }
      const eligibleSubtotal =
        row.scope === 'PLATFORM'
          ? subtotalAmount
          : (shopSubtotals.get(row.shop_id ?? '') ?? 0n);
      if (eligibleSubtotal < BigInt(row.minimum_order_amount)) {
        if (code) notApplicable('minimum_order_not_met');
        continue;
      }

      const usageRows = (await manager.query(
        `SELECT
           COUNT(*) FILTER (
             WHERE r.status = 'COMMITTED'
                OR (r.status = 'RESERVED' AND cs.expires_at > NOW())
           )::text AS total_redemptions,
           COUNT(*) FILTER (
             WHERE r.buyer_user_id = $2
               AND (r.status = 'COMMITTED'
                 OR (r.status = 'RESERVED' AND cs.expires_at > NOW()))
           )::text AS user_redemptions
         FROM commerce.promotion_redemptions r
         LEFT JOIN commerce.checkout_sessions cs ON cs.id = r.checkout_session_id
         WHERE r.promotion_id = $1`,
        [row.id, userId],
      )) as Array<{ total_redemptions: string; user_redemptions: string }>;
      if (
        row.usage_limit !== null &&
        BigInt(usageRows[0].total_redemptions) >= BigInt(row.usage_limit)
      ) {
        if (code) notApplicable('usage_limit_reached');
        continue;
      }
      if (
        row.per_user_limit !== null &&
        BigInt(usageRows[0].user_redemptions) >= BigInt(row.per_user_limit)
      ) {
        if (code) notApplicable('user_usage_limit_reached');
        continue;
      }

      const discountAmount = calculatePromotionDiscount({
        type: row.discount_type,
        value: row.discount_value,
        maximumDiscountAmount: row.maximum_discount_amount,
        subtotalAmount: eligibleSubtotal,
      });
      if (discountAmount > 0n) candidates.push({ row, discountAmount });
    }

    candidates.sort((left, right) => {
      if (left.discountAmount !== right.discountAmount) {
        return left.discountAmount > right.discountAmount ? -1 : 1;
      }
      return left.row.code.localeCompare(right.row.code);
    });
    return candidates[0] ?? null;
  }

  private async findIdempotentSession(userId: string, key: string) {
    const rows = (await this.db.query(
      `SELECT id, cart_id, status, expires_at, pricing_snapshot, request_hash
       FROM commerce.checkout_sessions
       WHERE buyer_user_id = $1 AND idempotency_key = $2`,
      [userId, key],
    )) as Array<CheckoutSessionRow & { request_hash: string }>;
    return rows[0] ?? null;
  }

  private async persistIdempotencyRecord(
    manager: EntityManager,
    scope: string,
    key: string,
    requestHash: string,
  ): Promise<{ isNew: boolean }> {
    const rows = (await manager.query(
      `INSERT INTO commerce.idempotency_records (
         id, scope, idempotency_key, request_hash, state,
         response_status, response_body, expires_at,
         created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, 'IN_PROGRESS', NULL, NULL, NOW() + interval '7 days', NOW(), NOW())
       ON CONFLICT (scope, idempotency_key) DO NOTHING
       RETURNING id, scope, idempotency_key, request_hash, state`,
      [randomUUID(), scope, key, requestHash],
    )) as Array<{ id: string; request_hash: string; state: string }>;
    if (rows[0]) {
      return { isNew: true };
    }

    const existing = (await manager.query(
      `SELECT request_hash, state
       FROM commerce.idempotency_records
       WHERE scope = $1 AND idempotency_key = $2
       FOR UPDATE`,
      [scope, key],
    )) as Array<{ request_hash: string; state: string }>;
    if (existing[0] && existing[0].request_hash !== requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message:
          'This Idempotency-Key was already used with a different request.',
      });
    }
    return { isNew: false };
  }

  private replay(
    row: CheckoutSessionRow & { request_hash?: string },
    requestHash: string,
  ) {
    if (row.request_hash && row.request_hash !== requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message:
          'This Idempotency-Key was already used with a different request.',
      });
    }
    const snapshot =
      typeof row.pricing_snapshot === 'string'
        ? (JSON.parse(row.pricing_snapshot) as Record<string, unknown>)
        : row.pricing_snapshot;
    const {
      lines,
      finalTotal,
      selectedCartItemIds: _selectedCartItemIds,
      deferredComponents: _deferredComponents,
      priceRevalidatedAt: _priceRevalidatedAt,
      ...pricing
    } = snapshot;
    return {
      checkoutSessionId: row.id,
      cartId: row.cart_id,
      status: row.status,
      finalTotal,
      expiresAt: row.expires_at,
      lines,
      pricing,
    };
  }

  private sameCartContents(
    original: CartLineRow[],
    latest: CartLineRow[],
  ): boolean {
    if (original.length !== latest.length) return false;
    return original.every((item, index) => {
      const current = latest[index];
      return (
        item.id === current.id &&
        item.sku_id === current.sku_id &&
        Number(item.quantity) === Number(current.quantity) &&
        new Date(item.updated_at).getTime() ===
          new Date(current.updated_at).getTime()
      );
    });
  }
}

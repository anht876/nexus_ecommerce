import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { resultRows } from '../payments/query-result.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { CatalogSkuClient } from '../cart/catalog-sku.client.js';
import { assertNotSellerPurchase } from '../cart/purchase-policy.js';
import {
  CheckoutAddressDto,
  ConfirmCheckoutDto,
} from './dto/confirm-checkout.dto.js';
import {
  FulfillmentInventoryClient,
  InventoryReservationItem,
} from './fulfillment-inventory.client.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface CheckoutRow {
  id: string;
  buyer_user_id: string;
  cart_id: string | null;
  order_id?: string | null;
  status: 'OPEN' | 'RESERVING' | 'ORDER_CREATED' | 'EXPIRED' | 'CANCELLED';
  expires_at: Date | string;
  is_expired: boolean;
  address_snapshot: Record<string, unknown> | string;
  pricing_snapshot: Record<string, unknown> | string;
  subtotal_amount: string;
  discount_amount: string;
  total_amount: string;
  shipping_amount?: string | number | null;
  payment_method: string | null;
  confirmation_hash: string | null;
  inventory_reservation_id: string | null;
  inventory_reservation_expires_at: Date | string | null;
  inventory_reservation_status: 'PENDING' | 'RESERVED' | 'RELEASED';
}

interface CartItem {
  id: string;
  sku_id: string;
  quantity: number;
}

interface SnapshotLine {
  skuId: string;
  quantity: number;
  unitPriceAmount: string;
  lineTotalAmount: string;
  productSnapshot?: Record<string, unknown>;
}

interface EnrichedOrderLine {
  orderItemRef: string;
  skuId: string;
  quantity: number;
  unitPriceAmount: string;
  lineTotalAmount: string;
  productSnapshot: Record<string, unknown>;
}

@Injectable()
export class CheckoutConfirmationService {
  constructor(
    private readonly db: DataSource,
    private readonly catalog: CatalogSkuClient,
    private readonly fulfillment: FulfillmentInventoryClient,
  ) {}

  async get(userId: string, checkoutSessionId: string) {
    const rows = (await this.db.query(
      `SELECT cs.id, cs.buyer_user_id, cs.cart_id, cs.status, cs.expires_at,
              cs.expires_at <= NOW() AS is_expired, cs.address_snapshot,
              cs.pricing_snapshot, cs.subtotal_amount, cs.discount_amount,
              cs.total_amount, cs.payment_method, cs.confirmation_hash,
              cs.inventory_reservation_id, cs.inventory_reservation_expires_at,
              cs.inventory_reservation_status,
              o.id AS order_id
       FROM commerce.checkout_sessions cs
       LEFT JOIN commerce.orders o ON o.checkout_session_id = cs.id
       WHERE cs.id = $1 AND cs.buyer_user_id = $2`,
      [checkoutSessionId, userId],
    )) as CheckoutRow[];
    if (!rows[0]) {
      throw new NotFoundException({
        code: 'CHECKOUT_SESSION_NOT_FOUND',
        message: 'Checkout session was not found.',
      });
    }
    return this.toResponse(rows[0], rows[0].order_id ?? null);
  }

  async confirm(
    userId: string,
    checkoutSessionId: string,
    dto: ConfirmCheckoutDto,
  ) {
    const address = this.normalizeAddress(dto.address);
    const paymentMethod = dto.paymentMethod;
    const confirmationHash = createHash('sha256')
      .update(JSON.stringify({ address, paymentMethod }))
      .digest('hex');

    const result = await this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, buyer_user_id, cart_id, status, expires_at,
                expires_at <= NOW() AS is_expired, address_snapshot,
                pricing_snapshot, subtotal_amount, discount_amount,
                total_amount, payment_method, confirmation_hash,
                inventory_reservation_id, inventory_reservation_expires_at,
                inventory_reservation_status
         FROM commerce.checkout_sessions
         WHERE id = $1
         FOR UPDATE`,
        [checkoutSessionId],
      )) as CheckoutRow[];
      const checkout = rows[0];
      if (!checkout || checkout.buyer_user_id !== userId) {
        throw new NotFoundException({
          code: 'CHECKOUT_SESSION_NOT_FOUND',
          message: 'Checkout session was not found.',
        });
      }

      if (
        checkout.inventory_reservation_status === 'RESERVED' &&
        checkout.payment_method !== paymentMethod
      ) {
        throw new ConflictException({
          code: 'CHECKOUT_PAYMENT_METHOD_MISMATCH',
          message:
            'This checkout session was quoted for another payment method.',
        });
      }
      if (checkout.inventory_reservation_status === 'RESERVED') {
        if (checkout.confirmation_hash !== confirmationHash) {
          throw new ConflictException({
            code: 'CHECKOUT_CONFIRMATION_ALREADY_COMPLETED',
            message:
              'This checkout session was confirmed with different address or payment details.',
          });
        }
        const existingOrderId = await this.findOrderId(
          manager,
          checkoutSessionId,
        );
        return this.toResponse(checkout, existingOrderId);
      }
      if (
        checkout.status !== 'OPEN' ||
        checkout.inventory_reservation_status !== 'PENDING'
      ) {
        throw new ConflictException({
          code: 'CHECKOUT_SESSION_NOT_CONFIRMABLE',
          message:
            'Only an open, unconfirmed checkout session can be confirmed.',
        });
      }
      if (checkout.is_expired) {
        await manager.query(
          `UPDATE commerce.checkout_sessions
           SET status = 'EXPIRED', updated_at = NOW()
           WHERE id = $1`,
          [checkoutSessionId],
        );
        await this.releasePromotion(manager, checkoutSessionId);
        return {
          failure: new ConflictException({
            code: 'CHECKOUT_SESSION_EXPIRED',
            message: 'The checkout session has expired. Request a new quote.',
          }),
        };
      }

      const savedLines = this.getSnapshotLines(checkout.pricing_snapshot);
      const directBuy = this.isDirectBuySnapshot(checkout.pricing_snapshot);
      let cartItems: CartItem[] = [];
      if (!directBuy) {
        const cartRows = (await manager.query(
          `SELECT id FROM commerce.carts
           WHERE id = $1 AND owner_user_id = $2
             AND status = 'ACTIVE' AND expires_at > NOW()
           FOR UPDATE`,
          [checkout.cart_id, userId],
        )) as Array<{ id: string }>;
        if (!cartRows[0]) {
          throw new ConflictException({
            code: 'CART_CHANGED_DURING_CHECKOUT',
            message:
              'The active cart is no longer available. Request a new quote.',
          });
        }
        const selectedCartItemIds = this.getSelectedCartItemIds(
          checkout.pricing_snapshot,
        );
        cartItems = (await manager.query(
          `SELECT id, sku_id, quantity
           FROM commerce.cart_items
           WHERE cart_id = $1
             AND id = ANY($2::uuid[])
           ORDER BY sku_id
           FOR UPDATE`,
          [checkout.cart_id, selectedCartItemIds],
        )) as CartItem[];
        const sortedSaved = [...savedLines].sort((left, right) =>
          left.skuId.localeCompare(right.skuId),
        );
        if (
          cartItems.length === 0 ||
          cartItems.length !== sortedSaved.length ||
          cartItems.some((item) => !selectedCartItemIds.includes(item.id)) ||
          cartItems.some(
            (item, index) =>
              item.sku_id !== sortedSaved[index].skuId ||
              Number(item.quantity) !== sortedSaved[index].quantity,
          )
        ) {
          throw new ConflictException({
            code: 'CART_CHANGED_DURING_CHECKOUT',
            message: 'Cart items changed after the quote. Request a new quote.',
          });
        }
      }
      const snapshotSubtotal = savedLines.reduce(
        (sum, line) => sum + BigInt(line.lineTotalAmount),
        0n,
      );
      if (
        snapshotSubtotal.toString() !== checkout.subtotal_amount ||
        BigInt(checkout.discount_amount) > snapshotSubtotal ||
        (snapshotSubtotal - BigInt(checkout.discount_amount)).toString() !==
          checkout.total_amount
      ) {
        throw new BadRequestException({
          code: 'CHECKOUT_SNAPSHOT_INVALID',
          message:
            'The checkout pricing snapshot does not match its stored totals.',
        });
      }

      const reservationItems: InventoryReservationItem[] = [];
      const orderLines: EnrichedOrderLine[] = [];
      const linesToConfirm = directBuy
        ? savedLines.map((line) => ({
            sku_id: line.skuId,
            quantity: line.quantity,
          }))
        : cartItems;
      for (const item of linesToConfirm) {
        const sku = await this.catalog.getActiveSku(item.sku_id);
        assertNotSellerPurchase(userId, sku);
        const savedLine = savedLines.find((line) => line.skuId === item.sku_id);
        if (!savedLine || savedLine.unitPriceAmount !== sku.unitPriceAmount) {
          throw new ConflictException({
            code: 'PRICE_CHANGED_DURING_CHECKOUT',
            message: `The price for SKU ${item.sku_id} changed after the quote. Request a new quote.`,
            details: { skuId: item.sku_id },
          });
        }
        if (
          sku.availableStock !== undefined &&
          sku.availableStock < Number(item.quantity)
        ) {
          throw new ConflictException({
            code: 'INSUFFICIENT_STOCK',
            message: `There is not enough available stock for SKU ${item.sku_id}.`,
            details: {
              skuId: item.sku_id,
              requestedQuantity: Number(item.quantity),
              availableQuantity: sku.availableStock,
            },
          });
        }
        reservationItems.push({
          skuId: item.sku_id,
          quantity: Number(item.quantity),
        });
        orderLines.push({
          orderItemRef: randomUUID(),
          skuId: item.sku_id,
          quantity: Number(item.quantity),
          unitPriceAmount: savedLine.unitPriceAmount,
          lineTotalAmount: savedLine.lineTotalAmount,
          productSnapshot: {
            ...(savedLine.productSnapshot ?? {}),
            ...sku.productSnapshot,
          },
        });
      }

      const orderId = randomUUID();
      const reservationLines = reservationItems.map((item, index) => ({
        ...item,
        orderItemRef: orderLines[index].orderItemRef,
      }));
      let reservation;
      try {
        reservation = await this.fulfillment.reserve(
          checkoutSessionId,
          userId,
          reservationLines,
          undefined,
          orderId,
        );
      } catch (error) {
        if (error instanceof ConflictException) {
          await manager.query(
            `UPDATE commerce.checkout_sessions
             SET status = 'CANCELLED', updated_at = NOW()
             WHERE id = $1`,
            [checkoutSessionId],
          );
          await this.releasePromotion(manager, checkoutSessionId);
          return { failure: error };
        }
        throw error;
      }

      const updateResult = await manager.query(
        `UPDATE commerce.checkout_sessions
         SET address_snapshot = $2::jsonb,
             payment_method = $3,
             confirmation_hash = $4,
             inventory_reservation_id = $1::uuid,
             inventory_reservation_expires_at = $5,
             inventory_reservation_status = 'RESERVED',
             expires_at = GREATEST(expires_at, $5::timestamptz),
             updated_at = NOW()
         WHERE id = $6
         RETURNING id, buyer_user_id, cart_id, status, expires_at,
           expires_at <= NOW() AS is_expired, address_snapshot,
           pricing_snapshot, subtotal_amount, discount_amount, shipping_amount,
           total_amount, payment_method, confirmation_hash, inventory_reservation_id,
           inventory_reservation_expires_at, inventory_reservation_status`,
        [
          reservation.reservationId,
          JSON.stringify(address),
          paymentMethod,
          confirmationHash,
          reservation.expiresAt,
          checkoutSessionId,
        ],
      );
      const savedRows = resultRows<CheckoutRow>(updateResult);
      await this.createOrderIfNotExists(manager, {
        orderId,
        userId,
        checkoutSessionId,
        checkout: savedRows[0],
        address,
        paymentMethod,
        paymentDeadline:
          paymentMethod === 'CASH_ON_DELIVERY' ? null : reservation.expiresAt,
        lines: orderLines,
      });
      if (paymentMethod === 'CASH_ON_DELIVERY') {
        const allocation = reservation.allocations?.[0];
        if (!allocation) {
          throw new ConflictException({
            code: 'INVENTORY_ALLOCATION_NOT_READY',
            message: 'Inventory allocation is not ready for shipment creation.',
          });
        }
        await this.fulfillment.createShipment(
          {
            orderId,
            warehouseId: allocation.warehouseId,
            carrier: 'GHN',
            serviceType: 'STANDARD',
            shippingFee: Number(savedRows[0].shipping_amount ?? 0),
            address,
            parcel: {
              itemCount: orderLines.reduce(
                (sum, line) => sum + line.quantity,
                0,
              ),
            },
          },
          `cod-checkout:${checkoutSessionId}`,
        );
      }
      return this.toResponse(savedRows[0], orderId);
    });

    if ('failure' in result) throw result.failure;
    return result;
  }

  private normalizeAddress(address: CheckoutAddressDto): CheckoutAddressDto {
    const trim = (value: string | undefined) => value?.trim() ?? '';
    return {
      recipientName: trim(address.recipientName),
      phone: trim(address.phone),
      addressLine1: trim(address.addressLine1),
      addressLine2: trim(address.addressLine2),
      district: trim(address.district),
      city: trim(address.city),
      postalCode: trim(address.postalCode),
      countryCode: trim(address.countryCode),
    };
  }

  private isDirectBuySnapshot(
    snapshot: Record<string, unknown> | string,
  ): boolean {
    let parsed: Record<string, unknown>;
    try {
      parsed =
        typeof snapshot === 'string'
          ? (JSON.parse(snapshot) as Record<string, unknown>)
          : snapshot;
    } catch {
      throw new BadRequestException({
        code: 'CHECKOUT_SNAPSHOT_INVALID',
        message: 'The checkout pricing snapshot is invalid.',
      });
    }
    return Boolean(parsed.directBuy);
  }

  private getSnapshotLines(
    snapshot: Record<string, unknown> | string,
  ): SnapshotLine[] {
    let parsed: Record<string, unknown>;
    try {
      parsed =
        typeof snapshot === 'string'
          ? (JSON.parse(snapshot) as Record<string, unknown>)
          : snapshot;
    } catch {
      throw new BadRequestException({
        code: 'CHECKOUT_SNAPSHOT_INVALID',
        message: 'The checkout pricing snapshot is invalid.',
      });
    }

    if (!Array.isArray(parsed.lines)) {
      throw new BadRequestException({
        code: 'CHECKOUT_SNAPSHOT_INVALID',
        message: 'The checkout pricing snapshot does not contain item lines.',
      });
    }
    const lines = parsed.lines;
    if (
      lines.some((line) => {
        if (!line || typeof line !== 'object' || Array.isArray(line))
          return true;
        const item = line as Record<string, unknown>;
        return (
          typeof item.skuId !== 'string' ||
          item.skuId.length === 0 ||
          typeof item.quantity !== 'number' ||
          !Number.isSafeInteger(item.quantity) ||
          item.quantity < 1 ||
          typeof item.unitPriceAmount !== 'string' ||
          !/^(0|[1-9]\d*)$/.test(item.unitPriceAmount) ||
          typeof item.lineTotalAmount !== 'string' ||
          !/^(0|[1-9]\d*)$/.test(item.lineTotalAmount) ||
          BigInt(item.unitPriceAmount) * BigInt(item.quantity) !==
            BigInt(item.lineTotalAmount)
        );
      })
    ) {
      throw new BadRequestException({
        code: 'CHECKOUT_SNAPSHOT_INVALID',
        message: 'The checkout pricing snapshot contains an invalid item line.',
      });
    }
    return lines as SnapshotLine[];
  }

  private getSelectedCartItemIds(
    snapshot: Record<string, unknown> | string,
  ): string[] {
    let parsed: Record<string, unknown>;
    try {
      parsed =
        typeof snapshot === 'string'
          ? (JSON.parse(snapshot) as Record<string, unknown>)
          : snapshot;
    } catch {
      throw new BadRequestException({
        code: 'CHECKOUT_SNAPSHOT_INVALID',
        message: 'The checkout pricing snapshot is invalid.',
      });
    }
    const ids = parsed.selectedCartItemIds;
    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.some((id) => typeof id !== 'string' || !id.trim())
    ) {
      throw new BadRequestException({
        code: 'CHECKOUT_SNAPSHOT_INVALID',
        message: 'The checkout selection snapshot is invalid.',
      });
    }
    return ids as string[];
  }

  private async findOrderId(
    manager: EntityManager,
    checkoutSessionId: string,
  ): Promise<string | null> {
    const rows = (await manager.query(
      `SELECT id FROM commerce.orders WHERE checkout_session_id = $1 LIMIT 1`,
      [checkoutSessionId],
    )) as Array<{ id: string }>;
    return rows[0]?.id ?? null;
  }

  private async createOrderIfNotExists(
    manager: EntityManager,
    input: {
      orderId: string;
      userId: string;
      checkoutSessionId: string;
      checkout: CheckoutRow;
      address: CheckoutAddressDto;
      paymentMethod: string;
      paymentDeadline: string | null;
      lines: EnrichedOrderLine[];
    },
  ): Promise<string> {
    const existingOrderId = await this.findOrderId(
      manager,
      input.checkoutSessionId,
    );
    if (existingOrderId) return existingOrderId;

    const orderId = input.orderId;
    const orderNumber = this.generateOrderNumber(input.checkoutSessionId);
    const pricingSnapshotJson =
      typeof input.checkout.pricing_snapshot === 'string'
        ? input.checkout.pricing_snapshot
        : JSON.stringify(input.checkout.pricing_snapshot);

    await manager.query(
      `INSERT INTO commerce.orders (
         id, order_number, buyer_user_id, checkout_session_id,
         source_type, source_key, source_id, status, payment_status,
         payment_method, currency_code, address_snapshot, pricing_snapshot,
         subtotal_amount, discount_amount, shipping_amount, tax_amount,
         total_amount, payment_deadline
       )
       VALUES (
         $1, $2, $3, $4::uuid,
         'DIRECT', $4, NULL, 'PENDING_PAYMENT', 'UNPAID',
         $5, 'VND', $6::jsonb, $7::jsonb,
         $8, $9, 0, 0,
         $10, $11
       )`,
      [
        orderId,
        orderNumber,
        input.userId,
        input.checkoutSessionId,
        input.paymentMethod,
        JSON.stringify(input.address),
        pricingSnapshotJson,
        input.checkout.subtotal_amount,
        input.checkout.discount_amount,
        input.checkout.total_amount,
        input.paymentDeadline,
      ],
    );

    for (const line of input.lines) {
      const rawProductId =
        typeof line.productSnapshot.productId === 'string'
          ? line.productSnapshot.productId.trim()
          : '';
      const productId = UUID_PATTERN.test(rawProductId) ? rawProductId : null;
      const rawSellerId =
        typeof line.productSnapshot.sellerId === 'string'
          ? line.productSnapshot.sellerId.trim()
          : typeof line.productSnapshot.shopId === 'string'
            ? line.productSnapshot.shopId.trim()
            : '';
      const sellerId = UUID_PATTERN.test(rawSellerId) ? rawSellerId : null;

      await manager.query(
        `INSERT INTO commerce.order_items (
           id, order_id, product_id, seller_id, sku_id, product_snapshot,
           quantity, unit_price_amount, discount_amount, line_total_amount
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, 0, $9)`,
        [
          line.orderItemRef,
          orderId,
          productId,
          sellerId,
          line.skuId,
          JSON.stringify(line.productSnapshot),
          line.quantity,
          line.unitPriceAmount,
          line.lineTotalAmount,
        ],
      );
    }

    await manager.query(
      `INSERT INTO commerce.order_status_history (
         id, order_id, previous_status, new_status, reason_code, metadata
       )
       VALUES ($1, $2, NULL, 'PENDING_PAYMENT', 'CHECKOUT_CONFIRMED', $3::jsonb)`,
      [
        randomUUID(),
        orderId,
        JSON.stringify({
          checkoutSessionId: input.checkoutSessionId,
          paymentMethod: input.paymentMethod,
        }),
      ],
    );

    await manager.query(
      `INSERT INTO commerce.outbox_events (
         id, event_type, aggregate_type, aggregate_id, payload
       )
       VALUES ($1, 'commerce.order.created', 'ORDER', $2, $3::jsonb)`,
      [
        randomUUID(),
        orderId,
        JSON.stringify({
          orderId,
          orderNumber,
          buyerUserId: input.userId,
          checkoutSessionId: input.checkoutSessionId,
          subtotalAmount: input.checkout.subtotal_amount,
          discountAmount: input.checkout.discount_amount,
          totalAmount: input.checkout.total_amount,
          currencyCode: 'VND',
          paymentMethod: input.paymentMethod,
          shopIds: Array.from(
            new Set(
              input.lines
                .map((line) => line.productSnapshot.shopId)
                .filter(
                  (shopId): shopId is string => typeof shopId === 'string',
                ),
            ),
          ),
          items: input.lines.map((line) => ({
            skuId: line.skuId,
            productId: line.productSnapshot.productId ?? null,
            sellerId: line.productSnapshot.shopId ?? null,
            productName: line.productSnapshot.name ?? null,
            skuCode: line.productSnapshot.skuCode ?? null,
            quantity: line.quantity,
            lineTotalAmount: line.lineTotalAmount,
          })),
        }),
      ],
    );

    return orderId;
  }

  private generateOrderNumber(checkoutSessionId: string): string {
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const sessionPrefix = checkoutSessionId
      .replace(/-/g, '')
      .slice(0, 8)
      .toUpperCase();
    const suffix = randomBytes(2).toString('hex').toUpperCase();
    return `ORD-${dateStamp}-${sessionPrefix}-${suffix}`.slice(0, 40);
  }

  private async releasePromotion(
    manager: EntityManager,
    checkoutSessionId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'RELEASED', released_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [checkoutSessionId],
    );
  }

  private toResponse(row: CheckoutRow, orderId: string | null = null) {
    return {
      checkoutSessionId: row.id,
      orderId: orderId ?? row.order_id ?? null,
      status: row.status,
      expiresAt: row.expires_at,
      address:
        typeof row.address_snapshot === 'string'
          ? JSON.parse(row.address_snapshot)
          : row.address_snapshot,
      paymentMethod: row.payment_method,
      inventoryReservation: {
        reservationId: row.inventory_reservation_id,
        expiresAt: row.inventory_reservation_expires_at,
        status: row.inventory_reservation_status,
      },
      pricing:
        typeof row.pricing_snapshot === 'string'
          ? JSON.parse(row.pricing_snapshot)
          : row.pricing_snapshot,
      totals: {
        subtotalAmount: row.subtotal_amount,
        discountAmount: row.discount_amount,
        totalAmount: row.total_amount,
        currencyCode: 'VND',
      },
    };
  }
}

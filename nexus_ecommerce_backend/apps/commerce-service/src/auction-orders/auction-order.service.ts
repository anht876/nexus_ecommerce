import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CatalogSkuClient } from '../cart/catalog-sku.client.js';
import type { CheckoutAddressDto } from '../checkout/dto/confirm-checkout.dto.js';

interface AuctionOrderRequest {
  auction_id: string;
  buyer_user_id: string;
  seller_user_id: string;
  product_id: string;
  sku_id: string;
  quantity: number;
  final_price: string;
  payment_deadline: Date | string;
  order_id: string | null;
  status: string;
  is_expired: boolean;
}

@Injectable()
export class AuctionOrderService {
  constructor(
    private readonly db: DataSource,
    private readonly catalog: CatalogSkuClient,
  ) {}

  async createOrder(
    buyerId: string,
    auctionId: string,
    address: CheckoutAddressDto,
  ) {
    const requests = (await this.db.query(
      `SELECT auction_id, buyer_user_id, seller_user_id, product_id, sku_id,
              quantity, final_price, payment_deadline, order_id, status,
              payment_deadline <= NOW() AS is_expired
       FROM commerce.auction_order_requests WHERE auction_id=$1`,
      [auctionId],
    )) as AuctionOrderRequest[];
    const request = requests[0];
    if (!request || request.buyer_user_id !== buyerId) {
      throw new NotFoundException({
        code: 'AUCTION_ORDER_NOT_FOUND',
        message: 'The auction order request was not found.',
      });
    }
    if (
      request.status === 'TIMED_OUT' ||
      request.status === 'RESERVATION_FAILED'
    ) {
      throw new ConflictException({
        code: 'AUCTION_ORDER_DEADLINE_PASSED',
        message: 'The auction order can no longer be created.',
      });
    }
    if (request.order_id) {
      return { auctionId, orderId: request.order_id, status: request.status };
    }
    if (request.status !== 'AWAITING_ADDRESS' || request.is_expired) {
      throw new ConflictException({
        code: 'AUCTION_ORDER_DEADLINE_PASSED',
        message: 'The auction order can no longer be created.',
      });
    }

    const normalizedAddress = this.normalizeAddress(address);
    const sku = await this.catalog.getActiveSku(request.sku_id);
    const snapshotProductId = sku.productSnapshot.productId;
    if (snapshotProductId !== request.product_id) {
      throw new ConflictException({
        code: 'AUCTION_PRODUCT_CHANGED',
        message: 'The auction SKU no longer matches its product.',
      });
    }
    const finalPrice = this.normalizeVndAmount(request.final_price);
    if (!finalPrice) {
      throw new ConflictException({
        code: 'AUCTION_PRICE_CURRENCY_INVALID',
        message: 'The VND auction price must be a whole number.',
      });
    }
    const orderId = randomUUID();
    const orderNumber = `AUC-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${orderId.slice(0, 8).toUpperCase()}`;
    const pricing = {
      sourceType: 'AUCTION',
      auctionId,
      finalPrice,
      currencyCode: 'VND',
      lines: [
        {
          skuId: request.sku_id,
          quantity: 1,
          unitPriceAmount: finalPrice,
          lineTotalAmount: finalPrice,
        },
      ],
    };

    return this.db.transaction(async (manager) => {
      const locked = (await manager.query(
        `SELECT auction_id, buyer_user_id, seller_user_id, product_id, sku_id,
                quantity, final_price, payment_deadline, order_id, status,
                payment_deadline <= NOW() AS is_expired
         FROM commerce.auction_order_requests
         WHERE auction_id=$1 FOR UPDATE`,
        [auctionId],
      )) as AuctionOrderRequest[];
      const current = locked[0];
      if (!current || current.buyer_user_id !== buyerId) {
        throw new NotFoundException({
          code: 'AUCTION_ORDER_NOT_FOUND',
          message: 'The auction order request was not found.',
        });
      }
      if (current.order_id) {
        return { auctionId, orderId: current.order_id, status: current.status };
      }
      if (current.status !== 'AWAITING_ADDRESS' || current.is_expired) {
        throw new ConflictException({
          code: 'AUCTION_ORDER_DEADLINE_PASSED',
          message: 'The auction order can no longer be created.',
        });
      }
      await manager.query(
        `INSERT INTO commerce.orders (
           id, order_number, buyer_user_id, source_type, source_key, source_id,
           status, payment_status, payment_method, currency_code,
           address_snapshot, pricing_snapshot, subtotal_amount, discount_amount,
           shipping_amount, tax_amount, total_amount, payment_deadline
         ) VALUES ($1,$2,$3,'AUCTION',$4,$4,'PENDING_PAYMENT','PENDING','PAYOS','VND',
                   $5::jsonb,$6::jsonb,$7,0,0,0,$7,$8)`,
        [
          orderId,
          orderNumber,
          buyerId,
          auctionId,
          JSON.stringify(normalizedAddress),
          JSON.stringify(pricing),
          finalPrice,
          current.payment_deadline,
        ],
      );
      await manager.query(
        `INSERT INTO commerce.order_items (
           id, order_id, product_id, sku_id, seller_id, product_snapshot,
           quantity, unit_price_amount, discount_amount, line_total_amount
         ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,1,$7,0,$7)`,
        [
          randomUUID(),
          orderId,
          current.product_id,
          current.sku_id,
          current.seller_user_id,
          JSON.stringify(sku.productSnapshot),
          finalPrice,
        ],
      );
      await manager.query(
        `UPDATE commerce.auction_order_requests
         SET address_snapshot=$2::jsonb, order_id=$3, status='ORDER_CREATED', updated_at=NOW()
         WHERE auction_id=$1`,
        [auctionId, JSON.stringify(normalizedAddress), orderId],
      );
      await manager.query(
        `INSERT INTO commerce.event_outbox (id,event_type,event_version,aggregate_id,payload)
         VALUES ($1,'OrderCreated',1,$2,$3::jsonb)`,
        [
          randomUUID(),
          orderId,
          JSON.stringify({
            orderId,
            source: { type: 'AUCTION', auctionId },
          }),
        ],
      );
      return { auctionId, orderId, orderNumber, status: 'ORDER_CREATED' };
    });
  }

  private normalizeAddress(address: CheckoutAddressDto): CheckoutAddressDto {
    return {
      recipientName: address.recipientName.trim(),
      phone: address.phone.trim(),
      addressLine1: address.addressLine1.trim(),
      addressLine2: address.addressLine2?.trim(),
      district: address.district.trim(),
      city: address.city.trim(),
      postalCode: address.postalCode.trim(),
      countryCode: address.countryCode.trim().toUpperCase(),
    };
  }

  private normalizeVndAmount(value: string): string | null {
    const match = /^(0|[1-9]\d*)(?:\.(0{1,2}))?$/.exec(value);
    return match ? match[1] : null;
  }
}

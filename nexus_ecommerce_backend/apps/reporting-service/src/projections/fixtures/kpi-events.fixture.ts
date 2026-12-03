import { DomainEventDto } from '../dto/domain-event.dto.js';

export const fixtureDomainEvents: DomainEventDto[] = [
  // 1. User registrations
  {
    eventId: 'evt-user-reg-001',
    eventType: 'identity.user.registered',
    aggregateId: 'usr-buyer-001',
    occurredAt: '2026-10-22T08:00:00.000Z',
    payload: {
      userId: 'usr-buyer-001',
      email: 'buyer1@nexus.local',
      role: 'BUYER',
    },
  },
  {
    eventId: 'evt-user-reg-002',
    eventType: 'identity.user.registered',
    aggregateId: 'usr-buyer-002',
    occurredAt: '2026-10-22T08:15:00.000Z',
    payload: {
      userId: 'usr-buyer-002',
      email: 'buyer2@nexus.local',
      role: 'BUYER',
    },
  },

  // 2. Active Products catalogue
  {
    eventId: 'evt-prod-act-001',
    eventType: 'catalog.product.activated',
    aggregateId: 'prod-001',
    occurredAt: '2026-10-22T08:30:00.000Z',
    payload: {
      productId: 'prod-001',
      skuId: 'sku-keyboard-rgb',
      title: 'Bàn phím cơ Nexus Pro',
      priceAmount: '1200000',
    },
  },
  {
    eventId: 'evt-prod-act-002',
    eventType: 'catalog.product.activated',
    aggregateId: 'prod-002',
    occurredAt: '2026-10-22T08:35:00.000Z',
    payload: {
      productId: 'prod-002',
      skuId: 'sku-mouse-wireless',
      title: 'Chuột không dây Nexus Air',
      priceAmount: '450000',
    },
  },

  // 3. Order 1: Created -> Paid -> Shipped -> Delivered
  {
    eventId: 'evt-order-cre-001',
    eventType: 'commerce.order.created',
    aggregateId: 'ord-001',
    occurredAt: '2026-10-22T09:00:00.000Z',
    payload: {
      orderId: 'ord-001',
      orderNumber: 'ORD-20261022-001',
      buyerUserId: 'usr-buyer-001',
      shopId: 'shop-tech-store',
      totalAmount: '1200000',
      currencyCode: 'VND',
      itemCount: 1,
    },
  },
  {
    eventId: 'evt-payment-suc-001',
    eventType: 'commerce.payment.succeeded',
    aggregateId: 'ord-001',
    occurredAt: '2026-10-22T09:05:00.000Z',
    payload: {
      orderId: 'ord-001',
      paymentId: 'pay-001',
      buyerUserId: 'usr-buyer-001',
      shopId: 'shop-tech-store',
      amount: '1200000',
      currencyCode: 'VND',
      paymentMethod: 'CARD',
    },
  },
  {
    eventId: 'evt-delivery-upd-001',
    eventType: 'fulfillment.delivery.updated',
    aggregateId: 'ord-001',
    occurredAt: '2026-10-22T10:00:00.000Z',
    payload: {
      orderId: 'ord-001',
      deliveryId: 'del-001',
      status: 'IN_TRANSIT',
      provider: 'GHN',
    },
  },
  {
    eventId: 'evt-delivery-upd-002',
    eventType: 'fulfillment.delivery.updated',
    aggregateId: 'ord-001',
    occurredAt: '2026-10-22T11:00:00.000Z',
    payload: {
      orderId: 'ord-001',
      deliveryId: 'del-001',
      status: 'DELIVERED',
      provider: 'GHN',
    },
  },

  // 4. Order 2: Created -> Payment FAILED (Reversal test case)
  {
    eventId: 'evt-order-cre-002',
    eventType: 'commerce.order.created',
    aggregateId: 'ord-002',
    occurredAt: '2026-10-22T09:10:00.000Z',
    payload: {
      orderId: 'ord-002',
      orderNumber: 'ORD-20261022-002',
      buyerUserId: 'usr-buyer-002',
      shopId: 'shop-tech-store',
      totalAmount: '450000',
      currencyCode: 'VND',
      itemCount: 1,
    },
  },
  {
    eventId: 'evt-payment-fai-001',
    eventType: 'commerce.payment.failed',
    aggregateId: 'ord-002',
    occurredAt: '2026-10-22T09:12:00.000Z',
    payload: {
      orderId: 'ord-002',
      paymentId: 'pay-002',
      buyerUserId: 'usr-buyer-002',
      shopId: 'shop-tech-store',
      amount: '450000',
      currencyCode: 'VND',
      failureCode: 'INSUFFICIENT_FUNDS',
    },
  },

  // 5. Order 3: Created -> Paid -> Partial REFUND (Reversal test case)
  {
    eventId: 'evt-order-cre-003',
    eventType: 'commerce.order.created',
    aggregateId: 'ord-003',
    occurredAt: '2026-10-22T09:20:00.000Z',
    payload: {
      orderId: 'ord-003',
      orderNumber: 'ORD-20261022-003',
      buyerUserId: 'usr-buyer-001',
      shopId: 'shop-tech-store',
      totalAmount: '800000',
      currencyCode: 'VND',
      itemCount: 2,
    },
  },
  {
    eventId: 'evt-payment-suc-003',
    eventType: 'commerce.payment.succeeded',
    aggregateId: 'ord-003',
    occurredAt: '2026-10-22T09:22:00.000Z',
    payload: {
      orderId: 'ord-003',
      paymentId: 'pay-003',
      buyerUserId: 'usr-buyer-001',
      shopId: 'shop-tech-store',
      amount: '800000',
      currencyCode: 'VND',
      paymentMethod: 'E_WALLET',
    },
  },
  {
    eventId: 'evt-refund-suc-001',
    eventType: 'commerce.refund.succeeded',
    aggregateId: 'ord-003',
    occurredAt: '2026-10-22T09:40:00.000Z',
    payload: {
      orderId: 'ord-003',
      refundId: 'ref-001',
      buyerUserId: 'usr-buyer-001',
      shopId: 'shop-tech-store',
      amount: '300000',
      currencyCode: 'VND',
      reasonCode: 'ITEM_DEFECTIVE',
    },
  },

  // 6. Order 4: Created -> CANCELLED (Reversal test case)
  {
    eventId: 'evt-order-cre-004',
    eventType: 'commerce.order.created',
    aggregateId: 'ord-004',
    occurredAt: '2026-10-22T10:10:00.000Z',
    payload: {
      orderId: 'ord-004',
      orderNumber: 'ORD-20261022-004',
      buyerUserId: 'usr-buyer-002',
      shopId: 'shop-apparel',
      totalAmount: '500000',
      currencyCode: 'VND',
      itemCount: 1,
    },
  },
  {
    eventId: 'evt-order-can-001',
    eventType: 'commerce.order.cancelled',
    aggregateId: 'ord-004',
    occurredAt: '2026-10-22T10:15:00.000Z',
    payload: {
      orderId: 'ord-004',
      buyerUserId: 'usr-buyer-002',
      shopId: 'shop-apparel',
      totalAmount: '500000',
      reason: 'BUYER_CHANGE_OF_MIND',
    },
  },

  // 7. Auction and Bids
  {
    eventId: 'evt-auction-cre-001',
    eventType: 'auction.auction.created',
    aggregateId: 'auc-001',
    occurredAt: '2026-10-22T10:30:00.000Z',
    payload: {
      auctionId: 'auc-001',
      title: 'Đấu giá máy chơi game Vintage',
      startPrice: '1000000',
      currencyCode: 'VND',
    },
  },
  {
    eventId: 'evt-auction-bid-001',
    eventType: 'auction.bid.placed',
    aggregateId: 'auc-001',
    occurredAt: '2026-10-22T10:45:00.000Z',
    payload: {
      auctionId: 'auc-001',
      bidId: 'bid-001',
      bidderUserId: 'usr-buyer-001',
      bidAmount: '1500000',
      currencyCode: 'VND',
    },
  },
  {
    eventId: 'evt-auction-bid-002',
    eventType: 'auction.bid.placed',
    aggregateId: 'auc-001',
    occurredAt: '2026-10-22T11:15:00.000Z',
    payload: {
      auctionId: 'auc-001',
      bidId: 'bid-002',
      bidderUserId: 'usr-buyer-002',
      bidAmount: '2000000',
      currencyCode: 'VND',
    },
  },
];

// Replay fixture to test duplicate handling / idempotency
export const fixtureDuplicateEvents: DomainEventDto[] = [
  // Exact replay of Order 1 payment
  {
    eventId: 'evt-payment-suc-001',
    eventType: 'commerce.payment.succeeded',
    aggregateId: 'ord-001',
    occurredAt: '2026-10-22T09:05:00.000Z',
    payload: {
      orderId: 'ord-001',
      paymentId: 'pay-001',
      amount: '1200000',
    },
  },
  // Exact replay of Order 3 refund
  {
    eventId: 'evt-refund-suc-001',
    eventType: 'commerce.refund.succeeded',
    aggregateId: 'ord-003',
    occurredAt: '2026-10-22T09:40:00.000Z',
    payload: {
      orderId: 'ord-003',
      refundId: 'ref-001',
      amount: '300000',
    },
  },
];

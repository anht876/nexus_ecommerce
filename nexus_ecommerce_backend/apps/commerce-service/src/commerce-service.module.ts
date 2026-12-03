import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CartCleanupService } from './cart/cart-cleanup.service.js';
import { CatalogSkuClient } from './cart/catalog-sku.client.js';
import { CartController } from './cart/cart.controller.js';
import { CartIdentityGuard } from './cart/cart-identity.guard.js';
import { CartService } from './cart/cart.service.js';
import { CheckoutController } from './checkout/checkout.controller.js';
import { CheckoutLifecycleController } from './checkout/checkout-lifecycle.controller.js';
import { CheckoutLifecycleService } from './checkout/checkout-lifecycle.service.js';
import { CheckoutPricingService } from './checkout/checkout-pricing.service.js';
import { CheckoutConfirmationService } from './checkout/checkout-confirmation.service.js';
import { FulfillmentInventoryClient } from './checkout/fulfillment-inventory.client.js';
import { MockPaymentProvider } from './payments/mock-payment.provider.js';
import { PayOSPaymentProvider } from './payments/payos-payment.provider.js';
import { PAYMENT_PROVIDER } from './payments/payment-provider.js';
import { resolvePaymentProvider } from './payments/payment-provider-resolver.js';
import { PaymentIntentsController } from './payments/payment-intents.controller.js';
import { PaymentIntentsService } from './payments/payment-intents.service.js';
import { PaymentWebhookService } from './payments/payment-webhook.service.js';
import { PaymentWebhooksController } from './payments/payment-webhooks.controller.js';
import { OrderPaymentOperationsController } from './payments/order-payment-operations.controller.js';
import { OrderPaymentOperationsService } from './payments/order-payment-operations.service.js';
import { CommerceServiceController } from './commerce-service.controller.js';
import { CommerceServiceService } from './commerce-service.service.js';
import { CommerceHealthController } from './health/commerce-health.controller.js';
import {
  DefaultInvoiceRenderer,
  INVOICE_RENDERER,
} from './invoices/invoice-renderer.js';
import {
  INVOICE_STORAGE,
  LocalInvoiceStorage,
} from './invoices/invoice-storage.js';
import { InvoicesController } from './invoices/invoices.controller.js';
import { InvoicesService } from './invoices/invoices.service.js';
import { PromotionsController } from './promotions/promotions.controller.js';
import { PromotionsService } from './promotions/promotions.service.js';
import { VouchersController } from './promotions/vouchers.controller.js';
import { SellerOrdersController } from './seller/seller-orders.controller.js';
import { SellerOrdersService } from './seller/seller-orders.service.js';
import { BuyerOrdersController } from './buyer/buyer-orders.controller.js';
import { BuyerOrdersService } from './buyer/buyer-orders.service.js';
import { SellerDashboardController } from './seller/seller-dashboard.controller.js';
import { SellerDashboardService } from './seller/seller-dashboard.service.js';
import { SellerInventoryController } from './seller/seller-inventory.controller.js';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { AuctionOrderAddressController } from './auction-orders/auction-order-address.controller.js';
import { AuctionOrderService } from './auction-orders/auction-order.service.js';
import { AuctionOrdersConsumerService } from './auction-orders/auction-orders.consumer.service.js';
import { CommerceEventOutboxRelayService } from './auction-orders/commerce-event-outbox-relay.service.js';
import { CommerceInventoryOutboxRelayService } from './auction-orders/commerce-inventory-outbox.relay.service.js';
import { CommerceOrderCompletedOutboxRelayService } from './auction-orders/commerce-order-completed.outbox.relay.service.js';
import { WalletController } from './wallet/wallet.controller.js';
import { AuctionDepositController } from './wallet/auction-deposit.controller.js';
import { WalletService } from './wallet/wallet.service.js';
import { AuctionDepositGuard } from './wallet/auction-deposit.guard.js';
import { AdminOrdersController } from './admin/admin-orders.controller.js';
import { AdminOrdersService } from './admin/admin-orders.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    ScheduleModule.forRoot(),
    RabbitMQModule.forRoot(),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
      }),
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('COMMERCE_DATABASE_URL'),
        schema: 'commerce',
        entities: [],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
  ],
  controllers: [
    CommerceServiceController,
    CartController,
    CheckoutController,
    CheckoutLifecycleController,
    PromotionsController,
    VouchersController,
    PaymentIntentsController,
    PaymentWebhooksController,
    OrderPaymentOperationsController,
    CommerceHealthController,
    InvoicesController,
    SellerOrdersController,
    BuyerOrdersController,
    SellerDashboardController,
    SellerInventoryController,
    AuctionOrderAddressController,
    WalletController,
    AuctionDepositController,
    AdminOrdersController,
  ],
  providers: [
    CommerceServiceService,
    CartService,
    SellerOrdersService,
    BuyerOrdersService,
    SellerDashboardService,
    AuctionOrderService,
    AuctionOrdersConsumerService,
    CommerceEventOutboxRelayService,
    CommerceInventoryOutboxRelayService,
    CommerceOrderCompletedOutboxRelayService,
    WalletService,
    AuctionDepositGuard,
    CheckoutPricingService,
    CheckoutConfirmationService,
    CheckoutLifecycleService,
    PromotionsService,
    CartIdentityGuard,
    CatalogSkuClient,
    FulfillmentInventoryClient,
    PaymentIntentsService,
    PaymentWebhookService,
    OrderPaymentOperationsService,
    AdminOrdersService,
    MockPaymentProvider,
    PayOSPaymentProvider,
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService, MockPaymentProvider, PayOSPaymentProvider],
      useFactory: (
        config: ConfigService,
        mockProvider: MockPaymentProvider,
        payosProvider: PayOSPaymentProvider,
      ) => resolvePaymentProvider(config, mockProvider, payosProvider),
    },
    CartCleanupService,
    InvoicesService,
    DefaultInvoiceRenderer,
    {
      provide: INVOICE_RENDERER,
      useExisting: DefaultInvoiceRenderer,
    },
    LocalInvoiceStorage,
    {
      provide: INVOICE_STORAGE,
      useExisting: LocalInvoiceStorage,
    },
  ],
})
export class CommerceServiceModule {
  static getDepositConfig(config: ConfigService) {
    return {
      rate: Number(config.getOrThrow<string>('AUCTION_DEPOSIT_RATE')),
      minAmount: Number(
        config.getOrThrow<string>('AUCTION_DEPOSIT_MIN_AMOUNT'),
      ),
      maxAmount: Number(
        config.getOrThrow<string>('AUCTION_DEPOSIT_MAX_AMOUNT'),
      ),
    };
  }
}

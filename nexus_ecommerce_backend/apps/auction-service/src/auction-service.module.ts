import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { AUCTION_ENTITIES } from './entities/index.js';
import { OutboxModule } from './outbox/outbox.module.js';
import { RabbitMQModule } from '@nexus/rabbitmq';
import { JwtAuthGuard, OptionalJwtAuthGuard } from './jwt-auth.guard.js';
import { OptionalPrivilegeGuard, PrivilegeGuard } from './privilege.guard.js';
import { AuctionServiceController } from './auction-service.controller.js';
import { AuctionServiceService } from './auction-service.service.js';
import { ELIGIBILITY_PORT } from './eligibility/eligibility.port.js';
import { AuctionEligibilityService } from './eligibility/eligibility.service.js';
import { EligibilityProjectionConsumerService } from './eligibility/eligibility-projection-consumer.service.js';
import { AuctionSchedulerService } from './scheduler/auction-scheduler.service.js';
import { AuctionSchedulerMetricsService } from './scheduler/auction-scheduler-metrics.service.js';
import { AuctionSchedulerMetricsController } from './scheduler/auction-scheduler-metrics.controller.js';
import { AuctionSettlementConsumerService } from './settlement/auction-settlement-consumer.service.js';
import { DepositService } from './deposit/deposit.service.js';
import { CommerceWalletClient } from './deposit/commerce-wallet.client.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('AUCTION_DATABASE_URL'),
        entities: AUCTION_ENTITIES,
        synchronize: false,
        migrationsRun: false,
      }),
    }),
    OutboxModule,
    RabbitMQModule.forRoot(),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
      }),
    }),
  ],
  controllers: [AuctionServiceController, AuctionSchedulerMetricsController],
  providers: [
    AuctionServiceService,
    JwtAuthGuard,
    OptionalJwtAuthGuard,
    PrivilegeGuard,
    OptionalPrivilegeGuard,
    AuctionEligibilityService,
    { provide: ELIGIBILITY_PORT, useExisting: AuctionEligibilityService },
    EligibilityProjectionConsumerService,
    AuctionSchedulerService,
    AuctionSchedulerMetricsService,
    AuctionSettlementConsumerService,
    DepositService,
    CommerceWalletClient,
  ],
})
export class AuctionServiceModule {}

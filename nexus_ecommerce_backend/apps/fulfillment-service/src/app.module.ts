import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FulfillmentMessagingModule } from './messaging/fulfillment-messaging.module.js';
import { SecurityModule } from './common/security.module.js';
import { SystemModule } from './common/system.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { ReservationsModule } from './inventory/reservations/reservations.module.js';
import { ShippingModule } from './shipping/shipping.module.js';
import { FULFILLMENT_ENTITIES } from './database/entities/fulfillment.entities.js';
import {
  ShipmentEntity,
  ShipmentEventEntity,
  ShippingQuoteEntity,
} from './database/entities/shipping.entities.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('FULFILLMENT_DATABASE_URL'),
        schema: 'fulfillment',
        entities: [
          ...FULFILLMENT_ENTITIES,
          ShipmentEntity,
          ShipmentEventEntity,
          ShippingQuoteEntity,
        ],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
    SecurityModule,
    SystemModule,
    InventoryModule,
    ReservationsModule,
    ShippingModule,
    FulfillmentMessagingModule,
  ],
})
export class AppModule {}

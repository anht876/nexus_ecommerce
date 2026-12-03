import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from './categories/categories.module.js';
import { ProductsModule } from './products/products.module.js';
import { SearchModule } from './search/search.module.js';
import { SkusModule } from './skus/skus.module.js';
import { SecurityModule } from './common/security.module.js';
import { SystemModule } from './common/system.module.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { CATALOG_ENTITIES } from './database/entities/index.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('CATALOG_DATABASE_URL'),
        schema: 'catalog',
        entities: [...CATALOG_ENTITIES],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
    MessagingModule,
    CategoriesModule,
    ProductsModule,
    SearchModule,
    SkusModule,
    SecurityModule,
    SystemModule,
  ],
})
export class AppModule {}

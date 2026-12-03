import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityModule } from './common/security.module.js';
import { CHAT_ENTITIES } from './database/entities/index.js';
import { resolveChatDatabaseUrl } from './database/database-url.js';
import { ChatModule } from './chat/chat.module.js';
import { ChatHealthController } from './health.controller.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: resolveChatDatabaseUrl({
          CHAT_DATABASE_URL: config.get<string>('CHAT_DATABASE_URL'),
          COMMERCE_DATABASE_URL: config.get<string>('COMMERCE_DATABASE_URL'),
        }),
        entities: [...CHAT_ENTITIES],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
    SecurityModule,
    ChatModule,
  ],
  controllers: [ChatHealthController],
})
export class ChatServiceModule {}

import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityModule } from './common/security.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { RolesModule } from './roles/roles.module.js';
import { ReputationModule } from './reputation/reputation.module.js';
import { SystemModule } from './common/system.module.js';
import { IdentityRealtimeModule } from './common/identity-realtime.module.js';
import { IDENTITY_ENTITIES } from './database/entities/identity.entities.js';
import { IdentityOutboxModule } from './outbox/identity-outbox.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url: config.getOrThrow<string>('IDENTITY_DATABASE_URL'),
        entities: [...IDENTITY_ENTITIES],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
    SecurityModule,
    IdentityRealtimeModule,
    AuthModule,
    UsersModule,
    RolesModule,
    ReputationModule,
    SystemModule,
    IdentityOutboxModule,
  ],
})
export class AppModule {}

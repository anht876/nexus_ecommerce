import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { PrivilegeGuard } from './privilege.guard.js';

/**
 * SecurityModule for Notification Service (mirrors catalog-service).
 * Provides JWT verification (signature only) and privilege-based
 * authorization. Notification does NOT connect to the Identity database.
 */
@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          issuer: config.get<string>('JWT_ISSUER') || 'nexus-identity-service',
          audience: config.get<string>('JWT_AUDIENCE') || 'nexus-client',
        },
      }),
    }),
  ],
  providers: [JwtAuthGuard, PrivilegeGuard],
  exports: [JwtModule, JwtAuthGuard, PrivilegeGuard],
})
export class SecurityModule {}

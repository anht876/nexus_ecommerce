import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { DataEncryptionService } from './data-encryption.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { PrivilegeGuard } from './privilege.guard.js';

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
  providers: [DataEncryptionService, JwtAuthGuard, PrivilegeGuard],
  exports: [JwtModule, DataEncryptionService, JwtAuthGuard, PrivilegeGuard],
})
export class SecurityModule {}

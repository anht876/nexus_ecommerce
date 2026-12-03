import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminReportingController } from './admin/admin-reporting.controller.js';
import { AdminReportingService } from './admin/admin-reporting.service.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { PrivilegeGuard } from './auth/privilege.guard.js';
import { ConsumerController } from './consumer/consumer.controller.js';
import { EventProjectionConsumerService } from './consumer/event-projection-consumer.service.js';
import { ExportsController } from './exports/exports.controller.js';
import { ReportExportService } from './exports/report-export.service.js';
import { KpiController } from './projections/kpi.controller.js';
import { KpiProjectionService } from './projections/kpi-projection.service.js';
import { ReportingServiceController } from './reporting-service.controller.js';
import { ReportingServiceService } from './reporting-service.service.js';
import { SellerReportingController } from './seller/seller-reporting.controller.js';
import { SellerReportingService } from './seller/seller-reporting.service.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret:
          config.get<string>('JWT_SECRET') ||
          'GENERATE_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS',
      }),
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        url:
          config.get<string>('REPORTING_DATABASE_URL') ||
          'postgresql://postgres:1@localhost:5432/nexus_manual_reporting',
        schema: 'reporting',
        entities: [],
        synchronize: false,
        logging: config.get<string>('DB_LOGGING') === 'true',
        retryAttempts: 5,
        retryDelay: 3000,
      }),
    }),
  ],
  controllers: [
    ReportingServiceController,
    KpiController,
    ConsumerController,
    ExportsController,
    AdminReportingController,
    SellerReportingController,
  ],
  providers: [
    ReportingServiceService,
    KpiProjectionService,
    EventProjectionConsumerService,
    ReportExportService,
    AdminReportingService,
    SellerReportingService,
    JwtAuthGuard,
    PrivilegeGuard,
  ],
  exports: [
    KpiProjectionService,
    EventProjectionConsumerService,
    ReportExportService,
    AdminReportingService,
  ],
})
export class ReportingServiceModule {}

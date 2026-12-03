import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { PrivilegeGuard } from '../auth/privilege.guard.js';
import { RequirePrivileges } from '../auth/require-privilege.decorator.js';
import { AdminReportingService } from './admin-reporting.service.js';
import { AdminReportQueryDto } from './dto/admin-report-query.dto.js';

@ApiTags('Admin Reporting & Access Control')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@RequirePrivileges('REPORT.VIEW')
@Controller('admin/reports')
export class AdminReportingController {
  constructor(private readonly adminReportingService: AdminReportingService) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Admin Overview KPI Report',
    description:
      'Provides aggregated business KPIs (GMV, orders, payments, refunds, users, products, auctions, deliveries) with exact BIGINT numeric precision. Requires REPORT.VIEW privilege.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Aggregated report summary with numerical precision guarantees.',
  })
  @ApiResponse({
    status: 400,
    description:
      'Invalid date format, fromDate > toDate, allow-list filter violation, or date range exceeds 90 days cap.',
  })
  @ApiResponse({
    status: 401,
    description: 'Bearer access token is required or expired.',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden: Insufficient privileges. Requires REPORT.VIEW privilege.',
  })
  async getOverview(@Query() query: AdminReportQueryDto) {
    return this.adminReportingService.getOverviewReport(query);
  }

  @Get('daily')
  @ApiOperation({
    summary: 'Admin Paginated Daily Metrics',
    description:
      'Provides calendar-aggregated daily metrics read model with pagination and dimension filtering. Requires REPORT.VIEW privilege.',
  })
  @ApiResponse({
    status: 200,
    description: 'Paginated daily metrics list.',
  })
  @ApiResponse({
    status: 401,
    description: 'Bearer access token is required or expired.',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden: Insufficient privileges. Requires REPORT.VIEW privilege.',
  })
  async getDaily(@Query() query: AdminReportQueryDto) {
    return this.adminReportingService.getDailyReport(query);
  }

  @Get('events')
  @ApiOperation({
    summary: 'Admin Audit Event Log (PII Masked)',
    description:
      'Provides auditable domain events log from reporting read model. All personal identifiers (emails, user IDs) are masked. Requires REPORT.VIEW privilege.',
  })
  @ApiResponse({
    status: 200,
    description: 'Paginated audit event log with sensitive PII masked.',
  })
  @ApiResponse({
    status: 401,
    description: 'Bearer access token is required or expired.',
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden: Insufficient privileges. Requires REPORT.VIEW privilege.',
  })
  async getEvents(@Query() query: AdminReportQueryDto) {
    return this.adminReportingService.getEventsAuditLog(query);
  }
}

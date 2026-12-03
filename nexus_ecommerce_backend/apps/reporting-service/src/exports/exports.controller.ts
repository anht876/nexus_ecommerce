import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import {
  AuthenticatedReportRequest,
  JwtAuthGuard,
} from '../auth/jwt-auth.guard.js';
import { PrivilegeGuard } from '../auth/privilege.guard.js';
import { RequirePrivileges } from '../auth/require-privilege.decorator.js';
import {
  CreateExportJobDto,
  ExportJobsQueryDto,
} from './dto/export-job.dto.js';
import { ReportExportService } from './report-export.service.js';

@ApiTags('Report Export Jobs (Async & Signed URLs)')
@Controller('reports/exports')
export class ExportsController {
  constructor(private readonly exportService: ReportExportService) {}

  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('REPORT.VIEW')
  @ApiOperation({
    summary: 'Enqueue asynchronous report export job with row/date limit caps',
    description:
      'Creates a report export job (DAILY_KPI, ORDERS_SUMMARY, REVENUE_AUDIT). Enforces REPORT.VIEW privilege, max 90 days range, and max 50,000 row limit. Records audit without logging sensitive data.',
  })
  @ApiResponse({
    status: 201,
    description: 'Export job created in PENDING status.',
  })
  @ApiResponse({
    status: 400,
    description:
      'Row limit exceeded (cap 50,000) or date range invalid (cap 90 days).',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized: Bearer token is missing or expired.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Missing REPORT.VIEW privilege.',
  })
  async createJob(
    @Body() dto: CreateExportJobDto,
    @Req() req: AuthenticatedReportRequest,
  ) {
    return this.exportService.createExportJob(dto, req.user);
  }

  @Get()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('REPORT.VIEW')
  @ApiOperation({
    summary: 'List report export jobs',
    description: 'Fetches recent export jobs filtered by status or job type.',
  })
  @ApiResponse({
    status: 200,
    description: 'List of export jobs.',
  })
  async getJobs(@Query() query: ExportJobsQueryDto) {
    return this.exportService.getExportJobs(query);
  }

  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('REPORT.VIEW')
  @ApiOperation({
    summary: 'Get export job details and signed download URL',
    description:
      'Fetches job execution status, storageRef, row count, and time-expiring signed download URL.',
  })
  @ApiResponse({
    status: 200,
    description: 'Export job details.',
  })
  async getJobById(@Param('id') id: string) {
    return this.exportService.getExportJobById(id);
  }

  @Get(':id/download')
  @ApiOperation({
    summary:
      'Download exported CSV artifact using time-limited signed URL token',
    description:
      'Validates signed URL token and expiration timestamp (15 min TTL). Logs audit record and streams CSV content.',
  })
  @ApiQuery({
    name: 'token',
    required: true,
    description: 'Cryptographically signed download token',
  })
  @ApiResponse({
    status: 200,
    description: 'CSV file download attachment.',
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden: Invalid download token or signed URL has expired.',
  })
  async downloadArtifact(
    @Param('id') id: string,
    @Query('token') token: string,
    @Req() req: AuthenticatedReportRequest,
    @Res() res: Response,
  ) {
    const artifact = await this.exportService.getExportArtifact(
      id,
      token,
      req.user,
    );
    res.setHeader('Content-Type', artifact.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${artifact.filename}"`,
    );
    return res.send(artifact.content);
  }
}

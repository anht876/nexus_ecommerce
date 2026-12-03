import {
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard.js';
import { SellerReportingService } from './seller-reporting.service.js';
import { ReportExportService } from '../exports/report-export.service.js';

@Controller('seller/reports')
@UseGuards(JwtAuthGuard)
@ApiTags('Seller Reports')
@ApiBearerAuth()
export class SellerReportingController {
  constructor(
    private readonly sellerReporting: SellerReportingService,
    private readonly reportExport: ReportExportService,
  ) {}

  @Get('summary')
  @ApiOperation({
    summary:
      'Get overall business summary metrics for the authenticated seller',
  })
  @ApiResponse({ status: 200, description: 'Seller business summary.' })
  async getSummary(@Req() req: AuthenticatedRequest) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.sellerReporting.getSummary(req.user.id);
  }

  @Get('sales')
  @ApiOperation({
    summary:
      'Get sales revenue and orders time-series for the authenticated seller',
  })
  @ApiQuery({ name: 'fromDate', required: false, example: '2026-11-01' })
  @ApiQuery({ name: 'toDate', required: false, example: '2026-11-30' })
  async getSales(
    @Req() req: AuthenticatedRequest,
    @Query('fromDate') fromDate?: string,
    @Query('toDate') toDate?: string,
  ) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.sellerReporting.getSales(req.user.id, fromDate, toDate);
  }

  @Get('orders')
  @ApiOperation({
    summary:
      'Get order fulfillment and payment status breakdown for the authenticated seller',
  })
  async getOrdersMetrics(@Req() req: AuthenticatedRequest) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.sellerReporting.getOrdersMetrics(req.user.id);
  }

  @Get('top-products')
  @ApiOperation({
    summary: 'Get top-selling products for the authenticated seller',
  })
  async getTopProducts(@Req() req: AuthenticatedRequest) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.sellerReporting.getTopProducts(req.user.id);
  }

  @Get('inventory')
  @ApiOperation({
    summary: 'Get inventory stock status summary for the authenticated seller',
  })
  async getInventory(@Req() req: AuthenticatedRequest) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.sellerReporting.getInventory();
  }

  @Get('auctions')
  @ApiOperation({
    summary: 'Get auction performance metrics for the authenticated seller',
  })
  async getAuctionsPerformance(@Req() req: AuthenticatedRequest) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.sellerReporting.getAuctionsPerformance(req.user.id);
  }

  @Post('exports')
  @ApiOperation({ summary: 'Request CSV export for seller reports' })
  async createExport(@Req() req: AuthenticatedRequest) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.reportExport.createExportJob(
      {
        jobType: 'ORDERS_SUMMARY',
        fileFormat: 'CSV',
        parameters: { sellerId: req.user.id },
      },
      req.user.id,
    );
  }

  @Get('exports/:id')
  @ApiOperation({ summary: 'Check status of seller export job' })
  async getExportStatus(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    if (!req.user)
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    return this.reportExport.getExportStatus(id, req.user.id);
  }

  @Get('exports/:id/download')
  @ApiOperation({ summary: 'Download a completed seller report export' })
  @ApiQuery({
    name: 'token',
    required: true,
    description: 'Short-lived signed export download token.',
  })
  @ApiResponse({ status: 200, description: 'Export file downloaded.' })
  async downloadExport(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Query('token') token: string,
    @Res() response: Response,
  ) {
    if (!req.user) {
      throw new UnauthorizedException({
        code: 'AUTH_REQUIRED',
        message: 'Sign in as a seller.',
      });
    }
    const artifact = await this.reportExport.getExportArtifact(
      id,
      token,
      req.user,
    );
    response.setHeader('Content-Type', artifact.mimeType);
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${artifact.filename}"`,
    );
    response.setHeader('Cache-Control', 'no-store');
    return response.send(artifact.content);
  }
}

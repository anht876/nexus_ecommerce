import {
  Body,
  Controller,
  Delete,
  Get,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import {
  CreateSellerUpgradeRequestDto,
  ListSellerUpgradeRequestsDto,
  RejectSellerUpgradeRequestDto,
} from './dto/seller-application.dto.js';
import { SellerApplicationsService } from './seller-applications.service.js';

@ApiTags('Seller upgrade requests')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('me/seller-upgrade-requests')
export class MySellerUpgradeRequestsController {
  constructor(private readonly sellerApplications: SellerApplicationsService) {}

  @Post()
  @RequirePrivileges('SELLER_APPLICATION.SUBMIT')
  @ApiOperation({
    summary:
      'Submit a request to add SELLER role to the existing Buyer account',
  })
  create(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateSellerUpgradeRequestDto,
    @Ip() ip: string,
  ) {
    return this.sellerApplications.create(req.user.id, dto, ip);
  }

  @Get()
  @RequirePrivileges('SELLER_APPLICATION.VIEW_OWN')
  @ApiOperation({
    summary: 'List seller upgrade requests submitted by the authenticated user',
  })
  list(
    @Req() req: AuthenticatedRequest,
    @Query() query: ListSellerUpgradeRequestsDto,
  ) {
    return this.sellerApplications.listOwn(
      req.user.id,
      query.status,
      query.page,
      query.limit,
    );
  }

  @Post(':requestId/cancel')
  @RequirePrivileges('SELLER_APPLICATION.VIEW_OWN')
  @ApiOperation({ summary: 'Cancel an owned pending seller upgrade request' })
  cancel(
    @Req() req: AuthenticatedRequest,
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
    @Ip() ip: string,
  ) {
    return this.sellerApplications.cancelOwn(req.user.id, requestId, ip);
  }
}

@ApiTags('Admin/Support - Seller upgrade review')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('admin/seller-upgrade-requests')
export class AdminSellerUpgradeRequestsController {
  constructor(private readonly sellerApplications: SellerApplicationsService) {}

  @Get()
  @RequirePrivileges('SELLER_APPLICATION.REVIEW')
  @ApiOperation({
    summary:
      'List seller applications for authorized Admin or Support Staff review',
  })
  list(@Query() query: ListSellerUpgradeRequestsDto) {
    return this.sellerApplications.listForReview(query);
  }

  @Get(':requestId')
  @RequirePrivileges('SELLER_APPLICATION.REVIEW')
  @ApiOperation({ summary: 'View one seller application' })
  get(
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
  ) {
    return this.sellerApplications.getForReview(requestId);
  }

  @Post(':requestId/approve')
  @RequirePrivileges('SELLER_APPLICATION.REVIEW')
  @ApiOperation({
    summary:
      'Approve a pending request and add SELLER role without removing BUYER',
  })
  approve(
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.sellerApplications.approve(requestId, req.user.id, ip);
  }

  @Post(':requestId/reject')
  @RequirePrivileges('SELLER_APPLICATION.REVIEW')
  @ApiOperation({
    summary: 'Reject a pending seller application with a reason',
  })
  reject(
    @Param('requestId', new ParseUUIDPipe({ version: '4' })) requestId: string,
    @Body() dto: RejectSellerUpgradeRequestDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.sellerApplications.reject(
      requestId,
      req.user.id,
      dto.reason,
      ip,
    );
  }
}

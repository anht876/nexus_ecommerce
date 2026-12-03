import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiHeader,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  AuctionServiceService,
  type Actor,
} from './auction-service.service.js';
import { DepositService } from './deposit/deposit.service.js';
import {
  JwtAuthGuard,
  OptionalJwtAuthGuard,
  type AuthenticatedRequest,
  type OptionalAuthenticatedRequest,
} from './jwt-auth.guard.js';
import { OptionalPrivilegeGuard, PrivilegeGuard } from './privilege.guard.js';
import { RequirePrivileges } from './require-privilege.decorator.js';
import {
  AuctionInvitesDto,
  CreateAuctionDto,
  PlaceBidDto,
  UpdateAuctionDto,
} from './auction.dto.js';

@ApiTags('Auctions')
@Controller('auctions')
export class AuctionServiceController {
  constructor(
    private readonly service: AuctionServiceService,
    private readonly deposits: DepositService,
  ) {}
  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.CREATE')
  @ApiOperation({ summary: 'Create an auction; requires AUCTION.CREATE' })
  @ApiResponse({ status: 201, description: 'Created' })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Product not found' })
  @ApiResponse({ status: 409, description: 'Limit conflict' })
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateAuctionDto) {
    return this.service.create(req.user as Actor, body);
  }
  @Get()
  @ApiOperation({ summary: 'List public and caller-visible auctions' })
  @ApiResponse({ status: 200, description: 'Page or No Data' })
  list(
    @Query() query: Record<string, string>,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.list(query, req.user as Actor | undefined);
  }
  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard, OptionalPrivilegeGuard)
  @RequirePrivileges('AUCTION.VIEW')
  @ApiOperation({
    summary: 'Get auction details; restricted auctions require an invitation',
  })
  @ApiResponse({ status: 200, description: 'Details' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found or not visible' })
  get(@Param('id') id: string, @Req() req: OptionalAuthenticatedRequest) {
    return this.service.get(id, req.user as Actor | undefined);
  }
  @Post(':id/bids')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.BID')
  @ApiOperation({
    summary: 'Place a bid; requires AUCTION.BID and a unique Idempotency-Key',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Stable key to safely retry the same bid request.',
    example: 'c1a2b3d4-0000-4000-8000-000000000001',
  })
  @ApiResponse({
    status: 201,
    description: 'Bid placed or prior result replayed',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid amount or idempotency key',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Missing privilege, ineligible, or seller self-bid',
  })
  @ApiResponse({ status: 404, description: 'Auction not found or not visible' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency or optimistic-lock conflict',
  })
  @ApiResponse({ status: 422, description: 'Auction cannot accept this bid' })
  placeBid(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: PlaceBidDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.service.placeBid(
      id,
      req.user as Actor,
      body.amount,
      idempotencyKey ?? '',
    );
  }
  @Get(':id/deposit')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.BID')
  @ApiOperation({
    summary: 'Get the signed-in bidder deposit status; requires AUCTION.BID',
  })
  @ApiResponse({ status: 200, description: 'Deposit requirement and status' })
  @ApiResponse({ status: 400, description: 'Invalid auction ID' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Not eligible to bid' })
  @ApiResponse({ status: 404, description: 'Auction not found or not visible' })
  @ApiResponse({ status: 409, description: 'Request conflict' })
  getDeposit(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.deposits.getDeposit(id, req.user as Actor);
  }

  @Post(':id/deposit')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.BID')
  @ApiOperation({
    summary: 'Hold the required bidder deposit; requires AUCTION.BID',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Stable key for safely retrying this deposit request.',
    example: 'c1a2b3d4-0000-4000-8000-000000000002',
  })
  @ApiResponse({
    status: 201,
    description: 'Deposit held or prior result replayed',
  })
  @ApiResponse({ status: 400, description: 'Invalid idempotency key' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Not eligible to bid or seller self-deposit',
  })
  @ApiResponse({ status: 404, description: 'Auction not found or not visible' })
  @ApiResponse({
    status: 409,
    description: 'Auction state or idempotency conflict',
  })
  @ApiResponse({ status: 422, description: 'Insufficient wallet balance' })
  @ApiResponse({ status: 503, description: 'Commerce wallet is unavailable' })
  placeDeposit(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.deposits.placeDeposit(
      id,
      req.user as Actor,
      idempotencyKey ?? '',
    );
  }

  @Get(':id/bids')
  @UseGuards(OptionalJwtAuthGuard, OptionalPrivilegeGuard)
  @RequirePrivileges('AUCTION.VIEW')
  @ApiOperation({
    summary: 'View paginated bid history; requires AUCTION.VIEW',
  })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiResponse({ status: 200, description: 'Bid history' })
  @ApiResponse({ status: 400, description: 'Invalid pagination' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Auction not found or not visible' })
  @ApiResponse({ status: 409, description: 'Request conflict' })
  listBids(
    @Param('id') id: string,
    @Req() req: OptionalAuthenticatedRequest,
    @Query() query: Record<string, string | undefined>,
  ) {
    return this.service.listBids(id, req.user as Actor | undefined, query);
  }
  @Put(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.UPDATE')
  @ApiOperation({ summary: 'Update before start; requires AUCTION.UPDATE' })
  @ApiResponse({ status: 200, description: 'Updated' })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 409, description: 'Already started' })
  update(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: UpdateAuctionDto,
  ) {
    return this.service.update(id, req.user as Actor, body);
  }
  @Post(':id/cancel')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.CANCEL')
  @ApiOperation({
    summary: 'Seller cancel before start; requires AUCTION.CANCEL',
  })
  @ApiResponse({ status: 200, description: 'Cancelled' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 409, description: 'State conflict' })
  cancel(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.service.cancel(id, req.user as Actor);
  }
  @Post(':id/admin-cancel')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.ADMIN_CANCEL')
  @ApiOperation({ summary: 'Admin cancel; requires AUCTION.ADMIN_CANCEL' })
  @ApiResponse({ status: 200, description: 'Cancelled' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 409, description: 'State conflict' })
  adminCancel(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.service.cancel(id, req.user as Actor, true);
  }
  @Post(':id/invitations')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.UPDATE')
  @ApiOperation({
    summary: 'Invite bidders to restricted auction; requires AUCTION.UPDATE',
  })
  @ApiResponse({ status: 201, description: 'Invited' })
  @ApiResponse({ status: 400, description: 'Invalid input' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Not found' })
  @ApiResponse({ status: 409, description: 'Not restricted' })
  invite(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: AuctionInvitesDto,
  ) {
    return this.service.invite(id, req.user as Actor, body.userIds);
  }
  @Post(':id/invitations/:userId/remove')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PrivilegeGuard)
  @RequirePrivileges('AUCTION.UPDATE')
  @ApiOperation({ summary: 'Remove invitation; requires AUCTION.UPDATE' })
  @ApiResponse({ status: 200, description: 'Removed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Forbidden' })
  @ApiResponse({ status: 404, description: 'Auction or invitation not found' })
  removeInvite(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.removeInvite(id, req.user as Actor, userId);
  }
}

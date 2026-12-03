import {
  Body,
  Controller,
  Get,
  Ip,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/jwt-auth.guard.js';
import { AuthenticatedRequest } from '../common/jwt-auth.guard.js';
import { ForbiddenException } from '@nestjs/common';
import { PrivilegeGuard } from '../common/privilege.guard.js';
import { RequirePrivileges } from '../common/require-privilege.decorator.js';
import { ReputationService } from './reputation.service.js';
import {
  AdjustReputationDto,
  ApplyPenaltyDto,
  AssociateDisputeDto,
  CreateRatingDto,
  ResolveRatingDisputeDto,
} from './reputation.dto.js';

@ApiTags('Reputation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@RequirePrivileges('REPUTATION.VIEW')
@Controller('users')
export class PublicReputationController {
  constructor(private readonly reputation: ReputationService) {}

  @Get(':id/reputation')
  @ApiOperation({ summary: 'Authenticated reputation summary and trust level' })
  summary(@Param('id') id: string) {
    return this.reputation.publicSummary(id);
  }

  @Get(':id/reputation/eligibility')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Check whether a user is eligible for a restricted action based on reputation and active penalties',
  })
  async eligibility(
    @Param('id') id: string,
    @Query('action') action: string,
    @Req() req: AuthenticatedRequest,
  ) {
    if (req.user.id !== id && !req.user.roles.includes('ADMIN'))
      throw new ForbiddenException({
        code: 'REPUTATION_ELIGIBILITY_FORBIDDEN',
        message:
          'You may check only your own eligibility unless you are an administrator.',
      });
    return this.reputation.actionEligibility(id, action);
  }

  @Get(':id/reputation/history')
  @ApiOperation({
    summary:
      'List safe reputation score/trust changes for an authenticated caller, newest first',
  })
  history(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.reputation.publicHistory(
      id,
      Number(page) || 1,
      Number(limit) || 20,
    );
  }

  @Get(':id/reputation/badges')
  @ApiOperation({
    summary:
      'List earned reputation badges; reports when badge policy is not configured',
  })
  badges(@Param('id') id: string) {
    return this.reputation.publicBadges(id);
  }

  @Get(':id/reputation/privileges')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Aggregate eligibility for bid and auction creation using current reputation policies',
  })
  async privileges(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    if (req.user.id !== id && !req.user.roles.includes('ADMIN')) {
      throw new ForbiddenException({
        code: 'REPUTATION_PRIVILEGES_FORBIDDEN',
        message:
          'You may check only your own privileges unless you are an administrator.',
      });
    }
    return this.reputation.reputationPrivileges(id);
  }

  @Get(':id/ratings')
  @ApiOperation({
    summary: 'List visible ratings for a user after authentication',
  })
  ratings(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.reputation.publicRatings(
      id,
      Number(page) || 1,
      Number(limit) || 20,
    );
  }
}

@ApiTags('Reputation - Rating')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('transactions/:transactionType/:transactionId/ratings')
export class TransactionRatingController {
  constructor(private readonly reputation: ReputationService) {}

  @Post()
  @RequirePrivileges('REPUTATION.RATE')
  @ApiOperation({
    summary:
      'Rate the other party after a completed order or successfully ended auction',
  })
  rate(
    @Param('transactionType') type: string,
    @Param('transactionId') id: string,
    @Body() dto: CreateRatingDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.reputation.rate(type, id, req.user.id, dto, ip);
  }
}

@ApiTags('Admin - Reputation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PrivilegeGuard)
@Controller('admin')
export class AdminReputationController {
  constructor(private readonly reputation: ReputationService) {}

  @Get('users/:id/reputation')
  @RequirePrivileges('USER.REPUTATION.VIEW')
  @ApiOperation({
    summary:
      'Administrator views detailed reputation including ratings, penalties and adjustments',
  })
  detail(@Param('id') id: string) {
    return this.reputation.adminDetail(id);
  }

  @Get('users/:id/penalties')
  @RequirePrivileges('REPUTATION.PENALTY.VIEW')
  @ApiOperation({ summary: 'List a user penalty history' })
  penalties(@Param('id') id: string) {
    return this.reputation.penalties(id);
  }

  @Post('users/:id/penalties')
  @RequirePrivileges('REPUTATION.PENALTY.APPLY')
  @ApiOperation({
    summary: 'Apply a reputation penalty and optional action restriction',
  })
  applyPenalty(
    @Param('id') id: string,
    @Body() dto: ApplyPenaltyDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.reputation.applyPenalty(id, dto, req.user.id, ip);
  }

  @Post('users/:id/reputation-adjustments')
  @RequirePrivileges('USER.REPUTATION.ADJUST')
  @ApiOperation({
    summary: 'Manually adjust reputation with an immutable audit record',
  })
  adjust(
    @Param('id') id: string,
    @Body() dto: AdjustReputationDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.reputation.adjust(id, dto, req.user.id, ip);
  }

  @Post('ratings/:ratingId/disputes')
  @RequirePrivileges('USER.REPUTATION.ADJUST')
  @ApiOperation({
    summary: 'Associate a support dispute/case identifier with a rating',
  })
  associateDispute(
    @Param('ratingId') ratingId: string,
    @Body() dto: AssociateDisputeDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.reputation.associateDispute(ratingId, dto, req.user.id, ip);
  }

  @Post('reputation-disputes/:disputeId/resolve')
  @RequirePrivileges('USER.REPUTATION.ADJUST')
  @ApiOperation({
    summary: 'Resolve a rating dispute and apply the outcome to the rating',
  })
  resolveDispute(
    @Param('disputeId') disputeId: string,
    @Body() dto: ResolveRatingDisputeDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.reputation.resolveDispute(disputeId, dto, req.user.id, ip);
  }
}

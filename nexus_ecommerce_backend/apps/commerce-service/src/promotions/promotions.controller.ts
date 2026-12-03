import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { CreatePromotionDto, UpdatePromotionDto } from './dto/promotion.dto.js';
import { PromotionsService } from './promotions.service.js';

@Controller('promotions')
@UseGuards(CartIdentityGuard)
@ApiTags('Promotion campaigns')
@ApiBearerAuth()
export class PromotionsController {
  constructor(private readonly promotions: PromotionsService) {}

  @Post()
  @ApiOperation({
    summary: 'Create a discount campaign (requires PROMOTION.MANAGE)',
  })
  @ApiResponse({ status: 201, description: 'Campaign created.' })
  create(@Req() request: CartRequest, @Body() dto: CreatePromotionDto) {
    this.requireManager(request);
    return this.promotions.create(dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List discount campaigns (requires PROMOTION.MANAGE)',
  })
  list(@Req() request: CartRequest, @Query('status') status?: string) {
    this.requireManager(request);
    return this.promotions.list(status);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a discount campaign (requires PROMOTION.MANAGE)',
  })
  get(@Req() request: CartRequest, @Param('id', ParseUUIDPipe) id: string) {
    this.requireManager(request);
    return this.promotions.get(id);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update a discount campaign (requires PROMOTION.MANAGE)',
  })
  update(
    @Req() request: CartRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromotionDto,
  ) {
    this.requireManager(request);
    return this.promotions.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({
    summary:
      'Delete a campaign with no redemption history (requires PROMOTION.MANAGE)',
  })
  remove(@Req() request: CartRequest, @Param('id', ParseUUIDPipe) id: string) {
    this.requireManager(request);
    return this.promotions.remove(id);
  }

  private requireManager(request: CartRequest): void {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'A valid access token is required.',
      });
    }
    if (!request.user.permissions.includes('PROMOTION.MANAGE')) {
      throw new ForbiddenException({
        code: 'PROMOTION_MANAGE_FORBIDDEN',
        message: 'The PROMOTION.MANAGE permission is required.',
      });
    }
  }
}

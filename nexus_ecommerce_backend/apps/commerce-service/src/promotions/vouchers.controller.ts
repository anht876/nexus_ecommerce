import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PromotionsService } from './promotions.service.js';

@Controller('vouchers')
@ApiTags('Vouchers')
export class VouchersController {
  constructor(private readonly promotions: PromotionsService) {}

  @Get()
  @ApiOperation({
    summary: 'List currently active public vouchers for marketplace buyers',
  })
  @ApiResponse({
    status: 200,
    description: 'Active vouchers wrapped in an envelope.',
  })
  list() {
    return this.promotions.listPublicVouchers();
  }
}

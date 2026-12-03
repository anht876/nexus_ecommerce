import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CartIdentityGuard } from '../cart/cart-identity.guard.js';
import type { CartRequest } from '../cart/cart-identity.guard.js';
import { CreateWalletTopUpIntentDto } from './dto/create-wallet-top-up-intent.dto.js';
import { WalletService } from './wallet.service.js';

@Controller()
@UseGuards(CartIdentityGuard)
@ApiTags('Wallet')
@ApiBearerAuth()
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get('me/wallet')
  @ApiOperation({ summary: 'Get the signed-in user wallet balance' })
  @ApiResponse({ status: 200, description: 'Wallet balance.' })
  async getMyWallet(@Req() request: CartRequest) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before viewing your wallet.',
      });
    }
    return this.wallet.getBalance(request.user.id);
  }

  @Post('wallet/top-up-intents')
  @ApiOperation({ summary: 'Create a wallet top-up payment intent' })
  @ApiBody({ type: CreateWalletTopUpIntentDto })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Stable key for safely retrying a top-up request.',
  })
  @ApiResponse({ status: 201, description: 'Top-up intent created.' })
  async createTopUpIntent(
    @Req() request: CartRequest,
    @Body() dto: CreateWalletTopUpIntentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    if (!request.user) {
      throw new UnauthorizedException({
        code: 'AUTH_TOKEN_REQUIRED',
        message: 'Sign in before creating a wallet top-up.',
      });
    }
    return this.wallet.createTopUpIntent(
      request.user.id,
      idempotencyKey ?? '',
      dto.amount,
    );
  }
}

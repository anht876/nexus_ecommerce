import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AuctionDepositGuard } from './auction-deposit.guard.js';
import { AuctionDepositHoldDto } from './auction-deposit.dto.js';
import { WalletService } from './wallet.service.js';

@ApiExcludeController()
@Controller('internal/wallet/auction-deposits')
@UseGuards(AuctionDepositGuard)
export class AuctionDepositController {
  constructor(private readonly wallet: WalletService) {}

  @Post()
  hold(@Body() body: AuctionDepositHoldDto) {
    return this.wallet.holdAuctionDeposit(
      body.userId,
      body.auctionId,
      body.amount,
    );
  }
}

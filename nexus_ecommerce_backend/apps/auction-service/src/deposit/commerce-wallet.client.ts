import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface HoldResponse {
  auctionId?: unknown;
  amount?: unknown;
  currencyCode?: unknown;
  status?: unknown;
}

@Injectable()
export class CommerceWalletClient {
  private readonly baseUrl: string;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = (
      config.get<string>('COMMERCE_BASE_URL') ?? 'http://127.0.0.1:3102'
    ).replace(/\/+$/, '');
  }

  async holdAuctionDeposit(input: {
    userId: string;
    auctionId: string;
    amount: string;
  }): Promise<void> {
    const token = this.config.get<string>('SERVICE_TOKEN_AUCTION');
    if (!token || token.length < 32) {
      throw new ServiceUnavailableException({
        code: 'COMMERCE_WALLET_UNAVAILABLE',
        message: 'Auction wallet service credentials are not configured.',
      });
    }

    let response: Response;
    try {
      response = await fetch(
        `${this.baseUrl}/internal/wallet/auction-deposits`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(4000),
        },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'COMMERCE_WALLET_UNAVAILABLE',
        message: 'Commerce could not confirm the wallet deposit.',
      });
    }

    if (response.status === 422) {
      throw new UnprocessableEntityException({
        code: 'WALLET_INSUFFICIENT_BALANCE',
        message:
          'The available wallet balance is insufficient for this deposit.',
      });
    }
    if (response.status === 409) {
      throw new ConflictException({
        code: 'AUCTION_DEPOSIT_CONFLICT',
        message: 'The existing wallet deposit conflicts with this request.',
      });
    }
    if (!response.ok) {
      throw new ServiceUnavailableException({
        code: 'COMMERCE_WALLET_UNAVAILABLE',
        message: `Commerce could not confirm the wallet deposit (HTTP ${response.status}).`,
      });
    }

    let body: { data?: HoldResponse } & HoldResponse;
    try {
      body = (await response.json()) as typeof body;
    } catch {
      throw new ServiceUnavailableException({
        code: 'COMMERCE_WALLET_RESPONSE_INVALID',
        message: 'Commerce returned an invalid wallet deposit response.',
      });
    }
    const result = body.data ?? body;
    if (
      result.auctionId !== input.auctionId ||
      String(result.amount) !== input.amount ||
      result.currencyCode !== 'VND' ||
      result.status !== 'HELD'
    ) {
      throw new ServiceUnavailableException({
        code: 'COMMERCE_WALLET_RESPONSE_INVALID',
        message: 'Commerce returned an unexpected wallet deposit response.',
      });
    }
  }
}

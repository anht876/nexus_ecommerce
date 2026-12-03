import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { PAYMENT_PROVIDER } from '../payments/payment-provider.js';
import type { PaymentProvider } from '../payments/payment-provider.js';
import { resultRows } from '../payments/query-result.js';

interface WalletTopUpRow {
  id: string;
  amount: string;
  currency_code: string;
  status: string;
  provider: string;
  provider_payment_id: string | null;
  payment_url: string | null;
  request_hash: string;
}

@Injectable()
export class WalletService {
  constructor(
    private readonly db: DataSource,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
  ) {}

  async getBalance(userId: string) {
    const result = await this.db.query(
      `SELECT available_balance, held_balance, currency_code
       FROM commerce.wallet_accounts WHERE user_id = $1`,
      [userId],
    );
    const row = resultRows<{
      available_balance: string;
      held_balance: string;
      currency_code: string;
    }>(result)[0];
    return {
      availableBalance: row?.available_balance?.toString() ?? '0',
      heldBalance: row?.held_balance?.toString() ?? '0',
      currencyCode: row?.currency_code ?? 'VND',
    };
  }

  async holdAuctionDeposit(userId: string, auctionId: string, amount: string) {
    if (!/^[1-9]\d*$/.test(amount)) {
      throw new BadRequestException({
        code: 'AUCTION_DEPOSIT_AMOUNT_INVALID',
        message: 'The auction deposit must be a positive whole number of VND.',
      });
    }
    const amountValue = BigInt(amount);
    if (amountValue > 9_223_372_036_854_775_807n) {
      throw new BadRequestException({
        code: 'AUCTION_DEPOSIT_AMOUNT_INVALID',
        message: 'The auction deposit exceeds the supported VND amount.',
      });
    }

    const idempotencyKey = `auction-deposit:${auctionId}:${userId}`;
    return this.db.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO commerce.wallet_accounts (user_id)
         VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [userId],
      );
      const account = resultRows<{
        available_balance: string;
        held_balance: string;
        currency_code: string;
      }>(
        await manager.query(
          `SELECT available_balance, held_balance, currency_code
           FROM commerce.wallet_accounts WHERE user_id = $1 FOR UPDATE`,
          [userId],
        ),
      )[0];
      if (!account) {
        throw new InternalServerErrorException({
          code: 'WALLET_ACCOUNT_NOT_PERSISTED',
          message: 'The wallet account could not be loaded.',
        });
      }

      const priorHold = resultRows<{ amount: string }>(
        await manager.query(
          `SELECT amount FROM commerce.wallet_ledger
           WHERE user_id = $1 AND idempotency_key = $2
             AND type = 'DEPOSIT_HOLD' FOR UPDATE`,
          [userId, idempotencyKey],
        ),
      )[0];
      if (priorHold) {
        if (BigInt(priorHold.amount) !== amountValue) {
          throw new ConflictException({
            code: 'AUCTION_DEPOSIT_AMOUNT_CONFLICT',
            message:
              'This auction deposit was already held for a different amount.',
          });
        }
        return {
          auctionId,
          amount,
          currencyCode: account.currency_code,
          status: 'HELD',
          replayed: true,
        };
      }

      if (BigInt(account.available_balance) < amountValue) {
        throw new UnprocessableEntityException({
          code: 'WALLET_INSUFFICIENT_BALANCE',
          message:
            'The available wallet balance is insufficient for this deposit.',
        });
      }

      await manager.query(
        `UPDATE commerce.wallet_accounts
         SET available_balance = available_balance - $2::bigint,
             held_balance = held_balance + $2::bigint,
             updated_at = NOW()
         WHERE user_id = $1`,
        [userId, amount],
      );
      await manager.query(
        `INSERT INTO commerce.wallet_ledger (
           user_id, amount, type, reference_type, reference_id, idempotency_key
         ) VALUES ($1, $2, 'DEPOSIT_HOLD', 'AUCTION', $3, $4)`,
        [userId, amount, auctionId, idempotencyKey],
      );
      return {
        auctionId,
        amount,
        currencyCode: account.currency_code,
        status: 'HELD',
        replayed: false,
      };
    });
  }

  async createTopUpIntent(
    userId: string,
    idempotencyKey: string,
    amount: string,
  ) {
    const key = idempotencyKey.trim();
    if (!key || key.length > 255) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message:
          'Idempotency-Key must contain 1 to 255 non-whitespace characters.',
      });
    }
    if (!/^[1-9]\d*$/.test(amount)) {
      throw new BadRequestException({
        code: 'WALLET_TOP_UP_AMOUNT_INVALID',
        message: 'The top-up amount must be a positive whole number of VND.',
      });
    }
    const amountValue = BigInt(amount);
    if (
      amountValue > 9_223_372_036_854_775_807n ||
      !Number.isSafeInteger(Number(amountValue))
    ) {
      throw new BadRequestException({
        code: 'WALLET_TOP_UP_AMOUNT_INVALID',
        message: 'The top-up amount exceeds the supported VND amount.',
      });
    }
    const requestHash = createHash('sha256').update(amount).digest('hex');
    const topUp = await this.db.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO commerce.wallet_accounts (user_id)
         VALUES ($1) ON CONFLICT (user_id) DO NOTHING`,
        [userId],
      );
      const inserted = resultRows<WalletTopUpRow>(
        await manager.query(
          `INSERT INTO commerce.wallet_top_up_intents (
             id, user_id, amount, currency_code, status, provider,
             request_hash, idempotency_key
           )
           VALUES ($1, $2, $3, 'VND', 'CREATING', $4, $5, $6)
           ON CONFLICT (user_id, idempotency_key) DO NOTHING
           RETURNING id, amount, currency_code, status, provider,
             provider_payment_id, payment_url, request_hash`,
          [randomUUID(), userId, amount, this.provider.name, requestHash, key],
        ),
      );
      if (inserted[0]) {
        return { row: inserted[0], isNew: true };
      }

      const existing = resultRows<WalletTopUpRow>(
        await manager.query(
          `SELECT id, amount, currency_code, status, provider,
                  provider_payment_id, payment_url, request_hash
           FROM commerce.wallet_top_up_intents
           WHERE user_id = $1 AND idempotency_key = $2
           FOR UPDATE`,
          [userId, key],
        ),
      )[0];
      if (!existing) {
        throw new InternalServerErrorException({
          code: 'WALLET_TOP_UP_INTENT_NOT_PERSISTED',
          message: 'The wallet top-up intent could not be loaded.',
        });
      }
      if (existing.request_hash !== requestHash) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message:
            'This Idempotency-Key was already used with a different top-up amount.',
        });
      }
      if (existing.status === 'CREATING') {
        throw new ConflictException({
          code: 'WALLET_TOP_UP_INTENT_IN_PROGRESS',
          message: 'The wallet top-up intent is still being created.',
        });
      }
      return { row: existing, isNew: false };
    });

    if (!topUp.isNew) return this.toTopUpResponse(topUp.row);

    try {
      const result = await this.provider.createIntent({
        paymentId: topUp.row.id,
        orderId: topUp.row.id,
        amount: topUp.row.amount,
        currencyCode: topUp.row.currency_code,
        paymentMethod: 'PAYOS',
        idempotencyKey: topUp.row.id,
      });
      if (
        result.status !== 'PENDING' ||
        !result.providerReference ||
        !result.maskedMetadata?.paymentUrl
      ) {
        await this.setTopUpFailed(topUp.row.id);
        throw new ServiceUnavailableException({
          code: 'WALLET_TOP_UP_PROVIDER_FAILED',
          message: 'The payment provider could not create a top-up link.',
        });
      }
      const updated = resultRows<WalletTopUpRow>(
        await this.db.query(
          `UPDATE commerce.wallet_top_up_intents
           SET status = 'PENDING', provider_payment_id = $2,
               payment_url = $3, updated_at = NOW()
           WHERE id = $1
           RETURNING id, amount, currency_code, status, provider,
             provider_payment_id, payment_url, request_hash`,
          [
            topUp.row.id,
            result.providerReference,
            result.maskedMetadata?.paymentUrl ?? null,
          ],
        ),
      )[0];
      if (!updated) {
        throw new InternalServerErrorException({
          code: 'WALLET_TOP_UP_INTENT_NOT_PERSISTED',
          message: 'The payment link could not be stored.',
        });
      }
      return this.toTopUpResponse(updated);
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) {
        await this.setTopUpFailed(topUp.row.id);
      }
      throw error;
    }
  }

  private async setTopUpFailed(id: string): Promise<void> {
    await this.db.query(
      `UPDATE commerce.wallet_top_up_intents
       SET status = 'FAILED', updated_at = NOW()
       WHERE id = $1 AND status = 'CREATING'`,
      [id],
    );
  }

  private toTopUpResponse(row: WalletTopUpRow) {
    return {
      topUpIntentId: row.id,
      amount: row.amount,
      currencyCode: row.currency_code.trim(),
      status: row.status,
      provider: row.provider,
      paymentReference: row.provider_payment_id,
      paymentUrl: row.payment_url,
    };
  }
}

import { Test, TestingModule } from '@nestjs/testing';
import { WalletService } from './wallet.service';
import { DataSource } from 'typeorm';
import { vi } from 'vitest';
import { PAYMENT_PROVIDER } from '../payments/payment-provider.js';
import type { PaymentProvider } from '../payments/payment-provider.js';

describe('WalletService', () => {
  let service: WalletService;
  const mockQuery = vi.fn();
  const mockDb = {
    query: mockQuery,
    transaction: vi.fn(),
  } as unknown as DataSource;
  const provider = {
    name: 'payos',
    createIntent: vi.fn(async () => ({
      providerReference: 'payos-ref-1',
      status: 'PENDING' as const,
      maskedMetadata: { paymentUrl: 'https://payos.example/checkout' },
    })),
  } as unknown as PaymentProvider;

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WalletService,
        { provide: DataSource, useValue: mockDb },
        { provide: PAYMENT_PROVIDER, useValue: provider },
      ],
    }).compile();
    service = module.get<WalletService>(WalletService);
  });

  it('should return wallet balances', async () => {
    mockQuery.mockResolvedValueOnce([
      {
        available_balance: '500000',
        held_balance: '0',
        currency_code: 'VND',
      },
    ]);
    const result = await service.getBalance('user-1');
    expect(result).toEqual({
      availableBalance: '500000',
      heldBalance: '0',
      currencyCode: 'VND',
    });
    expect(mockDb.query).toHaveBeenCalledWith(
      expect.stringContaining('SELECT available_balance'),
      ['user-1'],
    );
  });

  it('holds auction deposit funds and writes an idempotent ledger entry', async () => {
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT available_balance')) {
        return [
          {
            available_balance: '100000',
            held_balance: '2000',
            currency_code: 'VND',
          },
        ];
      }
      if (sql.includes('SELECT amount FROM commerce.wallet_ledger')) return [];
      return [];
    });
    mockDb.transaction.mockImplementationOnce(
      async (callback: (manager: { query: typeof managerQuery }) => unknown) =>
        callback({ query: managerQuery }),
    );

    await expect(
      service.holdAuctionDeposit(
        '10000000-0000-4000-8000-000000000001',
        '30000000-0000-4000-8000-000000000001',
        '50000',
      ),
    ).resolves.toMatchObject({
      amount: '50000',
      status: 'HELD',
      replayed: false,
    });
    expect(managerQuery).toHaveBeenCalledWith(
      expect.stringContaining(
        'available_balance = available_balance - $2::bigint',
      ),
      expect.any(Array),
    );
    expect(managerQuery).toHaveBeenCalledWith(
      expect.stringContaining("'DEPOSIT_HOLD', 'AUCTION'"),
      expect.arrayContaining(['50000']),
    );
  });

  it('replays an existing auction hold without changing wallet balances', async () => {
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT available_balance')) {
        return [
          {
            available_balance: '50000',
            held_balance: '50000',
            currency_code: 'VND',
          },
        ];
      }
      if (sql.includes('SELECT amount FROM commerce.wallet_ledger')) {
        return [{ amount: '50000' }];
      }
      return [];
    });
    mockDb.transaction.mockImplementationOnce(
      async (callback: (manager: { query: typeof managerQuery }) => unknown) =>
        callback({ query: managerQuery }),
    );

    await expect(
      service.holdAuctionDeposit(
        '10000000-0000-4000-8000-000000000001',
        '30000000-0000-4000-8000-000000000001',
        '50000',
      ),
    ).resolves.toMatchObject({ status: 'HELD', replayed: true });
    expect(managerQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('UPDATE commerce.wallet_accounts'),
      expect.anything(),
    );
  });

  it('rejects an auction deposit when the available balance is too low', async () => {
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT available_balance')) {
        return [
          {
            available_balance: '1000',
            held_balance: '0',
            currency_code: 'VND',
          },
        ];
      }
      return [];
    });
    mockDb.transaction.mockImplementationOnce(
      async (callback: (manager: { query: typeof managerQuery }) => unknown) =>
        callback({ query: managerQuery }),
    );

    await expect(
      service.holdAuctionDeposit(
        '10000000-0000-4000-8000-000000000001',
        '30000000-0000-4000-8000-000000000001',
        '50000',
      ),
    ).rejects.toMatchObject({ status: 422 });
    expect(managerQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO commerce.wallet_ledger'),
      expect.anything(),
    );
  });

  it('creates a PayOS top-up intent and replays the same idempotent result', async () => {
    const savedIntent = {
      id: 'top-up-1',
      amount: '100000',
      currency_code: 'VND',
      status: 'PENDING',
      provider: 'payos',
      provider_payment_id: 'payos-ref-1',
      payment_url: 'https://payos.example/checkout',
      request_hash: expect.any(String),
    };
    const managerQuery = vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO commerce.wallet_accounts')) return [];
      if (sql.includes('INSERT INTO commerce.wallet_top_up_intents')) {
        return [{ ...savedIntent, status: 'CREATING' }];
      }
      if (sql.includes('INSERT INTO commerce.wallet_accounts')) return [];
      throw new Error(`Unexpected transaction query: ${sql}`);
    });
    mockDb.transaction.mockImplementationOnce(
      async (callback: (manager: { query: typeof managerQuery }) => unknown) =>
        callback({ query: managerQuery }),
    );
    mockDb.query.mockResolvedValueOnce([savedIntent]);

    await expect(
      service.createTopUpIntent('user-1', 'top-up-key', '100000'),
    ).resolves.toMatchObject({
      topUpIntentId: 'top-up-1',
      amount: '100000',
      paymentReference: 'payos-ref-1',
      paymentUrl: 'https://payos.example/checkout',
    });
    expect(provider.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'top-up-1',
        amount: '100000',
        paymentMethod: 'PAYOS',
      }),
    );
  });
});

import type { ConfigService } from '@nestjs/config';
import type { PaymentProvider } from './payment-provider.js';

export function resolvePaymentProvider(
  config: Pick<ConfigService, 'get'>,
  mockProvider: PaymentProvider,
  payosProvider: PaymentProvider,
): PaymentProvider {
  const configured = (
    config.get<string>('PAYMENT_PROVIDER')?.trim() || 'mock'
  ).toLowerCase();
  if (configured === 'payos') return payosProvider;
  if (configured === 'mock') return mockProvider;
  throw new Error(
    `Unsupported PAYMENT_PROVIDER="${configured}". Expected "payos" or "mock".`,
  );
}

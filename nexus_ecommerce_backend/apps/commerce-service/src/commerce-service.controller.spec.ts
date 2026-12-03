import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { CommerceServiceController } from './commerce-service.controller.js';
import { resolvePaymentProvider } from './payments/payment-provider-resolver.js';
import { CommerceServiceService } from './commerce-service.service.js';
import { MockPaymentProvider } from './payments/mock-payment.provider.js';

describe('CommerceServiceController', () => {
  let commerceServiceController: CommerceServiceController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [CommerceServiceController],
      providers: [CommerceServiceService],
    }).compile();

    commerceServiceController = app.get<CommerceServiceController>(
      CommerceServiceController,
    );
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(commerceServiceController.getHello()).toBe('Hello World!');
    });
  });

  describe('resolvePaymentProvider', () => {
    const mockProvider = new MockPaymentProvider();
    const payosProvider = new MockPaymentProvider();

    it('defaults to MockPaymentProvider when PAYMENT_PROVIDER is unset or empty', () => {
      expect(
        resolvePaymentProvider(
          { get: () => undefined },
          mockProvider,
          payosProvider,
        ),
      ).toBe(mockProvider);
      expect(
        resolvePaymentProvider(
          { get: () => '   ' },
          mockProvider,
          payosProvider,
        ),
      ).toBe(mockProvider);
    });

    it('selects PayOS when PAYMENT_PROVIDER=payos and rejects unsupported values', () => {
      expect(
        resolvePaymentProvider(
          { get: () => 'PAYOS' },
          mockProvider,
          payosProvider,
        ),
      ).toBe(payosProvider);
      expect(() =>
        resolvePaymentProvider(
          { get: () => 'stripe' },
          mockProvider,
          payosProvider,
        ),
      ).toThrow(/Unsupported PAYMENT_PROVIDER/);
    });
  });
});

import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { VnpayPaymentProvider } from './vnpay-payment.provider.js';

describe('VnpayPaymentProvider', () => {
  const hashSecret = 'XNBCJFAKAZQSGTARRLGCHVZWCIOIGSHN';
  const config = {
    get: (key: string) => {
      if (key === 'VNPAY_TMN_CODE') return 'CGXZLS0Z';
      if (key === 'VNPAY_HASH_SECRET') return hashSecret;
      if (key === 'VNPAY_URL')
        return 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';
      if (key === 'VNPAY_RETURN_URL')
        return 'http://localhost:3000/api/v1/payments/vnpay/return';
      return undefined;
    },
  } as unknown as ConfigService;

  it('builds a signed VNPay payment URL without double-encoding query values', async () => {
    const provider = new VnpayPaymentProvider(config);
    const result = await provider.createIntent({
      paymentId: 'pay-1',
      orderId: '00000000-0000-4000-8000-000000000007',
      amount: '300000',
      currencyCode: 'VND',
      paymentMethod: 'NCB',
      idempotencyKey: 'pay-1',
    });

    expect(result.status).toBe('PENDING');
    expect(result.providerReference).toMatch(/^00000000_\d+$/);
    expect(result.maskedMetadata).toMatchObject({
      brand: 'VNPAY',
      maskedAccount: '****1234',
    });

    const paymentUrl = result.maskedMetadata?.paymentUrl ?? '';
    expect(paymentUrl).toContain(
      'vnp_ReturnUrl=http%3A%2F%2Flocalhost%3A3000%2Fapi%2Fv1%2Fpayments%2Fvnpay%2Freturn',
    );
    expect(paymentUrl).toContain('vnp_ExpireDate=');
    expect(paymentUrl).not.toContain('%25');

    const queryString = paymentUrl.split('?')[1] ?? '';
    const pairs = queryString.split('&');
    const hashPair = pairs.find((pair) => pair.startsWith('vnp_SecureHash='));
    const unsignedSignData = pairs
      .filter((pair) => !pair.startsWith('vnp_SecureHash='))
      .join('&');
    const expectedHash = createHmac('sha512', hashSecret)
      .update(Buffer.from(unsignedSignData, 'utf-8'))
      .digest('hex');

    expect(hashPair).toBe(`vnp_SecureHash=${expectedHash}`);
  });

  it('verifies VNPay callback signature across vnp_* params and parses success/failure events', () => {
    const provider = new VnpayPaymentProvider(config);
    const params: Record<string, string> = {
      vnp_Amount: '30000000',
      vnp_BankCode: 'NCB',
      vnp_BankTranNo: 'VNP157304178',
      vnp_CardType: 'ATM',
      vnp_OrderInfo: 'Pay order 00000000-0000-4000-8000-000000000007',
      vnp_PayDate: '20261109154900',
      vnp_ResponseCode: '00',
      vnp_TmnCode: 'CGXZLS0Z',
      vnp_TransactionNo: '157304178',
      vnp_TransactionStatus: '00',
      vnp_TxnRef: '00000000_1794214000000',
    };
    const signData = Object.keys(params)
      .sort()
      .map(
        (key) =>
          `${key}=${encodeURIComponent(params[key]).replace(/%20/g, '+')}`,
      )
      .join('&');
    const secureHash = createHmac('sha512', hashSecret)
      .update(Buffer.from(signData, 'utf-8'))
      .digest('hex');

    const payload = Buffer.from(
      JSON.stringify({
        ...params,
        orderId: '00000000-0000-4000-8000-000000000007',
        vnp_SecureHash: secureHash,
      }),
      'utf8',
    );
    expect(
      provider.verifyWebhookSignature(payload, undefined, undefined, ''),
    ).toBe(true);

    const wrongSigPayload = Buffer.from(
      JSON.stringify({ ...params, vnp_SecureHash: 'deadbeef' }),
      'utf8',
    );
    expect(
      provider.verifyWebhookSignature(
        wrongSigPayload,
        undefined,
        undefined,
        '',
      ),
    ).toBe(false);

    expect(provider.parseWebhook(payload)).toEqual({
      eventId: 'vnp_00000000_1794214000000_00_157304178',
      eventType: 'payment.succeeded',
      kind: 'PAYMENT',
      paymentReference: '00000000_1794214000000',
      orderId: '00000000-0000-4000-8000-000000000007',
      amount: '300000',
      currencyCode: 'VND',
      status: 'SUCCEEDED',
      failureCode: undefined,
    });
  });
});

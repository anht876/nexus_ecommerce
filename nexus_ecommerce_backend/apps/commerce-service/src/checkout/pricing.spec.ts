import { describe, expect, it } from 'vitest';
import { calculatePromotionDiscount } from './pricing.js';

describe('calculatePromotionDiscount', () => {
  it('rounds percentage discounts half-up to VND minor units', () => {
    expect(
      calculatePromotionDiscount({
        type: 'PERCENT',
        value: 1_000,
        maximumDiscountAmount: null,
        subtotalAmount: 105n,
      }),
    ).toBe(11n);
  });

  it('caps percentage discounts at the configured maximum', () => {
    expect(
      calculatePromotionDiscount({
        type: 'PERCENT',
        value: 2_000,
        maximumDiscountAmount: '1000',
        subtotalAmount: 10_000n,
      }),
    ).toBe(1_000n);
  });

  it('caps fixed discounts at subtotal so totals cannot become negative', () => {
    expect(
      calculatePromotionDiscount({
        type: 'FIXED_VND',
        value: 5_000,
        maximumDiscountAmount: null,
        subtotalAmount: 3_000n,
      }),
    ).toBe(3_000n);
  });

  it('keeps large VND arithmetic exact without floating-point conversion', () => {
    expect(
      calculatePromotionDiscount({
        type: 'PERCENT',
        value: 1_000,
        maximumDiscountAmount: null,
        subtotalAmount: 9_007_199_254_740_993n,
      }),
    ).toBe(900_719_925_474_099n);
  });
});

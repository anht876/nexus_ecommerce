export type PromotionType = 'PERCENT' | 'FIXED_VND';

export interface PromotionDiscountInput {
  type: PromotionType;
  value: number;
  maximumDiscountAmount: string | null;
  subtotalAmount: bigint;
}

export function calculatePromotionDiscount(
  input: PromotionDiscountInput,
): bigint {
  const { type, value, maximumDiscountAmount, subtotalAmount } = input;
  let discount: bigint;

  if (type === 'PERCENT') {
    if (!Number.isInteger(value) || value < 1 || value > 10_000) {
      throw new Error(
        'Percentage promotion value must be between 1 and 10000 basis points.',
      );
    }
    const basisPoints = BigInt(value);
    discount = (subtotalAmount * basisPoints + 5_000n) / 10_000n;
  } else {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new Error('Fixed promotion value must be a positive safe integer.');
    }
    discount = BigInt(value);
  }

  if (maximumDiscountAmount !== null) {
    const maximumDiscount = BigInt(maximumDiscountAmount);
    if (maximumDiscount < 0n)
      throw new Error('Maximum discount cannot be negative.');
    discount = discount < maximumDiscount ? discount : maximumDiscount;
  }

  return discount < subtotalAmount ? discount : subtotalAmount;
}

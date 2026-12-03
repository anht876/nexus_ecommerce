import type { Voucher, VoucherStatus } from "../types/commerceType";

const EXPIRING_WITHIN_HOURS = 48;

export function getVoucherStatus(
  voucher: Voucher,
  now: Date = new Date(),
): VoucherStatus {
  const start = new Date(voucher.startsAt).getTime();
  const end = new Date(voucher.endsAt).getTime();
  const current = now.getTime();

  if (current >= end) return "EXPIRED";
  if (current < start) return "UPCOMING";
  if (end - current <= EXPIRING_WITHIN_HOURS * 3_600_000) return "EXPIRING";
  return "ACTIVE";
}

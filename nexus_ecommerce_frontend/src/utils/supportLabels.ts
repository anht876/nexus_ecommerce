const genderLabels: Record<string, string> = {
  MALE: "Nam",
  FEMALE: "Nữ",
  OTHER: "Khác",
  UNSPECIFIED: "Chưa xác định",
};

const penaltyTypeLabels: Record<string, string> = {
  WARNING: "Cảnh báo",
  SCORE_DEDUCTION: "Trừ điểm uy tín",
  TEMPORARY_RESTRICTION: "Hạn chế tạm thời",
  PERMANENT_RESTRICTION: "Hạn chế vĩnh viễn",
};

const penaltyStatusLabels: Record<string, string> = {
  ACTIVE: "Đang áp dụng",
  EXPIRED: "Đã hết hiệu lực",
  REVOKED: "Đã thu hồi",
};

const transactionTypeLabels: Record<string, string> = {
  ORDER: "Đơn hàng",
  AUCTION: "Phiên đấu giá",
};

const ratingStatusLabels: Record<string, string> = {
  ACTIVE: "Hiển thị",
  DISPUTED: "Đang khiếu nại",
  REMOVED: "Đã ẩn",
};

function translate(
  dictionary: Record<string, string>,
  value?: string | null,
  fallback = "Chưa có",
): string {
  if (!value) return fallback;
  return dictionary[value] || value;
}

export function genderLabel(value?: string | null): string {
  return translate(genderLabels, value, "Chưa xác định");
}

export function penaltyTypeLabel(value?: string | null): string {
  return translate(penaltyTypeLabels, value);
}

export function penaltyStatusLabel(value?: string | null): string {
  return translate(penaltyStatusLabels, value);
}

export function transactionTypeLabel(value?: string | null): string {
  return translate(transactionTypeLabels, value);
}

export function ratingStatusLabel(value?: string | null): string {
  return translate(ratingStatusLabels, value);
}

const restrictedActionLabels: Record<string, string> = {
  "AUCTION.BID": "Đặt giá đấu",
  "AUCTION.CREATE": "Tạo phiên đấu giá",
  "AUCTION.CREATE_AUCTION": "Tạo phiên đấu giá",
  "ORDER.CREATE": "Đặt đơn hàng",
  "PRODUCT.CREATE": "Đăng bán sản phẩm",
  "REPUTATION.RATE": "Gửi đánh giá",
};

export function restrictedActionsLabel(actions?: string[] | null): string {
  if (!actions || actions.length === 0) return "Không hạn chế thao tác";
  if (actions.includes("ALL")) return "Hạn chế toàn bộ thao tác";
  return actions
    .map((action) => restrictedActionLabels[action] || action)
    .join(", ");
}

/** Reputation score is stored as a 0–100 value. */
export function scoreTone(score: number): string {
  if (score >= 75) return "text-emerald-600";
  if (score >= 50) return "text-sky-600";
  if (score >= 30) return "text-amber-600";
  return "text-rose-600";
}

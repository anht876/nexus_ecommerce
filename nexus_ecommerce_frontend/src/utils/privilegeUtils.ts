const domainLabels: Record<string, string> = {
  AUTH: "Đăng nhập & phiên làm việc",
  PROFILE: "Hồ sơ cá nhân",
  USER: "Quản lý người dùng",
  ROLE: "Vai trò & quyền hạn",
  SELLER_APPLICATION: "Hồ sơ người bán",
  PRODUCT: "Sản phẩm",
  CATEGORY: "Danh mục",
  CART: "Giỏ hàng",
  CHECKOUT: "Thanh toán",
  ORDER: "Đơn hàng",
  AUCTION: "Đấu giá",
  SHIPPING: "Vận chuyển",
  REPUTATION: "Uy tín & xử lý vi phạm",
  PROMOTION: "Khuyến mãi",
  NOTIFICATION: "Thông báo",
  EVENT_LOG: "Lịch sử sự kiện",
  AUDIT_LOG: "Lịch sử thao tác",
  SYSTEM: "Cấu hình hệ thống",
  REPORT: "Báo cáo",
};

export type PrivilegeGroup = {
  domain: string;
  label: string;
  codes: string[];
};

export function privilegeDomain(code: string): string {
  return code.split(".")[0] || code;
}

export function privilegeDomainLabel(domain: string): string {
  return domainLabels[domain] || domain;
}

/** Collapse flat privilege codes into readable domain groups. */
export function groupPrivileges(codes: string[]): PrivilegeGroup[] {
  const groups = new Map<string, string[]>();

  for (const code of codes) {
    const domain = privilegeDomain(code);
    const existing = groups.get(domain);
    if (existing) {
      existing.push(code);
      continue;
    }
    groups.set(domain, [code]);
  }

  return Array.from(groups.entries())
    .map(([domain, groupCodes]) => ({
      domain,
      label: privilegeDomainLabel(domain),
      codes: [...groupCodes].sort((left, right) => left.localeCompare(right)),
    }))
    .sort((left, right) => left.label.localeCompare(right.label, "vi"));
}

export function privilegeAction(code: string): string {
  const parts = code.split(".");
  return parts.slice(1).join(".") || code;
}

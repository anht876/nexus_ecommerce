import { Store, Users, Gauge, ClipboardList } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { SupportNavKey } from "../../types/supportType";

export type SupportNavItem = {
  key: SupportNavKey;
  title: string;
  subtitle: string;
  group: string;
  privilege: string;
  icon: LucideIcon;
};

export const supportNavItems: SupportNavItem[] = [
  {
    key: "support-users",
    title: "Danh sách người dùng",
    subtitle: "Tra cứu và cập nhật thông tin",
    group: "Hỗ trợ khách hàng",
    privilege: "USER.LIST",
    icon: Users,
  },
  {
    key: "support-reputation",
    title: "Uy tín & Vi phạm",
    subtitle: "Điểm uy tín, đánh giá, lịch sử xử lý",
    group: "Hỗ trợ khách hàng",
    privilege: "USER.REPUTATION.VIEW",
    icon: Gauge,
  },
  {
    key: "support-sellers",
    title: "Hồ sơ người bán",
    subtitle: "Duyệt đăng ký mở gian hàng",
    group: "Xét duyệt",
    privilege: "SELLER_APPLICATION.REVIEW",
    icon: Store,
  },
  {
    key: "support-orders",
    title: "Quản lý đơn hàng",
    subtitle: "Tra cứu và xử lý đơn hàng",
    group: "Đơn hàng",
    privilege: "ORDER.LIST",
    icon: ClipboardList,
  },
];

export function groupSupportNav(
  items: SupportNavItem[],
): Array<{ group: string; items: SupportNavItem[] }> {
  const groups: Array<{ group: string; items: SupportNavItem[] }> = [];
  for (const item of items) {
    const existing = groups.find((entry) => entry.group === item.group);
    if (existing) {
      existing.items.push(item);
      continue;
    }
    groups.push({ group: item.group, items: [item] });
  }
  return groups;
}

export function getInitials(fullName?: string, email?: string): string {
  const source = (fullName || email || "NV").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

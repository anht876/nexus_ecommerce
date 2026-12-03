import type { Voucher } from "../../types/commerceType";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Điều kiện chung lấy theo nội dung đang hiển thị ở trang chủ.
// TODO: xác nhận lại với PO; khi Commerce có API thật thì điều kiện sẽ do máy chủ trả về.
const COMMON_CONDITIONS = [
  "Mỗi mã chỉ dùng 1 lần cho mỗi tài khoản.",
  "Không cộng dồn với mã giảm giá khác.",
  "Không áp dụng cho sản phẩm đấu giá.",
];

/** Dữ liệu mẫu. Ngày được tính theo thời điểm hiện tại để luôn có đủ các trạng thái để thử giao diện. */
export function buildMockVouchers(now: Date = new Date()): Voucher[] {
  const t = now.getTime();
  const iso = (offsetMs: number) => new Date(t + offsetMs).toISOString();

  return [
    {
      id: "v-nexus10",
      code: "NEXUS10",
      title: "Ưu đãi mua sắm",
      kind: "PERCENT",
      scope: "PLATFORM",
      discountValue: 10,
      maxDiscount: 100_000,
      minOrderValue: 500_000,
      startsAt: iso(-3 * DAY),
      endsAt: iso(7 * DAY),
      conditions: [
        "Áp dụng cho sản phẩm có nhãn ưu đãi.",
        ...COMMON_CONDITIONS,
      ],
    },
    {
      id: "v-ship30",
      code: "SHIP30",
      title: "Hỗ trợ phí giao hàng",
      kind: "FREESHIP",
      scope: "PLATFORM",
      discountValue: 30_000,
      minOrderValue: 300_000,
      startsAt: iso(-3 * DAY),
      endsAt: iso(7 * DAY),
      conditions: [
        "Mức giảm tối đa bằng phí giao hàng thực tế.",
        ...COMMON_CONDITIONS,
      ],
    },
    {
      id: "v-gom15",
      code: "GOM15",
      title: "Gốm An cho góc nhà",
      kind: "PERCENT",
      scope: "SHOP",
      shopId: "seller-gom",
      shopName: "Gốm An",
      discountValue: 15,
      maxDiscount: 80_000,
      minOrderValue: 400_000,
      startsAt: iso(-3 * DAY),
      endsAt: iso(7 * DAY),
      conditions: [
        "Chỉ áp dụng cho sản phẩm của Gốm An.",
        ...COMMON_CONDITIONS,
      ],
    },
    {
      id: "v-flash50k",
      code: "FLASH50K",
      title: "Giảm trực tiếp",
      kind: "FIXED",
      scope: "PLATFORM",
      discountValue: 50_000,
      minOrderValue: 700_000,
      startsAt: iso(-2 * DAY),
      endsAt: iso(20 * HOUR),
      conditions: COMMON_CONDITIONS,
    },
    {
      id: "v-ship15",
      code: "SHIP15",
      title: "Giao hàng nhẹ nhàng",
      kind: "FREESHIP",
      scope: "PLATFORM",
      discountValue: 15_000,
      minOrderValue: 0,
      startsAt: iso(-1 * DAY),
      endsAt: iso(30 * DAY),
      conditions: [
        "Mức giảm tối đa bằng phí giao hàng thực tế.",
        ...COMMON_CONDITIONS,
      ],
    },
    {
      id: "v-gom20",
      code: "GOM20",
      title: "Tuần lễ gốm sứ",
      kind: "PERCENT",
      scope: "SHOP",
      shopId: "seller-gom",
      shopName: "Gốm An",
      discountValue: 20,
      maxDiscount: 150_000,
      minOrderValue: 600_000,
      startsAt: iso(2 * DAY),
      endsAt: iso(9 * DAY),
      conditions: [
        "Chỉ áp dụng cho sản phẩm của Gốm An.",
        ...COMMON_CONDITIONS,
      ],
    },
    {
      id: "v-welcome20",
      code: "WELCOME20",
      title: "Chào bạn mới",
      kind: "PERCENT",
      scope: "PLATFORM",
      discountValue: 20,
      maxDiscount: 120_000,
      minOrderValue: 300_000,
      startsAt: iso(-20 * DAY),
      endsAt: iso(-3 * DAY),
      conditions: COMMON_CONDITIONS,
    },
  ];
}

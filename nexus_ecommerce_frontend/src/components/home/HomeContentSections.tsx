import { Gift, Tag, Truck } from "lucide-react";
import { Button } from "../ui/button";
import { formatVnd } from "../../lib/format";
import type { Voucher } from "../../types/commerceType";

type PromotionSectionProps = {
  vouchers: Voucher[];
  onGoToPromotions?: () => void;
};

type CallToActionProps = {
  isLoggedIn: boolean;
  onGoToRegister: () => void;
  onOpenProducts?: () => void;
};

export function InspirationSection() {
  return (
    <div className="space-y-4">
      <SectionHeading
        eyebrow="CHỌN THEO PHONG CÁCH CỦA BẠN"
        title="Một chút cảm hứng cho hôm nay"
      />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <InspirationCard
          eyebrow="NHÀ CỬA & ĐỜI SỐNG"
          title="Một góc nhà, nhiều cảm hứng."
          text="Gốm thủ công, ánh sáng ấm và những chi tiết làm nên không gian của bạn."
          image="https://images.unsplash.com/photo-1612196808214-b8e1d6145a8c?auto=format&fit=crop&w=400&q=80"
          alt="Gốm"
        />
        <InspirationCard
          eyebrow="CÔNG NGHỆ & PHỤ KIỆN"
          title="Nâng cấp nhịp sống mỗi ngày."
          text="Âm thanh yêu thích, góc làm việc gọn gàng và phụ kiện đồng hành."
          image="https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=400&q=80"
          alt="Công nghệ"
        />
      </div>
    </div>
  );
}

function InspirationCard({
  eyebrow,
  title,
  text,
  image,
  alt,
}: {
  eyebrow: string;
  title: string;
  text: string;
  image: string;
  alt: string;
}) {
  return (
    <div className="flex flex-col items-center gap-6 rounded-2xl border border-border bg-white p-6 shadow-xs sm:flex-row">
      <div className="flex-1 space-y-2">
        <span className="text-[10px] font-bold uppercase text-amber-700">
          {eyebrow}
        </span>
        <h3 className="text-base font-bold text-heading">{title}</h3>
        <p className="text-xs text-muted">{text}</p>
        <button
          type="button"
          className="block cursor-default pt-2 text-xs font-bold text-primary hover:underline"
        >
          Khám phá thêm →
        </button>
      </div>
      <div className="h-36 w-36 shrink-0 overflow-hidden rounded-2xl">
        <img src={image} alt={alt} className="h-full w-full object-cover" />
      </div>
    </div>
  );
}

export function PromotionSection({
  vouchers,
  onGoToPromotions,
}: PromotionSectionProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <SectionHeading
          eyebrow="MUA SẮM THÊM HỨNG KHỞI"
          title="Ưu đãi cho lựa chọn của bạn"
        />
        <button
          type="button"
          onClick={onGoToPromotions}
          className="cursor-pointer text-xs font-bold text-primary hover:underline"
        >
          Xem tất cả khuyến mãi →
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-5 sm:grid-cols-3">
        {vouchers.slice(0, 3).map((voucher) => {
          const Icon =
            voucher.kind === "FREESHIP"
              ? Truck
              : voucher.kind === "FIXED"
                ? Gift
                : Tag;
          const discount =
            voucher.kind === "PERCENT"
              ? `Giảm ${voucher.discountValue}%`
              : `Giảm ${formatVnd(voucher.discountValue)}`;

          return (
            <div
              key={voucher.id}
              className="flex min-w-0 flex-col justify-between space-y-3 rounded-2xl border border-border bg-white p-2 shadow-xs sm:p-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted">
                  <span className="break-words">
                    {voucher.scope === "SHOP" && voucher.shopName
                      ? voucher.shopName
                      : "Ưu đãi mua sắm"}
                  </span>
                  <Icon className="h-3.5 w-3.5 text-amber-500" />
                </div>
                <h4 className="break-words text-sm font-extrabold text-heading sm:text-base">
                  {discount}
                </h4>
                <p className="break-words text-[11px] text-muted">
                  {voucher.title}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 pt-2 text-xs">
                <span className="max-w-full break-words rounded bg-indigo-50 px-2 py-0.5 font-mono font-bold text-primary">
                  {voucher.code}
                </span>
                <span className="break-words text-[10px] text-muted">
                  Từ {formatVnd(voucher.minOrderValue)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="text-[11px] text-slate-400">
        Mỗi mã dùng 1 lần/tài khoản, không cộng dồn và không áp dụng cho đấu
        giá. Nhập mã khi thanh toán.
      </div>
    </div>
  );
}

export function CallToAction({
  isLoggedIn,
  onGoToRegister,
  onOpenProducts,
}: CallToActionProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-white p-6 shadow-xs">
      {!isLoggedIn ? (
        <>
          <div>
            <h4 className="text-sm font-bold text-heading">
              Bắt đầu hành trình của bạn cùng Nexus.
            </h4>
            <p className="text-xs text-muted">
              Tạo tài khoản để mua sắm, theo dõi đơn hàng và tham gia đấu giá.
            </p>
          </div>
          <Button
            type="button"
            onClick={onGoToRegister}
            className="h-auto rounded-xl px-6 py-2.5 text-xs shadow-sm"
          >
            Tạo tài khoản →
          </Button>
        </>
      ) : (
        <>
          <div>
            <h4 className="text-sm font-bold text-heading">
              Lựa chọn tiếp theo đang chờ bạn.
            </h4>
            <p className="text-xs text-muted">
              Tiếp tục khám phá sản phẩm hoặc tìm một phiên đấu giá thú vị.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProducts}
            className="rounded-xl bg-primary px-6 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-primary-hover"
          >
            Tiếp tục khám phá →
          </button>
        </>
      )}
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div>
      <span className="text-[10px] font-bold uppercase text-muted">
        {eyebrow}
      </span>
      <h2 className="text-xl font-extrabold text-heading">{title}</h2>
      {description && <p className="text-xs text-muted">{description}</p>}
    </div>
  );
}

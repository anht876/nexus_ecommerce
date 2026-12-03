import { ExternalLink } from "lucide-react";

export function HeroSection({
  onOpenProducts,
  onOpenAuctions,
}: {
  onOpenProducts?: () => void;
  onOpenAuctions?: () => void;
}) {
  return (
    <div className="relative rounded-3xl overflow-hidden bg-heading text-white p-8 sm:p-12 shadow-xl">
      <div className="absolute right-0 top-0 w-1/2 h-full opacity-20 pointer-events-none hidden md:block">
        <img
          src="https://images.unsplash.com/photo-1612196808214-b8e1d6145a8c?auto=format&fit=crop&w=1000&q=80"
          alt="Decorative"
          className="w-full h-full object-cover"
        />
      </div>
      <div className="relative z-10 max-w-xl space-y-5">
        <span className="text-xs font-bold tracking-widest uppercase text-indigo-400">
          MUA SẮM & ĐẤU GIÁ CÙNG NEXUS
        </span>
        <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight">
          Tìm điều bạn thích.
          <br />
          Chọn điều xứng đáng.
        </h1>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          Từ những món đồ cho mỗi ngày đến lựa chọn đáng sưu tầm. Khám phá sản
          phẩm và phiên đấu giá theo cách của bạn.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenProducts}
            className="px-6 py-3 bg-primary hover:bg-primary-hover text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center gap-2"
          >
            <span>Khám phá sản phẩm</span>
            <span>→</span>
          </button>
          <button
            type="button"
            onClick={onOpenAuctions}
            className="px-6 py-3 bg-white hover:bg-slate-100 text-heading text-xs font-bold rounded-xl shadow-sm transition-all"
          >
            Xem đấu giá
          </button>
        </div>
      </div>
      <div className="absolute right-8 bottom-8 hidden lg:flex items-center gap-2 bg-slate-900/80 backdrop-blur border border-slate-700 px-4 py-2 rounded-xl text-xs text-slate-300">
        <span>TUYỂN CHỌN NEXUS: Những món đồ, nhiều cảm hứng</span>
        <ExternalLink className="w-3.5 h-3.5" />
      </div>
    </div>
  );
}

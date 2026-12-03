import React from "react";
import {
  ArrowLeft,
  BadgeCheck,
  MessageSquareText,
  ShieldCheck,
  Star,
  TrendingUp,
} from "lucide-react";

type Props = {
  onBack: () => void;
  sellerName: string;
};

const Metric: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
}> = ({ icon, label, value, detail }) => (
  <div className="rounded-2xl border border-border bg-white p-5">
    <div className="mb-3 flex items-center gap-2 text-primary">
      {icon}
      <span className="text-xs font-semibold text-muted">{label}</span>
    </div>
    <p className="text-3xl font-black text-heading">{value}</p>
    <p className="mt-1 text-xs text-muted">{detail}</p>
  </div>
);

export const ReputationView: React.FC<Props> = ({ onBack, sellerName }) => (
  <main className="min-h-screen bg-page px-4 py-8 md:px-8">
    <div className="mx-auto max-w-5xl space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-semibold text-text-secondary hover:text-primary"
      >
        <ArrowLeft size={16} /> Quay lại
      </button>
      <section className="rounded-3xl border border-border bg-white p-6 md:p-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="grid size-16 place-items-center rounded-2xl bg-indigo-50 text-2xl font-black text-primary">
              {sellerName === "Người bán"
                ? "NB"
                : sellerName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-muted">
                Hồ sơ uy tín công khai
              </p>
              <h1 className="text-2xl font-extrabold text-heading">
                {sellerName}
              </h1>
              <p className="mt-1 flex items-center gap-1 text-sm text-emerald-700">
                <BadgeCheck size={16} /> Người bán
              </p>
            </div>
          </div>
          <div className="rounded-2xl bg-slate-100 px-6 py-4">
            <p className="text-xs font-semibold text-text-secondary">
              TRUST SCORE
            </p>
            <p className="mt-1 text-3xl font-black text-heading">Chưa có</p>
            <span className="text-sm font-bold text-text-secondary">
              Đang cập nhật
            </span>
          </div>
        </div>
      </section>
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Metric
          icon={<TrendingUp size={20} />}
          label="Tổng giao dịch"
          value="Chưa có"
          detail="Đang cập nhật"
        />
        <Metric
          icon={<ShieldCheck size={20} />}
          label="Giao dịch thành công"
          value="Chưa có"
          detail="Đang cập nhật"
        />
        <Metric
          icon={<Star size={20} />}
          label="Tỷ lệ đánh giá tích cực"
          value="Chưa có"
          detail="Đang cập nhật"
        />
      </section>
      <section className="rounded-3xl border border-border bg-white p-6">
        <div className="mb-5 flex items-center gap-2">
          <MessageSquareText className="text-primary" />
          <div>
            <h2 className="text-lg font-extrabold text-heading">
              Nhận xét từ người mua
            </h2>
            <p className="text-xs text-muted">
              Chưa có dữ liệu đánh giá cho người bán này.
            </p>
          </div>
        </div>
        <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-text-secondary">
          Chưa có đánh giá nào.
        </div>
      </section>
    </div>
  </main>
);

import React from "react";
import { Eye, Gavel, PackageCheck, TrendingUp } from "lucide-react";
import type { ReputationSummary } from "../../../types/authType";
import { formatDateTime, formatNumber } from "../../../lib/format";
import { scoreTone } from "../../../utils/supportLabels";
import { TrustLevelBadge } from "../SupportBadges";

type ReputationScoreCardProps = {
  summary: ReputationSummary;
};

function StatTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Gavel;
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex items-center gap-1.5">
        <Icon className={`h-3.5 w-3.5 ${tone}`} />
        <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
          {label}
        </span>
      </div>
      <p className="mt-1 text-lg font-extrabold text-slate-900">
        {formatNumber(value)}
      </p>
    </div>
  );
}

export function ReputationScoreCard({ summary }: ReputationScoreCardProps) {
  const score = Number(summary.score ?? 0);
  const transactions = summary.transactionSummary;
  const clamped = Math.max(0, Math.min(100, score));

  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center gap-2 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-[11px] font-semibold text-sky-800">
        <Eye className="h-3.5 w-3.5 shrink-0" />
        Bộ phận hỗ trợ chỉ xem thông tin uy tín, không thể điều chỉnh điểm hoặc
        áp dụng hình thức xử lý.
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,260px)_1fr]">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Điểm uy tín
          </p>
          <div className="mt-1 flex items-end gap-2">
            <span className={`text-4xl font-extrabold ${scoreTone(score)}`}>
              {formatNumber(score)}
            </span>
            <span className="pb-1 text-xs font-semibold text-slate-400">
              / 100
            </span>
          </div>

          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"
            role="img"
            aria-label={`Điểm uy tín ${score} trên 100`}
          >
            <div
              className={`h-full rounded-full ${
                clamped >= 75
                  ? "bg-emerald-500"
                  : clamped >= 50
                    ? "bg-sky-500"
                    : clamped >= 30
                      ? "bg-amber-500"
                      : "bg-rose-500"
              }`}
              style={{ width: `${clamped}%` }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
              Cấp độ tin cậy
            </span>
            <TrustLevelBadge trustLevel={summary.trustLevel} />
          </div>

          <p className="mt-3 text-[11px] text-slate-400">
            Cập nhật: {formatDateTime(summary.updatedAt) || "Chưa có"}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatTile
            icon={TrendingUp}
            label="Tổng giao dịch"
            value={transactions?.total ?? 0}
            tone="text-sky-600"
          />
          <StatTile
            icon={PackageCheck}
            label="Đơn thành công"
            value={transactions?.successful ?? 0}
            tone="text-emerald-600"
          />
          <StatTile
            icon={PackageCheck}
            label="Đơn thất bại"
            value={transactions?.failed ?? 0}
            tone="text-rose-600"
          />
          <StatTile
            icon={Gavel}
            label="Đấu giá thành công"
            value={transactions?.successfulAuctions ?? 0}
            tone="text-emerald-600"
          />
          <StatTile
            icon={Gavel}
            label="Đấu giá thất bại"
            value={transactions?.failedAuctions ?? 0}
            tone="text-rose-600"
          />
        </div>
      </div>
    </div>
  );
}

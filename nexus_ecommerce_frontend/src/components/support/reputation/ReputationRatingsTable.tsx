import React from "react";
import { Star } from "lucide-react";
import type { RatingRecord } from "../../../types/supportType";
import { formatDateTime } from "../../../lib/format";
import {
  ratingStatusLabel,
  transactionTypeLabel,
} from "../../../utils/supportLabels";
import { SupportStateBlock } from "../SupportStateBlock";

type ReputationRatingsTableProps = {
  items: RatingRecord[];
};

function Stars({ score }: { score: number }) {
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`${score} trên 5 điểm`}
    >
      {[1, 2, 3, 4, 5].map((step) => (
        <Star
          key={step}
          className={`h-3 w-3 ${
            step <= score
              ? "fill-amber-400 text-amber-400"
              : "fill-slate-200 text-slate-200"
          }`}
        />
      ))}
      <span className="ml-1 text-[11px] font-bold text-slate-700">{score}</span>
    </span>
  );
}

export function ReputationRatingsTable({ items }: ReputationRatingsTableProps) {
  if (items.length === 0) {
    return (
      <SupportStateBlock
        state="empty"
        title="Chưa có đánh giá"
        description="Người dùng này chưa nhận được đánh giá nào từ giao dịch hoặc đấu giá."
        compact
      />
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-2.5">Điểm</th>
            <th className="px-4 py-2.5">Loại giao dịch</th>
            <th className="px-4 py-2.5">Nhận xét</th>
            <th className="px-4 py-2.5">Tình trạng</th>
            <th className="px-4 py-2.5">Thời điểm</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((rating) => (
            <tr key={rating.id} className="hover:bg-slate-50/80">
              <td className="px-4 py-2.5">
                <Stars score={rating.score} />
              </td>
              <td className="px-4 py-2.5 text-slate-700">
                {transactionTypeLabel(rating.transaction_type)}
              </td>
              <td className="max-w-xs px-4 py-2.5 text-slate-600">
                {rating.comment || (
                  <span className="text-slate-400">Không có nhận xét</span>
                )}
              </td>
              <td className="px-4 py-2.5">
                <span
                  className={`text-[11px] font-semibold ${
                    rating.status === "DISPUTED"
                      ? "text-amber-700"
                      : rating.status === "REMOVED"
                        ? "text-slate-400"
                        : "text-emerald-700"
                  }`}
                >
                  {ratingStatusLabel(rating.status)}
                </span>
              </td>
              <td className="px-4 py-2.5 text-slate-500">
                {formatDateTime(rating.submitted_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

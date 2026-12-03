import React from "react";
import type { PenaltyRecord } from "../../../types/supportType";
import { formatDateTime } from "../../../lib/format";
import {
  penaltyStatusLabel,
  penaltyTypeLabel,
  restrictedActionsLabel,
} from "../../../utils/supportLabels";
import { SupportStateBlock } from "../SupportStateBlock";

type ReputationPenaltiesTableProps = {
  items: PenaltyRecord[];
};

export function ReputationPenaltiesTable({
  items,
}: ReputationPenaltiesTableProps) {
  if (items.length === 0) {
    return (
      <SupportStateBlock
        state="empty"
        title="Không có lịch sử xử lý"
        description="Người dùng này chưa từng bị áp dụng hình thức xử lý nào."
        compact
      />
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-2.5">Hình thức</th>
            <th className="px-4 py-2.5">Điểm thay đổi</th>
            <th className="px-4 py-2.5">Lý do</th>
            <th className="px-4 py-2.5">Phạm vi hạn chế</th>
            <th className="px-4 py-2.5">Hiệu lực đến</th>
            <th className="px-4 py-2.5">Tình trạng</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((penalty) => {
            const delta = Number(penalty.score_delta);
            return (
              <tr key={penalty.id} className="hover:bg-slate-50/80">
                <td className="px-4 py-2.5 font-semibold text-slate-900">
                  {penaltyTypeLabel(penalty.penalty_type)}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`font-bold ${
                      delta < 0 ? "text-rose-600" : "text-emerald-600"
                    }`}
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </span>
                </td>
                <td className="max-w-xs px-4 py-2.5 text-slate-600">
                  {penalty.reason || (
                    <span className="text-slate-400">Không ghi nhận</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-slate-600">
                  {restrictedActionsLabel(penalty.restricted_actions)}
                </td>
                <td className="px-4 py-2.5 text-slate-500">
                  {penalty.restriction_until
                    ? formatDateTime(penalty.restriction_until)
                    : "Không thời hạn"}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={`text-[11px] font-semibold ${
                      penalty.status === "ACTIVE"
                        ? "text-rose-700"
                        : "text-slate-400"
                    }`}
                  >
                    {penaltyStatusLabel(penalty.status)}
                  </span>
                  <span className="mt-0.5 block text-[10px] text-slate-400">
                    {formatDateTime(penalty.created_at)}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

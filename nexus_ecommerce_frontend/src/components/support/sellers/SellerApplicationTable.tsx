import React from "react";
import { Eye } from "lucide-react";
import type { SellerApplication } from "../../../types/supportType";
import { formatDateTime } from "../../../lib/format";
import { useSellerApplicationReviewerNames } from "../../../hooks/useSellerApplicationReviewerNames";
import { ApplicationStatusBadge } from "../SupportBadges";
import { getInitials } from "../supportNav";

type SellerApplicationTableProps = {
  items: SellerApplication[];
  status: SellerApplication["status"];
  onOpenDetail: (application: SellerApplication) => void;
};

export function SellerApplicationTable({
  items,
  status,
  onOpenDetail,
}: SellerApplicationTableProps) {
  const showReviewer = status === "APPROVED" || status === "REJECTED";
  const reviewerNames = useSellerApplicationReviewerNames(
    items.map((application) => application.reviewedBy),
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-3">Người đăng ký</th>
            <th className="px-4 py-3">Tên gian hàng</th>
            <th className="px-4 py-3">Ngày gửi</th>
            <th className="px-4 py-3">Tình trạng</th>
            {showReviewer && <th className="px-4 py-3">Người xử lý</th>}
            <th className="px-4 py-3 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((application) => (
            <tr
              key={application.id}
              className="transition-colors hover:bg-slate-50/80"
            >
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
                    {getInitials(
                      application.applicant?.fullName,
                      application.applicant?.email,
                    )}
                  </span>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(application)}
                      className="block truncate text-left font-bold text-slate-900 hover:text-sky-700"
                    >
                      {application.applicant?.fullName || "Chưa có tên"}
                    </button>
                    <span className="block truncate text-[11px] text-slate-500">
                      {application.applicant?.email}
                    </span>
                  </div>
                </div>
              </td>

              <td className="px-4 py-3">
                <span className="block font-semibold text-slate-900">
                  {application.shopName}
                </span>
                {application.shopDescription && (
                  <span className="mt-0.5 block max-w-xs truncate text-[11px] text-slate-500">
                    {application.shopDescription}
                  </span>
                )}
              </td>

              <td className="px-4 py-3 text-slate-600">
                {formatDateTime(application.submittedAt) || "Chưa có"}
              </td>

              <td className="px-4 py-3">
                <ApplicationStatusBadge status={application.status} />
              </td>

              {showReviewer && (
                <td className="px-4 py-3 text-slate-600">
                  <span className="block max-w-[10rem] truncate">
                    {(application.reviewedBy &&
                      reviewerNames[application.reviewedBy]) ||
                      "Chưa có"}
                  </span>
                  <span className="mt-1 block text-[10px] text-slate-400">
                    {formatDateTime(application.reviewedAt) ||
                      "Chưa có thời gian"}
                  </span>
                </td>
              )}

              <td className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => onOpenDetail(application)}
                  title="Xem chi tiết hồ sơ"
                  className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-sky-600"
                >
                  <Eye className="h-4 w-4" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

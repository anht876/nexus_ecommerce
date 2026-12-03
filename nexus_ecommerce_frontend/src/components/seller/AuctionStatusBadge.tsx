import {
  CalendarClock,
  CheckCircle2,
  FileEdit,
  Flag,
  Radio,
  XCircle,
} from "lucide-react";
import type { AuctionStatus } from "../../types/auctionType";

const labels: Record<AuctionStatus, string> = {
  DRAFT: "Bản nháp",
  SCHEDULED: "Đã lên lịch",
  ACTIVE: "Đang diễn ra",
  ENDED: "Đã kết thúc",
  CANCELLED: "Đã hủy",
  SETTLED: "Đã quyết toán",
};

const styles: Record<AuctionStatus, string> = {
  DRAFT: "border-slate-200 bg-slate-100 text-slate-700",
  SCHEDULED: "border-amber-200 bg-amber-50 text-amber-800",
  ACTIVE: "border-blue-200 bg-blue-50 text-blue-700",
  ENDED: "border-slate-300 bg-slate-100 text-slate-700",
  CANCELLED: "border-rose-200 bg-rose-50 text-rose-700",
  SETTLED: "border-emerald-200 bg-emerald-50 text-emerald-700",
};

const icons: Record<AuctionStatus, typeof FileEdit> = {
  DRAFT: FileEdit,
  SCHEDULED: CalendarClock,
  ACTIVE: Radio,
  ENDED: Flag,
  CANCELLED: XCircle,
  SETTLED: CheckCircle2,
};

export function AuctionStatusBadge({ status }: { status: AuctionStatus }) {
  const Icon = icons[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {labels[status]}
    </span>
  );
}

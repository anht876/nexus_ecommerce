import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { formatNumber } from "../../lib/format";
import type {
  ReputationRatings,
  ReputationSummary,
} from "../../types/authType";

type ReputationPanelProps = {
  summary: ReputationSummary | null;
  ratings: ReputationRatings | null;
  loading: boolean;
  error: boolean;
  page: number;
  onRetry: () => void;
  onPrevious: () => void;
  onNext: () => void;
};

export function ReputationPanel({
  summary,
  ratings,
  loading,
  error,
  page,
  onRetry,
  onPrevious,
  onNext,
}: ReputationPanelProps) {
  if (loading && !summary) {
    return (
      <div className="py-20 text-center text-xs text-muted">
        Đang tải điểm danh tiếng...
      </div>
    );
  }
  if (error && !summary) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm font-bold text-heading mb-3">
          Không thể tải điểm danh tiếng
        </p>
        <Button
          type="button"
          onClick={onRetry}
          className="h-auto px-4 py-2 rounded-lg text-xs"
        >
          Thử lại
        </Button>
      </div>
    );
  }
  if (!summary) return null;

  const total = Math.max(0, summary.transactionSummary.total);
  const successful = Math.max(0, summary.transactionSummary.successful);
  const successRate = total ? Math.round((successful / total) * 100) : 0;
  const score = Math.min(100, Math.max(0, summary.score));
  const totalPages = ratings
    ? Math.max(
        1,
        Math.ceil(ratings.pagination.total / ratings.pagination.limit),
      )
    : 1;

  return (
    <div className="space-y-5">
      <div className="border-b border-border pb-4">
        <h2 className="text-lg font-extrabold text-heading">Điểm danh tiếng</h2>
        <p className="text-xs text-muted mt-1">
          Theo dõi mức độ tin cậy của bạn qua các giao dịch trên Nexus.
        </p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-[180px_1fr] gap-5 items-center rounded-2xl border border-info-border bg-info-surface p-5">
        <div className="mx-auto w-32 h-32 rounded-full border-[10px] border-primary/15 flex items-center justify-center">
          <div className="text-center">
            <div className="text-3xl font-black text-primary">
              {formatNumber(score)}
            </div>
            <div className="text-[10px] text-muted font-bold">/ 100</div>
          </div>
        </div>
        <div>
          <p className="text-[11px] uppercase tracking-wider font-bold text-primary">
            Điểm tín nhiệm SRS
          </p>
          <h3 className="text-xl font-extrabold text-heading mt-1">
            {summary.trustLevel || "Chưa phân hạng"}
          </h3>
          <p className="text-xs text-muted mt-2">
            Điểm được cập nhật dựa trên lịch sử giao dịch và đánh giá của cộng
            đồng.
          </p>
          <div className="mt-4 h-2 rounded-full bg-white overflow-hidden">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${score}%` }}
            />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Tổng giao dịch" value={formatNumber(total)} />
        <Stat
          label="Tỷ lệ hoàn tất"
          value={`${successRate}%`}
          detail={`${formatNumber(successful)}/${formatNumber(total)}`}
        />
        <Stat label="Giao dịch thành công" value={formatNumber(successful)} />
        <Stat
          label="Giao dịch thất bại"
          value={formatNumber(Math.max(0, summary.transactionSummary.failed))}
        />
      </div>
      <div className="rounded-2xl border border-border p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-heading">
              Đánh giá từ cộng đồng
            </h3>
            <p className="text-xs text-muted mt-1">
              {ratings?.averageScore == null
                ? "Chưa có điểm trung bình"
                : `Trung bình ${ratings.averageScore.toFixed(1)} / 5`}
            </p>
          </div>
          <span className="text-amber-500 text-lg">★</span>
        </div>
        {!ratings?.items.length ? (
          <p className="py-8 text-center text-xs text-muted">
            Chưa có đánh giá nào.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {ratings.items.map((rating) => (
              <div key={rating.id} className="border-t border-border pt-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-heading">
                    {rating.rater_name || "Người dùng Nexus"}
                  </span>
                  <span className="text-xs font-bold text-amber-600">
                    {"★".repeat(Math.max(0, Math.min(5, rating.score)))}
                  </span>
                </div>
                <p className="text-xs text-muted mt-1">
                  {rating.comment || "Không có nhận xét."}
                </p>
                <p className="text-[10px] text-subtle mt-1">
                  {formatDateTime(rating.submitted_at)}
                </p>
              </div>
            ))}
          </div>
        )}
        {ratings && totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={page <= 1}
              onClick={onPrevious}
              className="h-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Trước
            </Button>
            <span className="text-[11px] text-muted">
              Trang {page} / {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={page >= totalPages}
              onClick={onNext}
              className="h-auto inline-flex items-center gap-1 px-2.5 py-1.5 text-xs disabled:opacity-40"
            >
              Sau <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string | number;
  detail?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-3">
      <div className="text-[10px] text-muted">{label}</div>
      <div className="text-lg font-black text-heading mt-1">{value}</div>
      {detail && <div className="text-[10px] text-muted mt-0.5">{detail}</div>}
    </div>
  );
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("vi-VN");
}

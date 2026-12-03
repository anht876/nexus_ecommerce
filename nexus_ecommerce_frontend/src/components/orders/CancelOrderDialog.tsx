import { useEffect, useState } from "react";
import { X, AlertTriangle, Loader2 } from "lucide-react";

interface CancelOrderDialogProps {
  isOpen: boolean;
  orderCode: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

const CANCELLATION_REASONS = [
  "Thay đổi địa chỉ nhận hàng",
  "Muốn thay đổi sản phẩm hoặc phân loại",
  "Tìm thấy mức giá phù hợp hơn",
  "Không còn nhu cầu mua sản phẩm này",
  "Lý do khác",
];

export function CancelOrderDialog({
  isOpen,
  orderCode,
  isSubmitting,
  onClose,
  onConfirm,
}: CancelOrderDialogProps) {
  const [selectedReason, setSelectedReason] = useState<string>(
    CANCELLATION_REASONS[0],
  );
  const [customReason, setCustomReason] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setSelectedReason(CANCELLATION_REASONS[0]);
    setCustomReason("");
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const finalReason =
    selectedReason === "Lý do khác"
      ? customReason.trim() || "Lý do khác"
      : selectedReason;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    onConfirm(finalReason);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-dialog-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-lg border border-border bg-surface shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-bg text-danger">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="cancel-dialog-title"
                className="text-base font-bold text-text"
              >
                Hủy đơn hàng?
              </h2>
              <p className="tabular-nums text-xs text-text-muted">
                {orderCode}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Đóng hộp thoại hủy đơn"
            className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-subtle hover:text-text disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit}>
          <div className="px-5 py-4">
            <p className="text-sm text-text-secondary">
              Bạn có chắc muốn hủy đơn hàng này không? Vui lòng chọn lý do hủy
              để Nexus cải thiện trải nghiệm mua sắm của bạn.
            </p>

            <fieldset className="mt-4 space-y-2">
              <legend className="mb-2 text-xs font-semibold text-text">
                Lý do hủy đơn
              </legend>
              {CANCELLATION_REASONS.map((reason) => {
                const isSelected = selectedReason === reason;
                return (
                  <label
                    key={reason}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors ${
                      isSelected
                        ? "border-primary bg-primary-soft/60 text-text font-medium"
                        : "border-border bg-surface text-text-secondary hover:bg-bg"
                    }`}
                  >
                    <input
                      type="radio"
                      name="cancelReason"
                      value={reason}
                      checked={isSelected}
                      onChange={() => setSelectedReason(reason)}
                      disabled={isSubmitting}
                      className="h-4 w-4 accent-primary"
                    />
                    <span>{reason}</span>
                  </label>
                );
              })}
            </fieldset>

            {selectedReason === "Lý do khác" && (
              <div className="mt-3">
                <label htmlFor="custom-cancel-reason" className="sr-only">
                  Nhập lý do hủy đơn
                </label>
                <textarea
                  id="custom-cancel-reason"
                  rows={3}
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Nhập lý do hủy đơn của bạn (không bắt buộc)..."
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                />
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 border-t border-border-subtle bg-bg/50 px-5 py-3.5 rounded-b-lg">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-surface px-4 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Quay lại
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-danger px-4 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger focus-visible:ring-offset-2"
            >
              {isSubmitting && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              <span>{isSubmitting ? "Đang xử lý..." : "Xác nhận hủy"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

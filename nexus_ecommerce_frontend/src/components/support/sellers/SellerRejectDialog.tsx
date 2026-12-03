import React from "react";
import { useFormik } from "formik";
import * as Yup from "yup";
import { Loader2, XCircle } from "lucide-react";
import { Button } from "../../ui/button";
import { SupportModal } from "../SupportShell";

type SellerRejectDialogProps = {
  shopName: string;
  applicantName: string;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
};

const MIN_REASON_LENGTH = 10;
const MAX_REASON_LENGTH = 500;

const sellerRejectSchema = Yup.object({
  reason: Yup.string()
    .trim()
    .required("Vui lòng nhập lý do từ chối.")
    .min(MIN_REASON_LENGTH, `Lý do phải có ít nhất ${MIN_REASON_LENGTH} ký tự.`)
    .max(MAX_REASON_LENGTH, `Lý do không vượt quá ${MAX_REASON_LENGTH} ký tự.`),
});

export function SellerRejectDialog({
  shopName,
  applicantName,
  submitting,
  onCancel,
  onConfirm,
}: SellerRejectDialogProps) {
  const formik = useFormik({
    initialValues: { reason: "" },
    validationSchema: sellerRejectSchema,
    onSubmit: ({ reason: submittedReason }) => {
      onConfirm(submittedReason.trim());
    },
  });
  const trimmed = formik.values.reason.trim();
  const error =
    formik.touched.reason || formik.submitCount > 0
      ? formik.errors.reason
      : undefined;

  return (
    <SupportModal
      title="Từ chối hồ sơ người bán"
      subtitle={`${shopName} • ${applicantName}`}
      onClose={onCancel}
      width="max-w-lg"
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={onCancel}
            disabled={submitting}
          >
            Hủy
          </Button>
          <Button
            size="sm"
            type="submit"
            form="seller-reject-form"
            variant="destructive"
            className="text-xs"
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <XCircle className="h-3.5 w-3.5" />
            )}
            Xác nhận từ chối
          </Button>
        </>
      }
    >
      <form
        id="seller-reject-form"
        onSubmit={formik.handleSubmit}
        className="space-y-3"
      >
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900">
          Lý do từ chối sẽ được gửi tới người đăng ký, vì vậy hãy nêu rõ nội
          dung cần bổ sung hoặc chỉnh sửa để họ có thể gửi lại hồ sơ.
        </p>

        <div>
          <label
            htmlFor="seller-reject-reason"
            className="mb-1 block text-xs font-bold text-slate-700"
          >
            Lý do từ chối <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="seller-reject-reason"
            rows={4}
            name="reason"
            value={formik.values.reason}
            maxLength={MAX_REASON_LENGTH}
            onChange={formik.handleChange}
            onBlur={formik.handleBlur}
            aria-invalid={Boolean(error)}
            aria-describedby="seller-reject-hint"
            placeholder="Ví dụ: Mô tả gian hàng chưa rõ ngành hàng kinh doanh, vui lòng bổ sung chi tiết."
            className={`w-full resize-none rounded-lg border p-2.5 text-xs text-slate-900 outline-none focus:ring-2 ${
              error
                ? "border-rose-300 focus:border-rose-500 focus:ring-rose-100"
                : "border-slate-300 focus:border-sky-600 focus:ring-sky-100"
            }`}
          />
          <div
            id="seller-reject-hint"
            className="mt-1 flex items-center justify-between text-[11px]"
          >
            <span className={error ? "text-rose-600" : "text-slate-400"}>
              {error ||
                `Bắt buộc, từ ${MIN_REASON_LENGTH} đến ${MAX_REASON_LENGTH} ký tự.`}
            </span>
            <span className="text-slate-400">
              {trimmed.length}/{MAX_REASON_LENGTH}
            </span>
          </div>
        </div>
      </form>
    </SupportModal>
  );
}

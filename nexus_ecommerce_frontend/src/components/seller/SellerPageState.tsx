import type { ReactNode } from "react";
import { errorText, getSellerError } from "../../utils/sellerCenterFormat";
export function SellerPageState({
  loading,
  error,
  retry,
  children,
}: {
  loading: boolean;
  error: unknown;
  retry: () => void;
  children: ReactNode;
}) {
  if (loading)
    return (
      <div
        role="status"
        className="rounded-xl border bg-white p-10 text-center text-sm text-slate-500"
      >
        Đang tải dữ liệu…
      </div>
    );
  if (error) {
    const status = getSellerError(error)?.status;
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800"
      >
        <p>{errorText(error)}</p>
        {status !== 401 && status !== 403 && (
          <button
            className="mt-3 rounded-lg border border-rose-300 px-3 py-2 text-sm font-semibold"
            onClick={retry}
          >
            Thử lại
          </button>
        )}
      </div>
    );
  }
  return <>{children}</>;
}

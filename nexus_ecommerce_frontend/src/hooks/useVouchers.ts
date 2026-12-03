import { useCallback, useEffect, useState } from "react";
import { listVouchers } from "../api/commerceApi";
import type { Voucher } from "../types/commerceType";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

interface UseVouchersResult {
  vouchers: Voucher[];
  loading: boolean;
  errorMessage: string;
  reload: () => void;
}

/** Tải danh sách mã giảm giá công khai (`GET /vouchers`), dùng chung cho Kho ưu đãi và giỏ hàng. */
export function useVouchers(
  onError?: (message: string) => void,
): UseVouchersResult {
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMessage("");
    listVouchers(controller.signal)
      .then((items) => setVouchers(items))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        const message = getFriendlyErrorMessage(
          error,
          "Không thể tải danh sách ưu đãi. Vui lòng thử lại.",
        );
        setErrorMessage(message);
        onError?.(message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // onError chỉ dùng để báo lỗi, không cần tải lại khi hàm thay đổi.
  }, [reloadToken]);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  return { vouchers, loading, errorMessage, reload };
}

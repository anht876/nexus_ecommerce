import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelCheckoutSession,
  createCheckoutQuote,
  createDirectBuyQuote,
} from "../api/checkoutApi";
import { promotionErrorMessage } from "../utils/promotionErrors";
import type { CheckoutQuote, DirectBuyIntent } from "../types/checkoutType";

/** Báo giá còn dưới mức này thì tạo báo giá mới trước khi xác nhận. */
const MIN_REMAINING_MS = 30_000;

const normalize = (code: string) => code.trim().toUpperCase();

/** Khoá so sánh cho một báo giá: BE băm cả mã giảm giá lẫn danh sách dòng đã chọn. */
const quoteKey = (
  code: string,
  selectedCartItemIds: string[],
  directBuy?: DirectBuyIntent,
) =>
  JSON.stringify([
    normalize(code),
    [...selectedCartItemIds].sort(),
    directBuy?.skuId ?? "",
    directBuy?.quantity ?? 0,
  ]);

/**
 * Quản lý báo giá thanh toán (`POST /checkout/quote`).
 *
 * Mỗi báo giá có mã giảm giá sẽ giữ chỗ một lượt dùng mã ở BE, nên:
 * - chỉ giữ MỘT báo giá tại một thời điểm, báo giá cũ được hủy khi tạo báo giá mới;
 * - khi xác nhận đơn, dùng lại báo giá đang có nếu mã không đổi và chưa hết hạn;
 * - rời trang mà chưa xác nhận thì hủy báo giá để trả lại lượt dùng mã.
 *
 * `selectedCartItemIds` là các dòng giỏ hàng khách đã tick; đổi danh sách này thì phải báo giá lại.
 */
export function useCheckoutQuote(
  selectedCartItemIds: string[],
  directBuy?: DirectBuyIntent,
) {
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [applying, setApplying] = useState(false);
  const [codeError, setCodeError] = useState("");
  const quoteRef = useRef<{ quote: CheckoutQuote; key: string } | null>(null);
  // Giữ bản mới nhất để các callback không phải tạo lại khi danh sách đổi.
  const idsRef = useRef(selectedCartItemIds);
  idsRef.current = selectedCartItemIds;
  const directBuyRef = useRef<DirectBuyIntent | undefined>(directBuy);
  directBuyRef.current = directBuy;
  const confirmedRef = useRef(false);
  const seqRef = useRef(0);
  const aliveRef = useRef(true);

  const release = useCallback(() => {
    const current = quoteRef.current;
    quoteRef.current = null;
    setQuote(null);
    if (current && !confirmedRef.current) {
      void cancelCheckoutSession(current.quote.checkoutSessionId).catch(() => {
        // Không hủy được thì phiên tự hết hạn ở BE; không cần báo người dùng.
      });
    }
  }, []);

  const requestQuote = useCallback(
    async (code: string): Promise<CheckoutQuote> => {
      const ids = idsRef.current;
      const directBuyLine = directBuyRef.current;
      if (ids.length === 0 && !directBuyLine) {
        throw new Error("Chưa chọn sản phẩm nào để thanh toán.");
      }
      release();
      const seq = ++seqRef.current;
      const next = directBuyLine
        ? await createDirectBuyQuote(directBuyLine, normalize(code))
        : await createCheckoutQuote(ids, normalize(code));
      // Có yêu cầu mới hơn hoặc trang đã đóng: hủy báo giá vừa tạo để không giữ chỗ thừa.
      if (seq !== seqRef.current || !aliveRef.current) {
        void cancelCheckoutSession(next.checkoutSessionId).catch(() => {});
        throw new DOMException("Superseded", "AbortError");
      }
      quoteRef.current = {
        quote: next,
        key: quoteKey(code, ids, directBuyLine),
      };
      setQuote(next);
      return next;
    },
    [release],
  );

  /** Áp mã; để trống nghĩa là không dùng mã giảm giá. */
  const applyCode = useCallback(
    async (code: string): Promise<boolean> => {
      setApplying(true);
      setCodeError("");
      try {
        await requestQuote(code);
        return true;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return false;
        }
        setCodeError(promotionErrorMessage(error));
        return false;
      } finally {
        if (aliveRef.current) setApplying(false);
      }
    },
    [requestQuote],
  );

  /** Báo giá dùng để xác nhận đơn: dùng lại báo giá hiện tại nếu còn hợp lệ. */
  const ensureQuote = useCallback(
    async (code: string): Promise<CheckoutQuote> => {
      const current = quoteRef.current;
      if (
        current &&
        current.key === quoteKey(code, idsRef.current, directBuyRef.current) &&
        Date.parse(current.quote.expiresAt) - Date.now() > MIN_REMAINING_MS
      ) {
        return current.quote;
      }
      return requestQuote(code);
    },
    [requestQuote],
  );

  /** Gọi sau khi BE xác nhận đơn: phiên đã dùng, không được hủy nữa. */
  const markConfirmed = useCallback(() => {
    confirmedRef.current = true;
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      seqRef.current += 1;
      release();
    };
  }, [release]);

  return {
    quote,
    applying,
    codeError,
    clearCodeError: () => setCodeError(""),
    applyCode,
    ensureQuote,
    release,
    markConfirmed,
  };
}

import { useEffect, useState } from "react";
import {
  getSellerOrder,
  getSellerOrderInvoices,
  getSellerOrderPayment,
} from "../../api/sellerOrderApi";
import { submitTransactionRating } from "../../api/reputationApi";
import { useToast } from "../ToastProvider";
import { Button } from "../ui/button";
import type {
  SellerInvoice,
  SellerJsonValue,
  SellerOrderDetail,
  SellerOrderListItem,
  SellerPayment,
} from "../../types/sellerOrderType";
import {
  errorText,
  formatSellerDate,
  formatSellerMoney,
  getSellerError,
} from "../../utils/sellerCenterFormat";
type DetailPart<T> = { value: T | null; error: unknown };
const alreadyRatedKey = (userId: string, orderId: string) =>
  `nexus-rated-order:${userId}:${orderId}`;
function DetailBlock<T>({
  title,
  part,
  children,
}: {
  title: string;
  part: DetailPart<T>;
  children: (value: T) => React.ReactNode;
}) {
  return (
    <section className="rounded-xl border p-4">
      <h3 className="font-semibold">{title}</h3>
      {part.error ? (
        <p role="alert" className="mt-2 text-sm text-rose-700">
          {errorText(part.error)}
        </p>
      ) : part.value ? (
        <div className="mt-3 space-y-2 text-sm">{children(part.value)}</div>
      ) : (
        <p className="mt-2 text-sm text-slate-500">Đang tải…</p>
      )}
    </section>
  );
}
export function SellerOrderDetailDrawer({
  order,
  userId,
  onClose,
}: {
  order: SellerOrderListItem;
  userId: string;
  onClose: () => void;
}) {
  const { success, error: toastError } = useToast();
  const [detail, setDetail] = useState<DetailPart<SellerOrderDetail>>({
    value: null,
    error: null,
  });
  const [payment, setPayment] = useState<DetailPart<SellerPayment[]>>({
    value: null,
    error: null,
  });
  const [invoices, setInvoices] = useState<DetailPart<SellerInvoice[]>>({
    value: null,
    error: null,
  });
  const [loading, setLoading] = useState(true);
  const [score, setScore] = useState(5);
  const [comment, setComment] = useState("");
  const [ratingBusy, setRatingBusy] = useState(false);
  const [rated, setRated] = useState(() => {
    try {
      return (
        sessionStorage.getItem(alreadyRatedKey(userId, order.id)) === "true"
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setDetail({ value: null, error: null });
    setPayment({ value: null, error: null });
    setInvoices({ value: null, error: null });
    Promise.allSettled([
      getSellerOrder(order.id),
      getSellerOrderPayment(order.id),
      getSellerOrderInvoices(order.id),
    ])
      .then(([d, p, i]) => {
        if (!active) return;
        setDetail(
          d.status === "fulfilled"
            ? { value: d.value, error: null }
            : { value: null, error: d.reason },
        );
        setPayment(
          p.status === "fulfilled"
            ? { value: p.value.payments, error: null }
            : { value: null, error: p.reason },
        );
        setInvoices(
          i.status === "fulfilled"
            ? { value: i.value.invoices, error: null }
            : { value: null, error: i.reason },
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [order.id]);
  const rateBuyer = async () => {
    setRatingBusy(true);
    try {
      await submitTransactionRating(
        "ORDER",
        order.id,
        score,
        comment.trim() || undefined,
      );
      setRated(true);
      try {
        sessionStorage.setItem(alreadyRatedKey(userId, order.id), "true");
      } catch {}
      success("Đã gửi đánh giá người mua.");
    } catch (reason) {
      const api = getSellerError(reason);
      if (api?.code === "TRANSACTION_ALREADY_RATED") {
        setRated(true);
        try {
          sessionStorage.setItem(alreadyRatedKey(userId, order.id), "true");
        } catch {}
        toastError("Giao dịch này đã được bạn đánh giá trước đó.");
      } else if (api?.code === "TRANSACTION_NOT_ELIGIBLE_FOR_RATING")
        toastError("Giao dịch chưa đủ điều kiện để đánh giá.");
      else if (api?.code === "NOT_A_TRANSACTION_PARTICIPANT")
        toastError("Tài khoản hiện tại không tham gia giao dịch này.");
      else if (api?.code === "SELF_RATING_NOT_ALLOWED")
        toastError("Không thể tự đánh giá chính mình.");
      else toastError(errorText(reason));
    } finally {
      setRatingBusy(false);
    }
  };
  const d = detail.value;
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/50 p-3 sm:p-6"
    >
      <div className="mx-auto my-4 max-w-3xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
        <header className="flex items-start justify-between border-b pb-4">
          <div>
            <p className="text-xs font-semibold uppercase text-emerald-700">
              Chi tiết đơn hàng
            </p>
            <h2 className="mt-1 text-xl font-bold">{order.orderNumber}</h2>
          </div>
          <button
            className="rounded-lg px-3 py-2 hover:bg-slate-100"
            aria-label="Đóng"
            onClick={onClose}
          >
            Đóng
          </button>
        </header>
        {loading && !d ? (
          <p role="status" className="py-8 text-center">
            Đang tải chi tiết…
          </p>
        ) : null}
        {detail.error && !d ? (
          <div
            role="alert"
            className="my-4 rounded-lg bg-rose-50 p-4 text-sm text-rose-800"
          >
            {getSellerError(detail.error)?.code ===
            "SELLER_ORDER_ITEM_NOT_FOUND"
              ? "Đơn này không có mặt hàng thuộc cửa hàng của bạn."
              : getSellerError(detail.error)?.code === "ORDER_NOT_FOUND"
                ? "Không tìm thấy đơn hàng."
                : errorText(detail.error)}
          </div>
        ) : null}
        {d && (
          <div className="mt-5 space-y-4">
            <section className="rounded-xl border p-4">
              <h3 className="font-semibold">Đơn hàng</h3>
              <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                <p>Mã: {d.orderNumber}</p>
                <p>Ngày đặt: {formatSellerDate(d.placedAt)}</p>
                <p>Trạng thái: {d.status}</p>
                <p>Thanh toán: {d.paymentStatus}</p>
                <p>Tiền tệ: {d.currencyCode}</p>
                <p>Hạn thanh toán: {formatSellerDate(d.paymentDeadline)}</p>
              </div>
            </section>
            <section className="rounded-xl border p-4">
              <h3 className="font-semibold">Địa chỉ nhận hàng</h3>
              <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                <p>Người nhận: {d.shippingAddress.recipientName}</p>
                <p>Điện thoại: {d.shippingAddress.phone}</p>
                <p>Địa chỉ: {d.shippingAddress.addressLine1}</p>
                <p>Chi tiết: {d.shippingAddress.addressLine2 || "—"}</p>
                <p>Quận / huyện: {d.shippingAddress.district}</p>
                <p>Thành phố: {d.shippingAddress.city}</p>
                <p>Mã bưu chính: {d.shippingAddress.postalCode}</p>
                <p>Quốc gia: {d.shippingAddress.countryCode}</p>
              </div>
            </section>
            <section className="rounded-xl border p-4">
              <h3 className="font-semibold">Mặt hàng của shop</h3>
              <div className="mt-3 divide-y">
                {d.items.map((item) => (
                  <article key={item.id} className="py-3">
                    <div className="flex flex-wrap justify-between gap-3">
                      <div>
                        <p className="font-medium">
                          {item.productSnapshot.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          SKU ID: {item.skuId} · Product ID:{" "}
                          {item.productSnapshot.productId}
                        </p>
                        <p className="text-xs text-slate-500">
                          Thuộc tính SKU:{" "}
                          {Object.entries(item.productSnapshot.skuAttributes)
                            .map(
                              ([key, value]) =>
                                `${key}: ${formatSkuValue(value)}`,
                            )
                            .join(" · ") || "—"}
                        </p>
                      </div>
                      <div className="text-right text-sm">
                        <p>
                          {item.quantity} ×{" "}
                          {formatSellerMoney(
                            item.unitPriceAmount,
                            d.currencyCode,
                          )}
                        </p>
                        <p>
                          Giảm giá:{" "}
                          {formatSellerMoney(
                            item.discountAmount,
                            d.currencyCode,
                          )}
                        </p>
                        <p className="font-semibold">
                          Thành tiền:{" "}
                          {formatSellerMoney(
                            item.lineTotalAmount,
                            d.currencyCode,
                          )}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <p className="mt-3 text-right font-bold">
                Tổng mặt hàng Seller:{" "}
                {formatSellerMoney(d.sellerTotalAmount, d.currencyCode)}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                Response productSnapshot hiện không có URL ảnh hoặc mã SKU; hiển
                thị name, skuId và thuộc tính đúng theo snapshot.
              </p>
            </section>
            <DetailBlock title="Thanh toán" part={payment}>
              {(items) =>
                items.length ? (
                  items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap justify-between gap-2 border-b pb-2"
                    >
                      <span>
                        {item.provider} · {item.status} · {item.paymentMethod}
                      </span>
                      <span>
                        {formatSellerMoney(item.amount, item.currencyCode)} ·{" "}
                        {formatSellerDate(item.createdAt)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p>Chưa có giao dịch thanh toán.</p>
                )
              }
            </DetailBlock>
            <DetailBlock title="Hóa đơn" part={invoices}>
              {(items) =>
                items.length ? (
                  items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap justify-between gap-2 border-b pb-2"
                    >
                      <span>
                        {item.invoiceNumber} · {item.status}
                      </span>
                      <span>
                        {formatSellerMoney(item.totalAmount, item.currencyCode)}{" "}
                        · {formatSellerDate(item.issuedAt)}
                      </span>
                    </div>
                  ))
                ) : (
                  <p>Chưa có hóa đơn.</p>
                )
              }
            </DetailBlock>
            {d.status === "COMPLETED" && (
              <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <h3 className="font-semibold">Đánh giá người mua</h3>
                {rated ? (
                  <p className="mt-2 text-sm text-emerald-800">
                    Đã đánh giá giao dịch này.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    <label className="block text-sm">
                      Điểm
                      <select
                        className="ml-2 rounded border p-2"
                        value={score}
                        onChange={(e) => setScore(Number(e.target.value))}
                      >
                        {[5, 4, 3, 2, 1].map((value) => (
                          <option key={value} value={value}>
                            {value} / 5
                          </option>
                        ))}
                      </select>
                    </label>
                    <textarea
                      className="w-full rounded-lg border p-3 text-sm"
                      placeholder="Bình luận tùy chọn"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                    />
                    <Button
                      disabled={ratingBusy}
                      onClick={() => void rateBuyer()}
                    >
                      {ratingBusy ? "Đang gửi…" : "Gửi đánh giá"}
                    </Button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function formatSkuValue(value: SellerJsonValue): string {
  if (value === null) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

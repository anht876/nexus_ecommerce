import type { AdminOrderDetail as Order } from "../../types/adminOrderType";
import { useSupportBuyerNames } from "../../hooks/useSupportBuyerNames";
import { SupportField } from "./SupportShell";

const labels: Record<string, string> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  PAID: "Đã thanh toán",
  PROCESSING: "Đang xử lý",
  SHIPPED: "Đang giao",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  PARTIALLY_REFUNDED: "Hoàn tiền một phần",
  REFUNDED: "Đã hoàn tiền",
};
const money = (value: string | number) =>
  `${new Intl.NumberFormat("vi-VN").format(Number(value))} ₫`;
const date = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const snapshotText = (snapshot: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = snapshot[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
};
const hiddenHistoryReasons = new Set([
  "CHECKOUT_CONFIRMED",
  "PAYMENT_CONFIRMED",
]);

export function SupportOrderDetail({ order }: { order: Order }) {
  const buyerNames = useSupportBuyerNames([order.buyerUserId]);
  return (
    <div className="space-y-5">
      <dl className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
        <SupportField
          label="Trạng thái"
          value={labels[order.status] ?? order.status}
        />
        <SupportField label="Thanh toán" value={order.paymentStatus} />
        <SupportField label="Tổng tiền" value={money(order.totalAmount)} />
        <SupportField
          label="Người mua"
          value={buyerNames[order.buyerUserId] ?? "Đang tải tên..."}
        />
        <SupportField label="Ngày đặt" value={date(order.createdAt)} />
      </dl>
      <section>
        <h3 className="mb-2 text-sm font-bold">Sản phẩm trong đơn</h3>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full min-w-[420px] text-left text-sm">
            <tbody className="divide-y divide-slate-100">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="p-3">
                    <p className="font-medium">
                      {snapshotText(item.productSnapshot, [
                        "name",
                        "productName",
                        "skuCode",
                        "sku",
                      ]) ?? "Sản phẩm"}
                    </p>
                    <p className="text-xs text-slate-500">
                      SKU{" "}
                      {snapshotText(item.productSnapshot, ["skuCode", "sku"]) ??
                        "Chưa có mã"}{" "}
                      · x{item.quantity}
                    </p>
                  </td>
                  <td className="p-3 text-right">
                    {money(item.lineTotalAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-bold">Lịch sử đơn hàng</h3>
        <div className="space-y-2">
          {order.statusHistory.map((entry, index) => (
            <div
              key={`${entry.createdAt}-${index}`}
              className="rounded-lg border border-slate-200 p-3"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">
                  {labels[entry.newStatus] ?? entry.newStatus}
                </span>
                <time className="text-xs text-slate-500">
                  {date(entry.createdAt)}
                </time>
              </div>
              {entry.reasonCode &&
                !hiddenHistoryReasons.has(entry.reasonCode) && (
                  <p className="mt-1 text-xs text-slate-500">
                    {entry.reasonCode}
                  </p>
                )}
            </div>
          ))}
        </div>
      </section>
      {order.refunds.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-bold">Lịch sử hoàn tiền</h3>
          <div className="space-y-2">
            {order.refunds.map((refund) => (
              <div
                key={refund.id}
                className="flex flex-wrap justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm"
              >
                <span>
                  {refund.refundChannel === "WALLET"
                    ? "Ví Nexus"
                    : "Cổng thanh toán"}{" "}
                  · {refund.status} · {refund.reasonCode}
                </span>
                <span>{money(refund.amount)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

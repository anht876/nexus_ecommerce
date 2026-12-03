import { useCallback, useEffect, useState } from "react";
import {
  listAdminIntakeRequests,
  receiveAdminIntakeRequest,
  rejectAdminIntakeRequest,
} from "../../api/inventoryIntakeApi";
import { listAdminInventorySkus } from "../../api/adminInventoryApi";
import type { InventoryIntakeRequest } from "../../types/inventoryIntakeType";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useToast } from "../ToastProvider";

export function AdminIntakeRequests({
  onReviewed,
}: {
  onReviewed: () => void;
}) {
  const { success, error: showError } = useToast();
  const [requests, setRequests] = useState<InventoryIntakeRequest[]>([]);
  const [skuCodesById, setSkuCodesById] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setLoading(true);
    Promise.all([
      listAdminIntakeRequests(),
      listAdminInventorySkus().catch(() => []),
    ])
      .then(([items, skus]) => {
        setRequests(items);
        setSkuCodesById(new Map(skus.map((sku) => [sku.skuId, sku.skuCode])));
      })
      .catch(() => showError("Không thể tải yêu cầu nhập kho."))
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => refresh(), [refresh]);

  function receive(request: InventoryIntakeRequest) {
    const quantity = Number(quantities[request.id] ?? request.requested_qty);
    if (!Number.isSafeInteger(quantity) || quantity < 1) return;
    const payload = {
      quantity,
      reason: reasons[request.id]?.trim() || undefined,
    };
    setBusyId(request.id);
    receiveAdminIntakeRequest(request.id, payload)
      .then(() => {
        success("Đã xác nhận số lượng thực nhận.");
        refresh();
        onReviewed();
      })
      .catch(() => showError("Không thể xác nhận yêu cầu. Vui lòng thử lại."))
      .finally(() => setBusyId(null));
  }

  function reject(request: InventoryIntakeRequest) {
    const reason = reasons[request.id]?.trim() ?? "";
    if (reason.length < 5) return;
    setBusyId(request.id);
    rejectAdminIntakeRequest(request.id, reason)
      .then(() => {
        success("Đã từ chối yêu cầu nhập kho.");
        refresh();
      })
      .catch(() => showError("Không thể từ chối yêu cầu. Vui lòng thử lại."))
      .finally(() => setBusyId(null));
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900">
            Yêu cầu nhập kho chờ xử lý
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Xác nhận theo số lượng thực nhận tại kho.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={refresh}
          disabled={loading}
        >
          Làm mới
        </Button>
      </header>
      {loading ? (
        <p className="py-4 text-sm text-slate-500">Đang tải yêu cầu…</p>
      ) : requests.length === 0 ? (
        <p className="py-4 text-sm text-slate-500">
          Không có yêu cầu đang chờ.
        </p>
      ) : (
        requests.map((request) => (
          <article
            key={request.id}
            className="grid gap-3 rounded-lg border border-slate-200 p-4 md:grid-cols-[1fr_10rem_1fr_auto] md:items-end"
          >
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-slate-900">
                {skuCodesById.get(request.sku_id) ?? request.sku_id}
              </p>
              <p className="mt-1 text-slate-600">
                Đề nghị {request.requested_qty} · {request.warehouse_code}
              </p>
              <p className="mt-1 text-slate-500">{request.reason}</p>
            </div>
            <label className="space-y-1 text-sm">
              Thực nhận
              <Input
                type="number"
                min={1}
                value={quantities[request.id] ?? request.requested_qty}
                onChange={(event) =>
                  setQuantities((current) => ({
                    ...current,
                    [request.id]: event.target.value,
                  }))
                }
              />
            </label>
            <label className="space-y-1 text-sm">
              <span>
                Ghi chú <span className="text-red-600">*</span>
              </span>
              <Input
                value={reasons[request.id] ?? ""}
                onChange={(event) =>
                  setReasons((current) => ({
                    ...current,
                    [request.id]: event.target.value,
                  }))
                }
                placeholder="Lý do từ chối"
              />
            </label>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busyId === request.id}
                onClick={() => receive(request)}
              >
                Xác nhận
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  busyId === request.id ||
                  (reasons[request.id]?.trim().length ?? 0) < 5
                }
                onClick={() => reject(request)}
              >
                Từ chối
              </Button>
            </div>
          </article>
        ))
      )}
    </section>
  );
}

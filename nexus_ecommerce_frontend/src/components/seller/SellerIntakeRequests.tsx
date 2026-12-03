import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { useToast } from "../ToastProvider";
import {
  createSellerIntakeRequest,
  listIntakeCatalogData,
  listSellerIntakeRequests,
} from "../../api/inventoryIntakeApi";
import type {
  ActiveWarehouse,
  InventoryIntakeRequest,
} from "../../types/inventoryIntakeType";
import type { SellerProduct } from "../../types/sellerProductType";

const statusLabel = {
  PENDING: "Đang chờ xác nhận",
  RECEIVED: "Đã nhập kho",
  REJECTED: "Đã từ chối",
};

export function SellerIntakeRequests({
  onReceived,
}: {
  onReceived: () => void;
}) {
  const { success, error: showError } = useToast();
  const [items, setItems] = useState<InventoryIntakeRequest[]>([]);
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [warehouses, setWarehouses] = useState<ActiveWarehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [skuId, setSkuId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  function refresh() {
    setLoading(true);
    Promise.all([listSellerIntakeRequests(), listIntakeCatalogData()])
      .then(([requests, [productList, warehouseList]]) => {
        setItems(requests);
        setProducts(productList.items);
        setWarehouses(warehouseList);
      })
      .catch(() => showError("Không thể tải yêu cầu nhập kho."))
      .finally(() => setLoading(false));
  }

  useEffect(() => refresh(), []);
  const skuCodesById = new Map(
    products.flatMap((product) =>
      (product.skus ?? []).map((sku) => [sku.id, sku.skuCode] as const),
    ),
  );
  const skus = products.flatMap((product) =>
    (product.skus ?? [])
      .filter((sku) => sku.isActive)
      .map((sku) => ({
        id: sku.id,
        name: `${product.name} · ${sku.skuCode}`,
      })),
  );

  function submit() {
    const amount = Number(quantity);
    if (
      !skuId ||
      !warehouseId ||
      !Number.isInteger(amount) ||
      amount < 1 ||
      reason.trim().length < 5
    )
      return;
    setBusy(true);
    const payload = {
      skuId,
      warehouseId,
      quantity: amount,
      reason: reason.trim(),
    };
    createSellerIntakeRequest(payload)
      .then(() => {
        success("Đã gửi yêu cầu nhập kho.");
        setOpen(false);
        setReason("");
        refresh();
        onReceived();
      })
      .catch(() => showError("Không thể gửi yêu cầu. Vui lòng thử lại."))
      .finally(() => setBusy(false));
  }

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900">Yêu cầu nhập kho</h2>
          <p className="mt-1 text-sm text-slate-500">
            Admin sẽ đối chiếu số lượng thực nhận trước khi cập nhật tồn.
          </p>
        </div>
        <Button onClick={() => setOpen(true)}>Gửi yêu cầu</Button>
      </div>
      {loading ? (
        <p className="py-5 text-sm text-slate-500">Đang tải yêu cầu…</p>
      ) : items.length === 0 ? (
        <p className="py-5 text-sm text-slate-500">Chưa có yêu cầu nhập kho.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="border-b text-xs text-slate-500">
              <tr>
                <th className="py-2">SKU</th>
                <th>Số lượng đề nghị</th>
                <th>Thực nhận</th>
                <th>Kho</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 font-mono text-xs">
                    {skuCodesById.get(item.sku_id) || item.sku_id}
                  </td>
                  <td>{item.requested_qty}</td>
                  <td>{item.received_qty ?? "—"}</td>
                  <td>{item.warehouse_code}</td>
                  <td>{statusLabel[item.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Yêu cầu nhập kho</DialogTitle>
            <DialogDescription>
              Chọn SKU, kho và số lượng dự kiến gửi.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">
              SKU
              <select
                value={skuId}
                onChange={(event) => setSkuId(event.target.value)}
                className="h-10 w-full rounded-md border px-3"
              >
                <option value="">Chọn SKU</option>
                {skus.map((sku) => (
                  <option key={sku.id} value={sku.id}>
                    {sku.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              Kho
              <select
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
                className="h-10 w-full rounded-md border px-3"
              >
                <option value="">Chọn kho</option>
                {warehouses.map((warehouse) => (
                  <option
                    key={warehouse.warehouseId}
                    value={warehouse.warehouseId}
                  >
                    {warehouse.code} · {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              Số lượng
              <Input
                type="number"
                min={1}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              Lý do
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                className="w-full rounded-md border p-3"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Hủy
            </Button>
            <Button
              onClick={submit}
              disabled={
                busy ||
                !skuId ||
                !warehouseId ||
                Number(quantity) < 1 ||
                reason.trim().length < 5
              }
            >
              {busy ? "Đang gửi…" : "Gửi yêu cầu"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

import { useMemo, useState } from "react";
import {
  Boxes,
  ClipboardList,
  Eye,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { adjustAdminInventory } from "../api/adminInventoryApi";
import { useAdminInventory } from "../hooks/useAdminInventory";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { useToast } from "../components/ToastProvider";
import type { AdminInventoryBalance } from "../types/adminInventoryType";
import { AdminIntakeRequests } from "../components/admin/AdminIntakeRequests";

type Operation = "INTAKE" | "RETURN" | "DAMAGE" | "REPAIR" | "WRITE_OFF";

const operationLabels: Record<Operation, string> = {
  INTAKE: "Nhập kho",
  RETURN: "Hàng trả lại",
  DAMAGE: "Hư hỏng",
  REPAIR: "Đã sửa chữa",
  WRITE_OFF: "Xuất hủy",
};

const movementLabels: Record<string, string> = {
  INTAKE: "Nhập kho",
  RETURN: "Hàng trả lại",
  DAMAGE: "Hư hỏng",
  REPAIR: "Đã sửa chữa",
  WRITE_OFF: "Xuất hủy",
  ADJUSTMENT: "Điều chỉnh",
  RESERVE: "Đang giữ",
  RELEASE: "Giải phóng giữ hàng",
  COMMIT: "Đã xuất kho",
  PICK: "Đã lấy hàng",
  SHIP: "Đã giao vận chuyển",
};

const date = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

export function AdminInventoryView() {
  const { success, error: showError } = useToast();
  const {
    balances,
    movements,
    filters,
    loading,
    error,
    updateFilters,
    skuOptions,
    warehouseOptions,
    refresh,
  } = useAdminInventory();
  const [selected, setSelected] = useState<AdminInventoryBalance | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [operation, setOperation] = useState<Operation>("INTAKE");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [newSkuId, setNewSkuId] = useState("");
  const [newWarehouseId, setNewWarehouseId] = useState("");

  const warehouses = useMemo(
    () => ["ALL", ...new Set(balances.map((item) => item.warehouseId))],
    [balances],
  );
  const filtered = balances;

  const loadLookupOptions = () => {
    refresh();
  };

  const totalQty = balances.reduce(
    (sum, item) => sum + Number(item.totalQty),
    0,
  );
  const availableQty = balances.reduce(
    (sum, item) => sum + Number(item.availableQty),
    0,
  );
  const reservedQty = balances.reduce(
    (sum, item) => sum + Number(item.reservedQty),
    0,
  );

  const openNewAdjustment = () => {
    setSelected(null);
    setNewSkuId("");
    setNewWarehouseId("");
    setOperation("INTAKE");
    setQuantity("1");
    setReason("");
    loadLookupOptions();
    setAdjustmentOpen(true);
  };

  const openExistingAdjustment = (item: AdminInventoryBalance) => {
    setSelected(item);
    setNewSkuId(item.skuId);
    setNewWarehouseId(item.warehouseId);
    setOperation("INTAKE");
    setQuantity("1");
    setReason("");
    setAdjustmentOpen(true);
  };

  const submitAdjustment = () => {
    const skuId = selected?.skuId ?? newSkuId.trim();
    const warehouseId = selected?.warehouseId ?? newWarehouseId.trim();
    const sku = skuOptions.find((option) => option.skuId === skuId);
    if (
      !sku ||
      !warehouseId ||
      Number(quantity) < 1 ||
      reason.trim().length < 5
    ) {
      return;
    }
    const payload = {
      skuId: sku.skuId,
      warehouseId,
      operation,
      quantity: Number(quantity),
      reason: reason.trim(),
      referenceType: "MANUAL" as const,
    };
    adjustAdminInventory(payload)
      .then(() => {
        setAdjustmentOpen(false);
        setSelected(null);
        setNewSkuId("");
        setNewWarehouseId("");
        setReason("");
        setQuantity("1");
        success("Đã điều chỉnh tồn kho.");
        refresh();
      })
      .catch(() =>
        showError("Không thể điều chỉnh tồn kho. Vui lòng thử lại."),
      );
  };

  /* Legacy mock mutation kept out of live flow.
  const amount = Number(quantity);
    const current = Number(selected.totalQty);
    const available = Number(selected.availableQty);
    let nextTotal = current;
    let nextAvailable = available;
    if (
      operation === "INTAKE" ||
      operation === "RETURN" ||
      operation === "REPAIR"
    ) {
      nextTotal += operation === "REPAIR" ? 0 : amount;
      nextAvailable += amount;
    } else if (operation === "DAMAGE") {
      nextAvailable = Math.max(0, available - amount);
    } else {
      nextTotal = Math.max(0, current - amount);
      nextAvailable = Math.max(0, available - amount);
    }
    setBalances((items) =>
      items.map((item) =>
        item.id === selected.id
          ? {
              ...item,
              totalQty: String(nextTotal),
              availableQty: String(nextAvailable),
              updatedAt: new Date().toISOString(),
            }
          : item,
      ),
    );
    setMovements((items) => [
      {
        id: `movement-${Date.now()}`,
        skuId: selected.skuId,
        warehouseId: selected.warehouseId,
        movementType: operation,
        quantity: String(amount),
        beforeQty: {
          total_qty: selected.totalQty,
          available_qty: selected.availableQty,
        },
        afterQty: {
          total_qty: String(nextTotal),
          available_qty: String(nextAvailable),
        },
        referenceType: "MANUAL",
        referenceId: null,
        reason: reason.trim(),
        createdBy: "admin@nexus.local",
        createdAt: new Date().toISOString(),
      },
      ...items,
    ]);
    setAdjustmentOpen(false);
    setReason("");
    setQuantity("1");
    success("Đã cập nhật tồn kho minh họa.");
  };
  */

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600">
            <Boxes className="h-4 w-4" /> Fulfillment operations
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Quản lý tồn kho
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi số lượng theo SKU và kho trên toàn sàn.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={openNewAdjustment}>
            Nhập tồn kho
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} /> Làm mới
          </Button>
        </div>
      </header>

      <AdminIntakeRequests onReviewed={refresh} />

      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Tổng tồn kho</p>
          <p className="mt-2 text-3xl font-bold text-slate-950">{totalQty}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Có thể bán</p>
          <p className="mt-2 text-3xl font-bold text-emerald-600">
            {availableQty}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500">Đang giữ</p>
          <p className="mt-2 text-3xl font-bold text-amber-600">
            {reservedQty}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs lg:flex-row">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <Input
            value={filters.search}
            onChange={(event) => updateFilters({ search: event.target.value })}
            placeholder="Tìm theo SKU"
            className="pl-9"
          />
        </label>
        <select
          value={filters.warehouseId}
          onChange={(event) =>
            updateFilters({ warehouseId: event.target.value })
          }
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
        >
          <option value="ALL">Tất cả kho</option>
          {warehouses
            .filter((item) => item !== "ALL")
            .map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
        </select>
        <label className="flex h-10 items-center gap-2 rounded-md border border-slate-200 px-3 text-sm">
          <input
            type="checkbox"
            checked={filters.hasReserved}
            onChange={(event) =>
              updateFilters({ hasReserved: event.target.checked })
            }
          />{" "}
          Chỉ SKU đang giữ hàng
        </label>
      </section>

      {Boolean(error) && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          Không tải được tồn kho. Kiểm tra quyền SHIPPING.MANUAL_OVERRIDE hoặc
          Fulfillment Service.
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Số dư tồn kho</caption>
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">SKU</th>
                <th className="px-5 py-3 font-semibold">Kho</th>
                <th className="px-5 py-3 text-right font-semibold">Tổng</th>
                <th className="px-5 py-3 text-right font-semibold">
                  Có thể bán
                </th>
                <th className="px-5 py-3 text-right font-semibold">Đang giữ</th>
                <th className="px-5 py-3 text-right font-semibold">
                  Không khả dụng
                </th>
                <th className="px-5 py-3 text-right font-semibold">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((item) => (
                <tr
                  key={item.id}
                  className="text-slate-700 hover:bg-slate-50/70"
                >
                  <td className="px-5 py-4 font-mono text-xs font-semibold text-slate-900">
                    <span className="block font-semibold">
                      {item.skuCode ?? item.skuId}
                    </span>
                    {item.productName && (
                      <span className="mt-1 block text-[11px] font-normal text-slate-500">
                        {item.productName}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4 text-xs">
                    <span className="block font-medium">
                      {item.warehouseCode ?? item.warehouseId}
                    </span>
                    {item.warehouseName && (
                      <span className="mt-1 block text-[11px] text-slate-500">
                        {item.warehouseName}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4 text-right font-medium">
                    {item.totalQty}
                  </td>
                  <td className="px-5 py-4 text-right font-medium text-emerald-700">
                    {item.availableQty}
                  </td>
                  <td className="px-5 py-4 text-right font-medium text-amber-700">
                    {item.reservedQty}
                  </td>
                  <td className="px-5 py-4 text-right font-medium text-rose-700">
                    {item.unavailableQty}
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelected(item);
                          setDetailOpen(true);
                        }}
                      >
                        <Eye /> Chi tiết
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => openExistingAdjustment(item)}
                      >
                        <SlidersHorizontal /> Điều chỉnh
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && (
          <p className="px-5 py-12 text-center text-sm text-slate-500">
            Không có SKU phù hợp.
          </p>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 p-5">
          <h2 className="font-bold text-slate-900">Lịch sử biến động</h2>
          <p className="mt-1 text-xs text-slate-500">
            Ledger minh họa các thay đổi tồn kho gần đây.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">Thời gian</th>
                <th className="px-5 py-3 font-semibold">SKU</th>
                <th className="px-5 py-3 font-semibold">Loại biến động</th>
                <th className="px-5 py-3 font-semibold">Số lượng</th>
                <th className="px-5 py-3 font-semibold">Lý do</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movements.slice(0, 8).map((movement) => (
                <tr key={movement.id}>
                  <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                    {date(movement.createdAt)}
                  </td>
                  <td className="px-5 py-4 text-xs">
                    <span className="block font-medium">
                      {movement.skuCode ?? movement.skuId}
                    </span>
                    {movement.productName && (
                      <span className="mt-1 block text-[11px] text-slate-500">
                        {movement.productName}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-4">
                    {movementLabels[movement.movementType] ||
                      movement.movementType}
                  </td>
                  <td className="px-5 py-4 font-medium">{movement.quantity}</td>
                  <td className="px-5 py-4 text-xs text-slate-500">
                    {movement.reason || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="bg-white text-slate-900">
          <DialogHeader>
            <DialogTitle>Chi tiết tồn kho</DialogTitle>
            <DialogDescription>
              Thông tin số lượng của SKU tại kho đã chọn.
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <p className="text-slate-500">Sản phẩm</p>
              <p className="text-right font-medium text-slate-900">
                {selected.productName ?? "Chưa cập nhật"}
              </p>
              <p className="text-slate-500">SKU</p>
              <p className="text-right font-medium text-slate-900">
                {selected.skuCode ?? selected.skuId}
              </p>
              <p className="text-slate-500">Kho</p>
              <p className="text-right font-medium text-slate-900">
                {selected.warehouseCode ?? selected.warehouseId}
              </p>
              <p className="text-slate-500">Tổng tồn</p>
              <p className="text-right font-semibold">{selected.totalQty}</p>
              <p className="text-slate-500">Có thể bán</p>
              <p className="text-right font-semibold text-emerald-700">
                {selected.availableQty}
              </p>
              <p className="text-slate-500">Đang giữ</p>
              <p className="text-right font-semibold text-amber-700">
                {selected.reservedQty}
              </p>
              <p className="text-slate-500">Không khả dụng</p>
              <p className="text-right font-semibold text-rose-700">
                {selected.unavailableQty}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={adjustmentOpen} onOpenChange={setAdjustmentOpen}>
        <DialogContent className="bg-white text-slate-900">
          <DialogHeader>
            <DialogTitle>Điều chỉnh tồn kho</DialogTitle>
            <DialogDescription>
              {selected
                ? `${selected.skuCode ?? selected.skuId} · ${selected.warehouseCode ?? selected.warehouseId}`
                : "Chọn sản phẩm và kho để tạo bản ghi tồn kho đầu tiên."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!selected && (
              <>
                <label className="block space-y-1.5 text-sm font-medium">
                  Sản phẩm / SKU
                  <select
                    value={newSkuId}
                    onChange={(event) => setNewSkuId(event.target.value)}
                    disabled={loading}
                    className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="">
                      {loading ? "Đang tải..." : "Chọn sản phẩm / SKU"}
                    </option>
                    {skuOptions
                      .filter((sku) => sku.active)
                      .map((sku) => (
                        <option key={sku.skuId} value={sku.skuId}>
                          {sku.productName} — {sku.skuCode}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block space-y-1.5 text-sm font-medium">
                  Kho
                  <select
                    value={newWarehouseId}
                    onChange={(event) => setNewWarehouseId(event.target.value)}
                    disabled={loading}
                    className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="">
                      {loading ? "Đang tải..." : "Chọn kho"}
                    </option>
                    {warehouseOptions.map((warehouse) => (
                      <option
                        key={warehouse.warehouseId}
                        value={warehouse.warehouseId}
                      >
                        {warehouse.code} — {warehouse.name || "Kho hoạt động"}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label className="block space-y-1.5 text-sm font-medium">
              Loại điều chỉnh
              <select
                value={operation}
                onChange={(event) =>
                  setOperation(event.target.value as Operation)
                }
                className="mt-1 h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                {Object.entries(operationLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Số lượng
              <Input
                type="number"
                min={1}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              Lý do <span className="text-rose-600">*</span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={4}
                placeholder="Nhập lý do điều chỉnh..."
                className="mt-1 w-full rounded-md border border-slate-200 p-3 text-sm outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustmentOpen(false)}>
              Hủy
            </Button>
            <Button
              onClick={submitAdjustment}
              disabled={
                (!selected && (!newSkuId.trim() || !newWarehouseId.trim())) ||
                reason.trim().length < 5 ||
                Number(quantity) < 1
              }
            >
              Xác nhận
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

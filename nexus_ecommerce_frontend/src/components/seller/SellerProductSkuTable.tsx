import { CheckCircle2, Layers, XCircle } from "lucide-react";
import { formatNumber } from "../../lib/format";
import type { SellerProductSku } from "../../types/sellerProductType";

type SellerProductSkuTableProps = {
  skus: SellerProductSku[];
};

function formatMoney(value: number, currency: string) {
  return `${formatNumber(value)} ${currency}`;
}

export function SellerProductSkuTable({ skus }: SellerProductSkuTableProps) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        <Layers className="h-4 w-4 text-emerald-600" />
        <h3 className="text-xs font-semibold text-slate-900">
          Danh sách biến thể SKU bán thực tế ({skus.length})
        </h3>
      </div>
      {skus.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500">
          Chưa có SKU hoặc biến thể.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-sm">
          <table className="w-full min-w-[760px] border-collapse text-left text-[11px]">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="border-b border-slate-200 px-3 py-3">
                  Tên biến thể
                </th>
                <th className="border-b border-slate-200 px-3 py-3">Mã SKU</th>
                <th className="border-b border-slate-200 px-3 py-3 text-right">
                  Giá bán
                </th>
                <th className="border-b border-slate-200 px-3 py-3 text-right">
                  Giá niêm yết
                </th>
                <th className="border-b border-slate-200 px-3 py-3">Mã vạch</th>
                <th className="border-b border-slate-200 px-3 py-3 text-right">
                  Tồn khả dụng
                </th>
                <th className="border-b border-slate-200 px-3 py-3 text-center">
                  Trạng thái kho
                </th>
                <th className="border-b border-slate-200 px-3 py-3 text-center">
                  Trạng thái SKU
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {skus.map((sku) => (
                <tr key={sku.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-3 font-semibold text-slate-800">
                    {sku.attributes?.variant || "Mặc định"}
                  </td>
                  <td className="px-3 py-3 text-slate-600">{sku.skuCode}</td>
                  <td className="px-3 py-3 text-right font-bold text-slate-800">
                    {formatMoney(sku.price, sku.currency)}
                  </td>
                  <td className="px-3 py-3 text-right text-slate-400 line-through">
                    {sku.compareAtPrice == null
                      ? "—"
                      : formatMoney(sku.compareAtPrice, sku.currency)}
                  </td>
                  <td className="px-3 py-3 text-slate-500">
                    {sku.barcode || "—"}
                  </td>
                  <td className="px-3 py-3 text-right font-semibold text-slate-700">
                    {sku.availableQty == null
                      ? "—"
                      : formatNumber(sku.availableQty)}
                  </td>
                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-flex rounded-md px-2 py-1 text-[10px] font-medium ${
                        sku.inventoryState === "DANG_CON_HANG"
                          ? "bg-emerald-50 text-emerald-700"
                          : sku.inventoryState === "HET_HANG"
                            ? "bg-rose-50 text-rose-700"
                            : sku.inventoryState === "CHUA_NHAP_KHO"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {sku.inventoryState === "DANG_CON_HANG"
                        ? "Còn hàng"
                        : sku.inventoryState === "HET_HANG"
                          ? "Hết hàng"
                          : sku.inventoryState === "CHUA_NHAP_KHO"
                            ? "Chưa nhập kho"
                            : "Chưa xác định"}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-center">
                    {sku.isActive ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-700">
                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                        Hoạt động
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-500">
                        <XCircle className="h-3 w-3 text-slate-400" />
                        Tắt
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

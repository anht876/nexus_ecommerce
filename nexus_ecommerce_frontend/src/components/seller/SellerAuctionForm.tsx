import { useEffect, useMemo, useState } from "react";
import { Button } from "../ui/button";
import {
  formatNumber,
  formatNumericInput,
  normalizeNumericInput,
} from "../../lib/format";
import type { Auction, CreateAuctionRequest } from "../../types/auctionType";
import type { SellerProduct } from "../../types/sellerProductType";

type Props = {
  products: SellerProduct[];
  auction?: Auction | null;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (payload: CreateAuctionRequest) => void;
};

type FormState = Omit<CreateAuctionRequest, "startAt" | "endAt"> & {
  startAt: string;
  endAt: string;
};

const initialState: FormState = {
  productId: "",
  skuId: "",
  startingPrice: "",
  bidIncrement: "",
  startAt: "",
  endAt: "",
  visibility: "PUBLIC",
  invitedUserIds: [],
};

const toInputDate = (value: string) => {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
};

const toIso = (value: string) => new Date(value).toISOString();
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function SellerAuctionForm({
  products,
  auction,
  busy,
  onCancel,
  onSubmit,
}: Props) {
  const [form, setForm] = useState<FormState>(initialState);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!auction) {
      setForm(initialState);
      return;
    }
    setForm({
      productId: auction.productId,
      skuId: auction.skuId ?? "",
      startingPrice: String(auction.startingPrice),
      bidIncrement: String(auction.bidIncrement),
      startAt: toInputDate(auction.startAt),
      endAt: toInputDate(auction.endAt),
      visibility: auction.visibility,
      invitedUserIds: [],
    });
  }, [auction]);

  const selectedProduct = products.find((item) => item.id === form.productId);
  const skus = useMemo(
    () => selectedProduct?.skus?.filter((sku) => sku.isActive) ?? [],
    [selectedProduct],
  );
  const selectedSku = skus.find((sku) => sku.id === form.skuId);
  const priceDifference =
    selectedSku && form.startingPrice
      ? Number(form.startingPrice) - selectedSku.price
      : 0;

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = () => {
    const start = new Date(form.startAt);
    const end = new Date(form.endAt);
    const duration = (end.getTime() - start.getTime()) / 60000;
    const pricePattern = /^\d+(\.\d{1,2})?$/;

    if (!form.productId || !form.skuId) {
      setError("Chọn sản phẩm và SKU trước khi tiếp tục.");
      return;
    }
    if (
      !pricePattern.test(form.startingPrice) ||
      Number(form.startingPrice) < 0
    ) {
      setError("Giá khởi điểm không hợp lệ.");
      return;
    }
    if (
      !pricePattern.test(form.bidIncrement) ||
      Number(form.bidIncrement) <= 0
    ) {
      setError("Bước giá phải lớn hơn 0.");
      return;
    }
    if (!Number.isFinite(start.getTime()) || start <= new Date()) {
      setError("Thời gian bắt đầu phải ở tương lai.");
      return;
    }
    if (!Number.isFinite(end.getTime()) || duration < 60 || duration > 10080) {
      setError("Thời lượng phiên phải từ 60 phút đến 168 giờ.");
      return;
    }
    if (
      form.visibility === "RESTRICTED" &&
      (form.invitedUserIds ?? []).some((id) => !UUID_PATTERN.test(id))
    ) {
      setError(
        "Mã tài khoản người được mời không hợp lệ. Vui lòng kiểm tra lại.",
      );
      return;
    }
    setError("");
    onSubmit({
      productId: form.productId,
      skuId: form.skuId,
      startingPrice: form.startingPrice,
      bidIncrement: form.bidIncrement,
      startAt: toIso(form.startAt),
      endAt: toIso(form.endAt),
      visibility: form.visibility,
      ...(form.visibility === "RESTRICTED" && form.invitedUserIds?.length
        ? { invitedUserIds: form.invitedUserIds }
        : {}),
    });
  };

  return (
    <section className="bg-white text-slate-900">
      <p className="mb-5 text-sm text-slate-500">
        Chọn sản phẩm, SKU và thiết lập thời gian nhận trả giá.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-bold text-slate-700">
          Sản phẩm <span className="text-rose-600">*</span>
          <select
            value={form.productId}
            onChange={(event) => {
              setField("productId", event.target.value);
              setField("skuId", "");
            }}
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          >
            <option value="">Chọn sản phẩm</option>
            {products
              .filter((product) => product.status === "ACTIVE")
              .map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-700">
          SKU <span className="text-rose-600">*</span>
          <select
            value={form.skuId}
            onChange={(event) => setField("skuId", event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          >
            <option value="">Chọn SKU</option>
            {skus.map((sku) => (
              <option key={sku.id} value={sku.id}>
                {sku.skuCode} · {formatNumber(sku.price)} đ
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold text-slate-700">
          Giá khởi điểm <span className="text-rose-600">*</span>
          <input
            value={formatNumericInput(form.startingPrice)}
            onChange={(event) =>
              setField(
                "startingPrice",
                normalizeNumericInput(event.target.value),
              )
            }
            inputMode="decimal"
            placeholder="100.000"
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          />
          {selectedSku && form.startingPrice && priceDifference !== 0 ? (
            <p className="mt-1.5 rounded-md bg-amber-50 px-2.5 py-2 text-xs font-medium text-amber-800">
              Giá khởi điểm đang {priceDifference < 0 ? "thấp hơn" : "cao hơn"}{" "}
              giá SKU ({formatNumber(selectedSku.price)} đ).
            </p>
          ) : null}
        </label>
        <label className="text-xs font-bold text-slate-700">
          Bước giá <span className="text-rose-600">*</span>
          <input
            value={formatNumericInput(form.bidIncrement)}
            onChange={(event) =>
              setField(
                "bidIncrement",
                normalizeNumericInput(event.target.value),
              )
            }
            inputMode="decimal"
            placeholder="1.000"
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          />
        </label>
        <label className="text-xs font-bold text-slate-700">
          Hình thức đấu giá <span className="text-rose-600">*</span>
          <select
            value={form.visibility}
            onChange={(event) =>
              setField(
                "visibility",
                event.target.value as FormState["visibility"],
              )
            }
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          >
            <option value="PUBLIC">Công khai</option>
            <option value="RESTRICTED">Riêng tư, chỉ người được mời</option>
          </select>
        </label>
        {form.visibility === "RESTRICTED" && (
          <label className="text-xs font-bold text-slate-700 sm:col-span-2">
            Mã tài khoản người được mời (mỗi dòng một mã)
            <textarea
              value={(form.invitedUserIds ?? []).join("\n")}
              onChange={(event) =>
                setField("invitedUserIds", [
                  ...new Set(
                    event.target.value
                      .split(/[\n,;]+/)
                      .map((id) => id.trim())
                      .filter(Boolean),
                  ),
                ])
              }
              placeholder="Nhập mã tài khoản, mỗi dòng một mã"
              className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
            />
            <span className="mt-1 block font-normal text-slate-500">
              Tạo phiên sẽ gửi lời mời cho những ID đã nhập.
            </span>
          </label>
        )}
        <label className="text-xs font-bold text-slate-700">
          Bắt đầu <span className="text-rose-600">*</span>
          <input
            type="datetime-local"
            value={form.startAt}
            onChange={(event) => setField("startAt", event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          />
        </label>
        <label className="text-xs font-bold text-slate-700">
          Kết thúc <span className="text-rose-600">*</span>
          <input
            type="datetime-local"
            value={form.endAt}
            onChange={(event) => setField("endAt", event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-normal"
          />
        </label>
      </div>
      {error && <p className="mt-4 text-sm text-rose-600">{error}</p>}
      <div className="mt-6 flex justify-end gap-2 border-t border-slate-200 pt-5">
        <Button variant="outline" onClick={onCancel} disabled={busy}>
          Hủy
        </Button>
        <Button
          className="bg-emerald-600 hover:bg-emerald-700"
          onClick={submit}
          disabled={busy}
        >
          {busy ? "Đang lưu..." : auction ? "Lưu thay đổi" : "Tạo phiên"}
        </Button>
      </div>
    </section>
  );
}

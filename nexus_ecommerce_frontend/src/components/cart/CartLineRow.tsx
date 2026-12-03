import React, { useState } from "react";
import { Info, Package, TrendingDown, TrendingUp, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { CartCheckbox } from "./CartCheckbox";
import { QuantityStepper } from "./QuantityStepper";
import { formatNumber, formatVnd } from "../../lib/format";
import {
  getLineIssue,
  getPriceChange,
  isStockUnknown,
  maxQuantityFor,
} from "../../commerce/cartMath";
import {
  unavailableHint,
  unavailableLabel,
} from "../../commerce/cartLineMessages";
import type { CartLine } from "../../types/commerceType";

interface CartLineRowProps {
  line: CartLine;
  selected: boolean;
  /** Đang chờ máy chủ xử lý: khóa mọi thao tác trên dòng này. */
  pending: boolean;
  notice?: string;
  onToggle: (on: boolean) => void;
  onQuantityChange: (quantity: number) => void;
  onClamped: (max: number) => void;
  onRemove: () => void;
  onShowDetail: () => void;
}

const LOW_STOCK_THRESHOLD = 5;

const ProductImage: React.FC<{ src?: string; alt: string }> = ({
  src,
  alt,
}) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className="flex size-20 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-subtle"
        aria-hidden="true"
      >
        <Package className="size-6" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className="size-20 shrink-0 rounded-lg border border-border object-cover"
    />
  );
};

export const CartLineRow: React.FC<CartLineRowProps> = ({
  line,
  selected,
  pending,
  notice,
  onToggle,
  onQuantityChange,
  onClamped,
  onRemove,
  onShowDetail,
}) => {
  const issue = getLineIssue(line);
  const purchasable = issue === null;
  const unavailable = issue === "UNAVAILABLE";
  const hasDiscount = line.originalPrice > line.unitPrice;
  const stockUnknown = isStockUnknown(line);
  const stock = line.availableStock ?? 0;
  const maxQuantity = maxQuantityFor(line);
  const atMax = purchasable && !stockUnknown && line.quantity >= stock;
  const lowStock =
    purchasable && !stockUnknown && !atMax && stock <= LOW_STOCK_THRESHOLD;
  const priceChange = unavailable ? null : getPriceChange(line);

  return (
    <li
      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:gap-4"
      data-testid="cart-line"
      data-sku-id={line.skuId}
      aria-busy={pending}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div className="pt-1">
          <CartCheckbox
            checked={selected}
            disabled={!purchasable || pending}
            label={`Chọn ${line.productName}`}
            onChange={onToggle}
          />
        </div>
        <ProductImage src={line.imageUrl} alt={line.productName} />
        <div className="min-w-0 space-y-1">
          <div className="flex items-start gap-1.5">
            <h3
              className={`text-sm font-bold ${purchasable ? "text-heading" : "text-muted"}`}
            >
              {line.productName}
            </h3>
            {line.productId && (
              <button
                type="button"
                onClick={onShowDetail}
                title="Xem thông tin sản phẩm"
                aria-label={`Xem thông tin ${line.productName}`}
                className="mt-0.5 shrink-0 rounded text-subtle transition-colors hover:text-primary"
              >
                <Info className="size-4" />
              </button>
            )}
          </div>
          {line.variantLabel && (
            <p className="text-xs text-muted">{line.variantLabel}</p>
          )}

          {unavailable && (
            <div className="space-y-0.5">
              <p className="inline-block rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-bold text-danger">
                {unavailableLabel(line.unavailableReason)}
              </p>
              <p className="text-[11px] text-muted">
                {unavailableHint(line.unavailableReason)}
              </p>
            </div>
          )}
          {issue === "OUT_OF_STOCK" && (
            <p className="inline-block rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] font-bold text-muted">
              Hết hàng
            </p>
          )}
          {priceChange && (
            <p
              className={`flex items-center gap-1 text-[11px] font-semibold ${
                priceChange.direction === "DOWN"
                  ? "text-success"
                  : "text-warning-text"
              }`}
            >
              {priceChange.direction === "DOWN" ? (
                <TrendingDown className="size-3.5 shrink-0" />
              ) : (
                <TrendingUp className="size-3.5 shrink-0" />
              )}
              {priceChange.direction === "DOWN"
                ? `Giá đã giảm ${formatVnd(priceChange.delta)}, còn ${formatVnd(line.livePrice ?? 0)} khi thanh toán`
                : `Giá đã tăng ${formatVnd(priceChange.delta)}, thành ${formatVnd(line.livePrice ?? 0)} khi thanh toán`}
            </p>
          )}
          {issue === "OVER_STOCK" && (
            <p className="text-[11px] font-semibold text-warning-text">
              Chỉ còn {formatNumber(stock)} sản phẩm, ít hơn số lượng bạn đã
              chọn.{" "}
              <button
                type="button"
                className="font-bold text-primary underline cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                disabled={pending}
                onClick={() => onQuantityChange(stock)}
              >
                Điều chỉnh về {stock}
              </button>
            </p>
          )}
          {lowStock && (
            <p className="text-[11px] font-semibold text-warning-text">
              Chỉ còn {formatNumber(stock)} sản phẩm
            </p>
          )}
          {stockUnknown && (
            <p className="text-[11px] text-muted">
              Số lượng còn lại sẽ được xác nhận khi đặt hàng
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pl-7 sm:pl-0">
        <div className="w-28 text-sm">
          <p
            className={`font-bold ${purchasable ? "text-heading" : "text-muted"}`}
          >
            {formatVnd(line.unitPrice)}
          </p>
          {hasDiscount && (
            <p className="text-xs text-subtle line-through">
              {formatVnd(line.originalPrice)}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <QuantityStepper
            value={line.quantity}
            max={maxQuantity}
            disabled={pending || issue === "OUT_OF_STOCK"}
            productName={line.productName}
            onChange={onQuantityChange}
            onClamped={onClamped}
          />
          {atMax && (
            <p className="text-[11px] text-muted">Đã đạt tối đa trong kho</p>
          )}
        </div>

        <p
          className={`w-28 text-right text-sm font-extrabold ${purchasable ? "text-primary" : "text-subtle"}`}
          aria-label={`Thành tiền ${purchasable ? formatVnd(line.unitPrice * line.quantity) : "không khả dụng"}`}
        >
          {purchasable ? formatVnd(line.unitPrice * line.quantity) : "—"}
        </p>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 text-muted hover:text-danger"
          disabled={pending}
          aria-label={`Xóa ${line.productName} khỏi giỏ hàng`}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>

      {notice && (
        <p
          role="alert"
          className="pl-7 text-xs font-semibold text-danger sm:basis-full sm:pl-0 sm:order-last"
        >
          {notice}
        </p>
      )}
    </li>
  );
};

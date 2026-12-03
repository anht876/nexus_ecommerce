import React, { useEffect, useRef } from "react";
import { AlertTriangle, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "../ui/button";
import { ProductDetailBody } from "./ProductDetailBody";
import { useProductDetail } from "../../hooks/useProductDetail";
import type { CartLine } from "../../types/commerceType";

type CartItemDetailModalProps = {
  line: CartLine;
  onClose: () => void;
};

export const CartItemDetailModal: React.FC<CartItemDetailModalProps> = ({
  line,
  onClose,
}) => {
  const { product, loading, error, reload } = useProductDetail(
    line.productId ?? null,
  );
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-heading/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Thông tin ${line.productName}`}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-base font-extrabold text-heading">
              {line.productName}
            </h3>
            <p className="text-xs text-muted">{line.seller.name}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface hover:text-heading"
          >
            <X className="size-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {loading && (
            <div
              className="flex flex-col items-center justify-center gap-2 py-12 text-muted"
              role="status"
            >
              <Loader2 className="size-6 animate-spin text-primary" />
              <p className="text-xs">Đang tải thông tin sản phẩm…</p>
            </div>
          )}

          {!loading && error && (
            <div
              className="flex flex-col items-center justify-center gap-2 py-12 text-center"
              role="alert"
            >
              <AlertTriangle className="size-6 text-warning" />
              <p className="text-xs text-text">{error}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={reload}
                className="mt-2 text-xs"
              >
                <RefreshCw className="size-3.5" />
                Thử lại
              </Button>
            </div>
          )}

          {!loading && !error && !line.productId && (
            <p className="py-12 text-center text-xs text-muted">
              Sản phẩm này không còn liên kết tới gian hàng nên không xem được
              thông tin chi tiết.
            </p>
          )}

          {!loading && !error && product && (
            <ProductDetailBody product={product} currentSkuId={line.skuId} />
          )}
        </div>

        <footer className="flex justify-end border-t border-border bg-surface px-5 py-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="text-xs"
          >
            Đóng
          </Button>
        </footer>
      </div>
    </div>
  );
};

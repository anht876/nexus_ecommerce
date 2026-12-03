import React from "react";
import { formatVnd } from "../../lib/format";
import { ProductDetailGallery } from "./ProductDetailGallery";
import { ProductSpecList } from "./ProductSpecList";
import {
  skuComparePrice,
  skuPrice,
  variantSummary,
} from "../../commerce/productDetailFormat";
import type {
  CatalogDetailSku,
  CatalogProductDetail,
} from "../../types/catalogType";

type ProductDetailBodyProps = {
  product: CatalogProductDetail;
  /** Mã hàng đang có trong giỏ, để làm nổi bật phiên bản tương ứng. */
  currentSkuId: string;
};

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted">
    {children}
  </h4>
);

const OtherVariant: React.FC<{ sku: CatalogDetailSku }> = ({ sku }) => {
  const price = skuPrice(sku);
  return (
    <li className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="min-w-0">
        <span className="block truncate text-xs font-semibold text-heading">
          {variantSummary(sku)}
        </span>
        {sku.is_active === false && (
          <span className="text-[11px] text-muted">Ngừng bán</span>
        )}
      </span>
      {price !== null && (
        <span className="shrink-0 text-xs font-bold text-text">
          {formatVnd(price)}
        </span>
      )}
    </li>
  );
};

export function ProductDetailBody({
  product,
  currentSkuId,
}: ProductDetailBodyProps) {
  const skus = product.skus ?? [];
  const current = skus.find((sku) => sku.id === currentSkuId);
  const others = skus.filter((sku) => sku.id !== currentSkuId);
  const price = current ? skuPrice(current) : null;
  const compareAt = current ? skuComparePrice(current) : null;

  return (
    <div className="space-y-5">
      <ProductDetailGallery product={product} />

      {product.brand && (
        <p className="text-xs text-muted">
          Thương hiệu <span className="font-semibold">{product.brand}</span>
        </p>
      )}

      {current && (
        <section className="rounded-xl border border-border bg-surface p-3">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted">
            Phiên bản trong giỏ
          </p>
          <p className="mt-0.5 text-sm font-bold text-heading">
            {variantSummary(current)}
          </p>
          {price !== null && (
            <p className="mt-1 flex items-baseline gap-2">
              <span className="text-base font-extrabold text-primary">
                {formatVnd(price)}
              </span>
              {compareAt !== null && compareAt > price && (
                <span className="text-xs text-subtle line-through">
                  {formatVnd(compareAt)}
                </span>
              )}
            </p>
          )}
        </section>
      )}

      {product.description && (
        <section>
          <SectionTitle>Mô tả</SectionTitle>
          <p className="whitespace-pre-line text-xs leading-relaxed text-text">
            {product.description}
          </p>
        </section>
      )}

      {current && (
        <section>
          <SectionTitle>Thông số</SectionTitle>
          <ProductSpecList sku={current} />
        </section>
      )}

      {others.length > 0 && (
        <section>
          <SectionTitle>Phiên bản khác ({others.length})</SectionTitle>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {others.map((sku, index) => (
              <OtherVariant key={sku.id || index} sku={sku} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

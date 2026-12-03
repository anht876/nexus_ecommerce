import React from "react";
import {
  attributeRows,
  formatDimensions,
  formatWeight,
} from "../../commerce/productDetailFormat";
import type { CatalogDetailSku } from "../../types/catalogType";

const Row: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div>
    <dt className="text-[11px] text-muted">{label}</dt>
    <dd
      className={`text-xs font-semibold text-heading ${mono ? "font-mono" : ""}`}
    >
      {value}
    </dd>
  </div>
);

/** Thông số của phiên bản đang xem: thuộc tính, khối lượng, kích thước, mã hàng. */
export const ProductSpecList: React.FC<{ sku: CatalogDetailSku }> = ({
  sku,
}) => {
  const rows = attributeRows(sku.attributes);
  const weight = formatWeight(sku.weight_grams);
  const dimensions = formatDimensions(sku);

  if (rows.length === 0 && !weight && !dimensions && !sku.sku_code) {
    return (
      <p className="text-xs text-muted">
        Người bán chưa cung cấp thông số cho phiên bản này.
      </p>
    );
  }

  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
      {rows.map((row) => (
        <Row key={row.label} label={row.label} value={row.value} />
      ))}
      {weight && <Row label="Khối lượng" value={weight} />}
      {dimensions && <Row label="Kích thước" value={dimensions} />}
      {sku.sku_code && <Row label="Mã hàng" value={sku.sku_code} mono />}
    </dl>
  );
};

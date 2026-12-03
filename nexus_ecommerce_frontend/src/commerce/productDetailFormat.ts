import type { CatalogDetailSku } from "../types/catalogType";

const attributeLabels: Record<string, string> = {
  color: "Màu sắc",
  colour: "Màu sắc",
  size: "Kích cỡ",
  storage: "Bộ nhớ",
  ram: "RAM",
  ssd: "Ổ cứng",
  cpu: "Vi xử lý",
  gpu: "Card đồ họa",
  material: "Chất liệu",
  weight: "Trọng lượng",
  capacity: "Dung tích",
  length: "Chiều dài",
  style: "Kiểu dáng",
  layout: "Bố cục phím",
  pattern: "Họa tiết",
};

/** Đổi khóa thuộc tính của máy chủ thành nhãn tiếng Việt dễ đọc. */
export function attributeLabel(key: string): string {
  const normalized = key.trim().toLowerCase();
  if (attributeLabels[normalized]) return attributeLabels[normalized];
  const spaced = key.replace(/[_-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export type AttributeRow = { label: string; value: string };

export function attributeRows(
  attributes: Record<string, unknown> | null | undefined,
): AttributeRow[] {
  if (!attributes || typeof attributes !== "object") return [];
  const rows: AttributeRow[] = [];
  for (const [key, value] of Object.entries(attributes)) {
    if (typeof value === "string" && value.trim()) {
      rows.push({ label: attributeLabel(key), value: value.trim() });
    } else if (typeof value === "number") {
      rows.push({ label: attributeLabel(key), value: String(value) });
    }
  }
  return rows;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Gam dưới 1kg giữ nguyên, từ 1kg trở lên đổi sang kilôgam. */
export function formatWeight(grams: unknown): string | null {
  const value = toNumber(grams);
  if (value === null || value <= 0) return null;
  if (value < 1000) return `${value} g`;
  const kilos = value / 1000;
  return `${kilos.toFixed(kilos % 1 === 0 ? 0 : 1).replace(".", ",")} kg`;
}

/** Ghép ba chiều thành một chuỗi, chỉ khi có đủ cả ba. */
export function formatDimensions(sku: CatalogDetailSku): string | null {
  const length = toNumber(sku.length_mm);
  const width = toNumber(sku.width_mm);
  const height = toNumber(sku.height_mm);
  if (!length || !width || !height) return null;
  const toCm = (mm: number) =>
    (mm / 10).toFixed(mm % 10 === 0 ? 0 : 1).replace(".", ",");
  return `${toCm(length)} × ${toCm(width)} × ${toCm(height)} cm`;
}

export function skuPrice(sku: CatalogDetailSku): number | null {
  return toNumber(sku.price);
}

export function skuComparePrice(sku: CatalogDetailSku): number | null {
  return toNumber(sku.compare_at_price);
}

/** Nhãn ngắn cho một phiên bản, ví dụ "Đen · 256GB". */
export function variantSummary(sku: CatalogDetailSku): string {
  const rows = attributeRows(sku.attributes);
  if (rows.length === 0) return sku.sku_code || "Phiên bản tiêu chuẩn";
  return rows.map((row) => row.value).join(" · ");
}

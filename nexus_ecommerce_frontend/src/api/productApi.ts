import { commerceClient } from "./axiosConfig";
import { ensureProductImages } from "../commerce/productImages";
import { demoProducts } from "../data/productFixtures";

export interface ProductQueryParams {
  search?: string;
  category?: string;
  brand?: string;
  minPrice?: number;
  maxPrice?: number;
  sellerId?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

export type InventoryState =
  "CHUA_NHAP_KHO" | "HET_HANG" | "DANG_CON_HANG" | "KHONG_XAC_DINH";

export interface ProductVariant {
  id: string;
  label: string;
  stock: number | null;
  inventoryState?: InventoryState;
  price: number;
  compareAtPrice?: number;
  sku?: string;
  attribute?: string;
}

/** Frontend view model normalized from the Catalog API DTO. */
export interface Product {
  id: string;
  name: string;
  slug?: string;
  category: string;
  categoryId?: string;
  brand: string;
  seller: string;
  sellerId: string;
  createdAt?: string;
  soldCount?: number;
  price: number;
  oldPrice?: number;
  rating: number;
  reviewCount: number;
  stock: number | null;
  inventoryState?: InventoryState;
  images: string[];
  description: string;
  variants: ProductVariant[];
  sku: string;
  tag: string;
}

export interface ProductList {
  items: Product[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

type AnyRecord = Record<string, any>;
const asRecord = (value: unknown): AnyRecord =>
  value && typeof value === "object" ? (value as AnyRecord) : {};
const first = (...values: unknown[]) =>
  values.find((value) => value !== undefined && value !== null);
const asText = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : value == null ? fallback : String(value);
const asNumber = (value: unknown, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
const unwrap = (body: unknown): AnyRecord => {
  const root = asRecord(body);
  return asRecord(root.data ?? root);
};

function imageUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry, index) => ({
      index,
      sortOrder: asNumber(asRecord(entry).sort_order, index),
      isPrimary: asRecord(entry).is_primary === true,
      url:
        typeof entry === "string"
          ? entry
          : asText(first(asRecord(entry).url, asRecord(entry).image_url)),
    }))
    .filter((image) => image.url)
    .sort(
      (left, right) =>
        Number(right.isPrimary) - Number(left.isPrimary) ||
        left.sortOrder - right.sortOrder ||
        left.index - right.index,
    )
    .map((image) => image.url);
}

function normalizeVariant(value: unknown): ProductVariant {
  const item = asRecord(value);
  const attributes = asRecord(item.attributes ?? item.sku_attributes);
  const attributeEntries = Object.entries(attributes).filter(
    ([, val]) => val != null && val !== "",
  );
  const label =
    attributeEntries.map(([, val]) => String(val)).join(" · ") ||
    asText(first(item.label, item.name, item.sku_code), "Phiên bản mặc định");
  return {
    id: asText(first(item.id, item.sku_id, item.sku_code)),
    label,
    stock:
      item.available_qty == null &&
      item.available_stock == null &&
      item.stock == null
        ? null
        : asNumber(first(item.available_qty, item.available_stock, item.stock)),
    inventoryState: asText(
      item.inventory_state,
      "KHONG_XAC_DINH",
    ) as InventoryState,
    price: asNumber(first(item.price, item.unit_price_amount)),
    compareAtPrice:
      first(item.compare_at_price, item.compareAtPrice) == null
        ? undefined
        : asNumber(first(item.compare_at_price, item.compareAtPrice)),
    sku: asText(first(item.sku_code, item.skuCode, item.code, item.id)),
    attribute: attributeEntries[0]?.[0],
  };
}

function normalizeProduct(value: unknown): Product {
  const item = asRecord(value);
  const variantsRaw = first(item.skus, item.variants, item.product_skus);
  const variants = Array.isArray(variantsRaw)
    ? variantsRaw
        .filter((variant) => asRecord(variant).is_active !== false)
        .map(normalizeVariant)
    : [];
  const images = imageUrls(first(item.images, item.product_images));
  const primaryImage = asText(
    first(item.primary_image_url, item.primaryImageUrl),
  );
  if (primaryImage && !images.includes(primaryImage))
    images.unshift(primaryImage);
  const prices = variants
    .map((variant) => variant.price)
    .filter((price) => price > 0);
  const price = asNumber(
    first(
      item.min_price,
      item.price,
      prices.length ? Math.min(...prices) : undefined,
    ),
  );
  const oldPrice = first(
    item.compare_at_price,
    item.old_price,
    variants.find((variant) => variant.compareAtPrice)?.compareAtPrice,
  );
  const stockValues = variants
    .map((variant) => variant.stock)
    .filter((stock): stock is number => stock !== null);
  return {
    id: asText(first(item.product_id, item.id)),
    name: asText(first(item.product_name, item.name), "Sản phẩm chưa có tên"),
    slug: asText(first(item.product_slug, item.slug)) || undefined,
    category: asText(first(item.category_name, item.category)),
    categoryId: asText(first(item.category_id, item.categoryId)) || undefined,
    brand: asText(item.brand),
    seller: asText(
      first(item.seller_name, item.shop_name, item.seller),
      "Người bán",
    ),
    sellerId: asText(first(item.seller_id, item.shop_id)),
    createdAt: asText(first(item.created_at, item.createdAt)) || undefined,
    soldCount:
      first(item.sold_count, item.soldCount, item.popularity_score) == null
        ? undefined
        : asNumber(
            first(item.sold_count, item.soldCount, item.popularity_score),
          ),
    price,
    oldPrice: oldPrice == null ? undefined : asNumber(oldPrice),
    rating: asNumber(first(item.rating, item.average_rating)),
    reviewCount: asNumber(first(item.review_count, item.reviewCount)),
    stock: stockValues.length
      ? stockValues.reduce((sum, stock) => sum + stock, 0)
      : item.available_qty == null &&
          item.available_stock == null &&
          item.stock == null
        ? null
        : asNumber(first(item.available_qty, item.available_stock, item.stock)),
    inventoryState: asText(
      item.inventory_state,
      variants.some((variant) => variant.inventoryState === "DANG_CON_HANG")
        ? "DANG_CON_HANG"
        : "KHONG_XAC_DINH",
    ) as InventoryState,
    images: ensureProductImages(
      images,
      asText(first(item.product_name, item.name)),
      asText(first(item.category_name, item.category)),
      asText(item.brand),
    ),
    description: asText(first(item.description, item.product_description)),
    variants,
    sku: variants[0]?.sku ?? "",
    tag: asText(
      first(
        item.tag,
        item.product_status === "ACTIVE" ? "Đang bán" : item.product_status,
      ),
      "Sản phẩm",
    ),
  };
}

function normalizePagination(
  value: unknown,
  page: number,
  limit: number,
  total: number,
) {
  const pagination = asRecord(value);
  const currentPage = asNumber(
    first(pagination.page, pagination.currentPage),
    page,
  );
  const pageLimit = asNumber(
    first(pagination.limit, pagination.pageSize),
    limit,
  );
  const totalItems = asNumber(
    first(pagination.total, pagination.totalItems),
    total,
  );
  return {
    page: currentPage,
    limit: pageLimit,
    total: totalItems,
    totalPages: asNumber(
      first(pagination.totalPages, pagination.total_pages),
      Math.max(1, Math.ceil(totalItems / Math.max(1, pageLimit))),
    ),
  };
}

/**
 * Catalog's /search/products reads product_catalog_projection, which nothing
 * writes at runtime - it returns 500 even with no parameters. So the list comes
 * from GET /products, which is live and correct but returns no SKUs and
 * therefore no price. Price, images and variants are filled in from
 * GET /products/:id per item, cached so paging back costs nothing.
 */
const detailCache = new Map<string, Promise<Product>>();

/** GET /products returns category_id but no name; resolve names once. */
let categoryNames: Promise<Map<string, string>> | null = null;

function loadCategoryNames(): Promise<Map<string, string>> {
  if (!categoryNames) {
    categoryNames = commerceClient
      .get("/categories", { params: { limit: 100 } })
      .then((response) => {
        const rows = first(unwrap(response.data).items, []) as unknown[];
        const map = new Map<string, string>();
        for (const row of Array.isArray(rows) ? rows : []) {
          const item = asRecord(row);
          const id = asText(item.id);
          const name = asText(item.name);
          if (id && name) map.set(id, name);
        }
        return map;
      })
      .catch(() => {
        categoryNames = null;
        return new Map<string, string>();
      });
  }
  return categoryNames;
}

export function fetchCategories(): Promise<
  Array<{ id: string; name: string }>
> {
  return loadCategoryNames().then((map) =>
    Array.from(map, ([id, name]) => ({ id, name })).sort((left, right) =>
      left.name.localeCompare(right.name, "vi"),
    ),
  );
}

function cachedDetail(productId: string): Promise<Product> {
  const hit = detailCache.get(productId);
  if (hit) return hit;
  const pending = getProductById(productId).catch((error) => {
    detailCache.delete(productId);
    throw error;
  });
  detailCache.set(productId, pending);
  return pending;
}

export async function listProducts(
  params: ProductQueryParams = {},
): Promise<ProductList> {
  const page = params.page ?? 1;
  const limit = params.limit ?? 12;

  if (import.meta.env.VITE_COMMERCE_MODE === "mock") {
    const filtered = demoProducts.filter((product) => {
      const query = params.search?.trim().toLocaleLowerCase("vi");
      const searchable = `${product.name} ${product.brand}`.toLocaleLowerCase(
        "vi",
      );
      const matchesSearch = !query || searchable.includes(query);
      const matchesCategory =
        !params.category ||
        product.categoryId === params.category ||
        product.category === params.category;
      const matchesBrand = !params.brand || product.brand === params.brand;
      const matchesMin =
        params.minPrice == null || product.price >= params.minPrice;
      const matchesMax =
        params.maxPrice == null || product.price <= params.maxPrice;
      return (
        matchesSearch &&
        matchesCategory &&
        matchesBrand &&
        matchesMin &&
        matchesMax
      );
    });
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);
    return {
      items,
      pagination: normalizePagination(
        { total: filtered.length },
        page,
        limit,
        filtered.length,
      ),
    };
  }

  // GET /products takes no sort parameter; it returns newest first.
  const response = await commerceClient.get("/products", {
    params: {
      status: "ACTIVE",
      search: params.search || undefined,
      categoryId: params.category || undefined,
      brand: params.brand || undefined,
      minPrice: params.minPrice,
      maxPrice: params.maxPrice,
      sellerId: params.sellerId,
      page,
      limit,
    },
  });
  const body = unwrap(response.data);
  const itemsRaw = first(body.items, body.products, asRecord(body.data).items);
  const listed = Array.isArray(itemsRaw) ? itemsRaw.map(normalizeProduct) : [];

  // Fill price/images/variants from the detail endpoint; a product whose
  // detail call fails keeps its list-only data rather than vanishing.
  const [enriched, names] = await Promise.all([
    Promise.all(
      listed.map((item) =>
        item.id
          ? cachedDetail(item.id).catch(() => item)
          : Promise.resolve(item),
      ),
    ),
    loadCategoryNames(),
  ]);
  const items = enriched.map((item) =>
    item.category || !item.categoryId
      ? item
      : { ...item, category: names.get(item.categoryId) ?? "" },
  );

  const total = asNumber(
    first(asRecord(body.pagination).total, body.total, body.totalItems),
    items.length,
  );
  return {
    items,
    pagination: normalizePagination(body.pagination, page, limit, total),
  };
}

export async function getProductById(productId: string): Promise<Product> {
  if (import.meta.env.VITE_COMMERCE_MODE === "mock") {
    const product = demoProducts.find((item) => item.id === productId);
    if (!product) throw new Error("Không tìm thấy sản phẩm.");
    return product;
  }

  const response = await commerceClient.get(
    `/products/${encodeURIComponent(productId)}`,
  );
  const body = unwrap(response.data);
  const raw = first(body.product, body.item, body);
  const product = normalizeProduct({
    ...asRecord(raw),
    skus: first(body.skus, asRecord(raw).skus),
    images: first(body.images, asRecord(raw).images),
  });
  if (!product.id) product.id = productId;
  return product;
}

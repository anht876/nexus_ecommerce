import { useCallback, useEffect, useMemo, useState } from "react";
import {
  INITIAL_SELLER_PRODUCTS,
  MOCK_SELLER_CATEGORIES,
} from "../data/sellerProductMockData";
import type {
  ProductCategory,
  SellerImagePayload,
  SellerProduct,
  SellerProductPayload,
  SellerProductQuery,
  SellerProductStatus,
  SellerProductUpdatePayload,
  SellerSkuPayload,
} from "../types/sellerProductType";

const DEFAULT_LIMIT = 10;

type UseSellerProductsMockOptions = {
  initialQuery?: SellerProductQuery;
};

export function useSellerProductsMock({
  initialQuery = {},
}: UseSellerProductsMockOptions = {}) {
  const [allItems, setAllItems] = useState(INITIAL_SELLER_PRODUCTS);
  const [categories] = useState<ProductCategory[]>(MOCK_SELLER_CATEGORIES);
  const [query, setQuery] = useState<SellerProductQuery>({
    page: 1,
    limit: DEFAULT_LIMIT,
    ...initialQuery,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const result = useMemo(() => {
    const search = query.search?.trim().toLowerCase() ?? "";
    const filteredItems = allItems.filter((product) => {
      const matchesSearch =
        !search ||
        product.name.toLowerCase().includes(search) ||
        (product.brand ?? "").toLowerCase().includes(search);
      const matchesStatus = !query.status || product.status === query.status;
      return matchesSearch && matchesStatus;
    });
    const page = query.page ?? 1;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const totalPages = Math.max(1, Math.ceil(filteredItems.length / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;

    return {
      items: filteredItems.slice(start, start + limit),
      pagination: {
        page: safePage,
        limit,
        total: filteredItems.length,
        totalPages,
      },
    };
  }, [allItems, query]);

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => setLoading(false), 250);
    return () => window.clearTimeout(timer);
  }, [query, allItems]);

  const refresh = useCallback(() => {
    setLoading(true);
    return new Promise<void>((resolve) => {
      window.setTimeout(() => {
        setError(null);
        setLoading(false);
        resolve();
      }, 250);
    });
  }, []);

  const create = (payload: SellerProductPayload) => {
    const timestamp = new Date().toISOString();
    const product: SellerProduct = {
      id: `mock-product-${Date.now()}`,
      name: payload.name,
      slug: payload.name.toLowerCase().replace(/\s+/g, "-"),
      description: payload.description ?? null,
      brand: payload.brand ?? null,
      categoryId: payload.categoryId ?? null,
      sellerId: "mock-seller",
      status: "DRAFT",
      createdAt: timestamp,
      updatedAt: timestamp,
      skus: payload.skus?.map((sku, index) => createSku(sku, index)) ?? [],
      images: [],
    };
    setAllItems((current) => [product, ...current]);
    return Promise.resolve();
  };

  const update = (id: string, payload: SellerProductUpdatePayload) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === id
          ? {
              ...product,
              ...(payload.name === undefined ? {} : { name: payload.name }),
              ...(payload.description === undefined
                ? {}
                : { description: payload.description }),
              ...(payload.brand === undefined ? {} : { brand: payload.brand }),
              ...(payload.categoryId === undefined
                ? {}
                : { categoryId: payload.categoryId }),
              updatedAt: new Date().toISOString(),
            }
          : product,
      ),
    );
    return Promise.resolve();
  };

  const changeStatus = (id: string, status: SellerProductStatus) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === id
          ? { ...product, status, updatedAt: new Date().toISOString() }
          : product,
      ),
    );
    return Promise.resolve();
  };

  const remove = (id: string) => {
    setAllItems((current) => current.filter((product) => product.id !== id));
    return Promise.resolve();
  };

  const addSku = (id: string, payload: SellerSkuPayload) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === id
          ? {
              ...product,
              skus: [...(product.skus ?? []), createSku(payload, Date.now())],
              updatedAt: new Date().toISOString(),
            }
          : product,
      ),
    );
    return Promise.resolve();
  };

  const updateSku = (
    productId: string,
    skuId: string,
    payload: SellerSkuPayload,
  ) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === productId
          ? {
              ...product,
              skus: (product.skus ?? []).map((sku) =>
                sku.id === skuId
                  ? {
                      ...sku,
                      ...payload,
                      attributes: payload.attributes ?? sku.attributes,
                      compareAtPrice: payload.compareAtPrice ?? null,
                      barcode: payload.barcode ?? null,
                    }
                  : sku,
              ),
              updatedAt: new Date().toISOString(),
            }
          : product,
      ),
    );
    return Promise.resolve();
  };

  const removeSku = (productId: string, skuId: string) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === productId
          ? {
              ...product,
              skus: (product.skus ?? []).filter((sku) => sku.id !== skuId),
              updatedAt: new Date().toISOString(),
            }
          : product,
      ),
    );
    return Promise.resolve();
  };

  const addImage = (id: string, payload: SellerImagePayload) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === id
          ? {
              ...product,
              images: [
                ...(product.images ?? []),
                {
                  id: `mock-image-${Date.now()}`,
                  url: payload.url,
                  altText: payload.altText ?? null,
                  sortOrder: payload.sortOrder ?? product.images?.length ?? 0,
                  isPrimary: payload.isPrimary ?? false,
                },
              ],
              updatedAt: new Date().toISOString(),
            }
          : product,
      ),
    );
    return Promise.resolve();
  };

  const removeImage = (productId: string, imageId: string) => {
    setAllItems((current) =>
      current.map((product) =>
        product.id === productId
          ? {
              ...product,
              images: (product.images ?? []).filter(
                (image) => image.id !== imageId,
              ),
              updatedAt: new Date().toISOString(),
            }
          : product,
      ),
    );
    return Promise.resolve();
  };

  return {
    items: result.items,
    categories,
    query,
    pagination: result.pagination,
    loading,
    error,
    setQuery,
    refresh,
    create,
    update,
    changeStatus,
    remove,
    addSku,
    updateSku,
    removeSku,
    addImage,
    removeImage,
  };
}

function createSku(payload: SellerSkuPayload, index: number) {
  return {
    id: `mock-sku-${Date.now()}-${index}`,
    skuCode: payload.skuCode,
    attributes: payload.attributes ?? {},
    price: payload.price,
    compareAtPrice: payload.compareAtPrice ?? null,
    barcode: payload.barcode ?? null,
    weightGrams: payload.weightGrams ?? null,
    lengthMm: payload.lengthMm ?? null,
    widthMm: payload.widthMm ?? null,
    heightMm: payload.heightMm ?? null,
    isActive: true,
    currency: "VND",
  };
}

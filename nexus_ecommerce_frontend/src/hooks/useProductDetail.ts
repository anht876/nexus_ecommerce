import { useCallback, useEffect, useState } from "react";
import { fetchProductDetail } from "../api/catalogApi";
import type { CatalogProductDetail } from "../types/catalogType";

const cache = new Map<string, CatalogProductDetail>();

export function clearProductDetailCache(): void {
  cache.clear();
}

type ProductDetailState = {
  product: CatalogProductDetail | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
};

/**
 * Tải chi tiết sản phẩm khi người dùng mở xem, và nhớ lại kết quả để lần
 * mở sau hiển thị ngay. Truyền `null` khi chưa cần tải.
 */
export function useProductDetail(productId: string | null): ProductDetailState {
  const [product, setProduct] = useState<CatalogProductDetail | null>(() =>
    productId ? (cache.get(productId) ?? null) : null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!productId) {
      setProduct(null);
      setError(null);
      setLoading(false);
      return;
    }

    const cached = reloadToken === 0 ? cache.get(productId) : undefined;
    if (cached) {
      setProduct(cached);
      setError(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    fetchProductDetail(productId)
      .then((result) => {
        if (!active) return;
        cache.set(productId, result);
        setProduct(result);
      })
      .catch(() => {
        if (!active) return;
        setProduct(null);
        setError("Không tải được thông tin sản phẩm. Vui lòng thử lại.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [productId, reloadToken]);

  const reload = useCallback(() => {
    if (productId) cache.delete(productId);
    setReloadToken((token) => token + 1);
  }, [productId]);

  return { product, loading, error, reload };
}

import { useCallback, useEffect, useState } from "react";
import {
  changeSellerProductStatus,
  createSellerProduct,
  deleteSellerProduct,
  getSellerProduct,
  listProductCategories,
  listSellerProducts,
  updateSellerProduct,
} from "../api/sellerProductApi";
import { useSellerProductMutations } from "./useSellerProductMutations";
import type {
  ProductCategory,
  SellerProduct,
  SellerProductPayload,
  SellerProductQuery,
  SellerProductStatus,
  SellerProductUpdatePayload,
} from "../types/sellerProductType";
import { useToast } from "../components/ToastProvider";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

const DEFAULT_LIMIT = 10;

type UseSellerProductsOptions = {
  initialQuery?: SellerProductQuery;
};

export function useSellerProducts({
  initialQuery = {},
}: UseSellerProductsOptions = {}) {
  const { error: showError } = useToast();
  const [items, setItems] = useState<SellerProduct[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [query, setQuery] = useState<SellerProductQuery>({
    page: 1,
    limit: DEFAULT_LIMIT,
    ...initialQuery,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: DEFAULT_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback((): Promise<void> => {
    setLoading(true);
    setError(null);
    return listSellerProducts(query)
      .then((result) => {
        setItems(result.items);
        setPagination(result.pagination);
      })
      .catch((reason: Error) => {
        const message = getFriendlyErrorMessage(
          reason,
          "Không thể tải danh sách sản phẩm. Vui lòng thử lại.",
        );
        setError(message);
        showError(message);
        throw reason;
      })
      .finally(() => setLoading(false));
  }, [query, showError]);

  useEffect(() => {
    refresh().catch(() => undefined);
  }, [refresh]);

  useEffect(() => {
    listProductCategories()
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  const create = (payload: SellerProductPayload) =>
    createSellerProduct(payload).then((product) =>
      refresh().then(() => product),
    );

  const update = (id: string, payload: SellerProductUpdatePayload) =>
    updateSellerProduct(id, payload).then((product) =>
      refresh().then(() => product),
    );

  const changeStatus = (id: string, status: SellerProductStatus) =>
    changeSellerProductStatus(id, status).then(() => refresh());

  const remove = (id: string) => deleteSellerProduct(id).then(() => refresh());

  const refreshProduct = useCallback(
    (id: string): Promise<SellerProduct> =>
      getSellerProduct(id).then((product) => {
        setItems((currentItems) =>
          currentItems.map((item) => (item.id === id ? product : item)),
        );
        return product;
      }),
    [],
  );

  const mutations = useSellerProductMutations({ refreshProduct });

  return {
    items,
    categories,
    query,
    pagination,
    loading,
    error,
    setQuery,
    refresh,
    getProduct: refreshProduct,
    create,
    update,
    changeStatus,
    remove,
    ...mutations,
  };
}

import { useEffect, useState } from "react";
import { useToast } from "../components/ToastProvider";
import { SellerProductDialogs } from "../components/seller/SellerProductDialogs";
import { SellerProductFilters } from "../components/seller/SellerProductFilters";
import { SellerProductPagination } from "../components/seller/SellerProductPagination";
import { SellerProductTable } from "../components/seller/SellerProductTable";
import { SellerProductViewHeader } from "../components/seller/SellerProductViewHeader";
import { SellerProductViewStates } from "../components/seller/SellerProductViewStates";
import type { DraftSku } from "../components/seller/SellerProductFormSkus";
import { useSellerProducts } from "../hooks/useSellerProducts";
import { useSellerProductFormSync } from "../hooks/useSellerProductFormSync";
import type {
  SellerImagePayload,
  SellerProduct,
  SellerProductPayload,
  SellerProductQuery,
  SellerProductStatus,
  SellerProductSku,
  SellerProductDraftImage,
  SellerProductImage,
  SellerSkuPayload,
} from "../types/sellerProductType";
import { replaceSellerProductParams } from "../utils/routeUtils";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

type SellerProductsViewProps = {
  initialSearch?: string;
  initialStatus?: SellerProductStatus;
  initialPage?: number;
  initialLimit?: number;
};

export function SellerProductsView({
  initialSearch,
  initialStatus,
  initialPage,
  initialLimit,
}: SellerProductsViewProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<SellerProduct | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [productToDelete, setProductToDelete] = useState<SellerProduct | null>(
    null,
  );
  const [managementProduct, setManagementProduct] =
    useState<SellerProduct | null>(null);
  const [statusProduct, setStatusProduct] = useState<SellerProduct | null>(
    null,
  );
  const [statusBusy, setStatusBusy] = useState(false);
  const [managementBusy, setManagementBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const { success, error: showError } = useToast();

  const {
    items,
    categories,
    query,
    pagination,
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
    uploadImage,
    updateImage,
    removeImage,
    getProduct,
  } = useSellerProducts({
    initialQuery: {
      search: initialSearch,
      status: initialStatus,
      page: initialPage,
      limit: initialLimit,
    },
  });
  const { syncImages } = useSellerProductFormSync({
    addImage,
    uploadImage,
    updateImage,
    removeImage,
  });

  useEffect(() => {
    if (!managementProduct) return;
    const refreshedProduct = items.find(
      (product) => product.id === managementProduct.id,
    );
    if (refreshedProduct) setManagementProduct(refreshedProduct);
  }, [items, managementProduct]);

  const updateQuery = (next: SellerProductQuery) => {
    const normalizedQuery: SellerProductQuery = {
      ...next,
      page: next.page ?? 1,
      limit: next.limit ?? query.limit,
    };
    setQuery(normalizedQuery);
    replaceSellerProductParams({
      sellerProductSearch: normalizedQuery.search,
      sellerProductStatus: normalizedQuery.status,
      sellerProductPage: normalizedQuery.page,
      sellerProductLimit: normalizedQuery.limit,
    });
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingProduct(null);
  };

  const handleSubmit = (
    payload: SellerProductPayload,
    _skuRows: DraftSku[],
    imageRows: SellerProductDraftImage[],
  ) => {
    setSaving(true);
    if (!editingProduct) {
      create(payload)
        .then((product) => syncImages(product.id, imageRows, []))
        .then(() => {
          success("Đã thêm sản phẩm mới.");
          closeForm();
        })
        .catch((reason: Error) => {
          showError(
            getFriendlyErrorMessage(
              reason,
              "Không thể lưu sản phẩm. Vui lòng thử lại.",
            ),
          );
        })
        .finally(() => setSaving(false));
      return;
    }

    const skuRows = _skuRows.map((row) => ({
      skuCode: row.skuCode.trim(),
      attributes: row.variantName.trim()
        ? { variant: row.variantName.trim() }
        : undefined,
      price: Number(row.price),
      compareAtPrice: row.compareAtPrice
        ? Number(row.compareAtPrice)
        : undefined,
      barcode: row.barcode?.trim() || undefined,
    }));
    const existingSkus = editingProduct.skus ?? [];
    const existingSkuIds = new Set(existingSkus.map((sku) => sku.id));
    const currentSkuIds = new Set(
      _skuRows
        .filter((row) => existingSkuIds.has(row.key))
        .map((row) => row.key),
    );

    update(editingProduct.id, payload)
      .then((product) =>
        Promise.all([
          ..._skuRows.map((row, index) =>
            existingSkuIds.has(row.key)
              ? updateSku(editingProduct.id, row.key, skuRows[index])
              : addSku(editingProduct.id, skuRows[index]),
          ),
          ...existingSkus
            .filter((sku) => !currentSkuIds.has(sku.id))
            .map((sku) => removeSku(editingProduct.id, sku.id)),
        ]).then(() => product),
      )
      .then((product) =>
        syncImages(product.id, imageRows, editingProduct.images ?? []),
      )
      .then(() => {
        success("Đã cập nhật sản phẩm.");
        closeForm();
      })
      .catch((reason: Error) => {
        showError(
          getFriendlyErrorMessage(
            reason,
            "Không thể lưu sản phẩm. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => setSaving(false));
  };

  const confirmStatusChange = (status: SellerProductStatus) => {
    if (!statusProduct) return;
    setStatusBusy(true);
    changeStatus(statusProduct.id, status)
      .then(() => success("Đã cập nhật trạng thái."))
      .catch((reason: Error) => {
        showError(
          getFriendlyErrorMessage(
            reason,
            "Không thể cập nhật trạng thái. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => {
        setStatusBusy(false);
        setStatusProduct(null);
      });
  };

  const handleDelete = () => {
    if (!productToDelete) return;
    setDeleteBusy(true);
    remove(productToDelete.id)
      .then(() => success("Đã xóa sản phẩm."))
      .catch((reason: Error) => {
        showError(
          getFriendlyErrorMessage(
            reason,
            "Không thể xóa sản phẩm. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => {
        setDeleteBusy(false);
        setProductToDelete(null);
      });
  };

  const performManagementOperation = (
    operation: () => Promise<unknown>,
    successMessage: string,
    errorMessage: string,
  ) => {
    setManagementBusy(true);
    operation()
      .then(() => success(successMessage))
      .catch((reason: Error) =>
        showError(getFriendlyErrorMessage(reason, errorMessage)),
      )
      .finally(() => setManagementBusy(false));
  };

  const handleAddSku = (productId: string, payload: SellerSkuPayload) => {
    performManagementOperation(
      () => addSku(productId, payload),
      "Đã thêm biến thể.",
      "Không thể thêm biến thể.",
    );
  };

  const handleUpdateSku = (
    productId: string,
    sku: SellerProductSku,
    payload: SellerSkuPayload,
  ) => {
    performManagementOperation(
      () => updateSku(productId, sku.id, payload),
      "Đã cập nhật biến thể.",
      "Không thể cập nhật biến thể.",
    );
  };

  const handleDeleteSku = (productId: string, sku: SellerProductSku) => {
    performManagementOperation(
      () => removeSku(productId, sku.id),
      "Đã xóa biến thể.",
      "Không thể xóa biến thể.",
    );
  };

  const handleAddImage = (productId: string, payload: SellerImagePayload) => {
    performManagementOperation(
      () => addImage(productId, payload),
      "Đã thêm hình ảnh.",
      "Không thể thêm hình ảnh.",
    );
  };

  const handleDeleteImage = (productId: string, image: SellerProductImage) => {
    performManagementOperation(
      () => removeImage(productId, image.id),
      "Đã xóa hình ảnh.",
      "Không thể xóa hình ảnh.",
    );
  };

  return (
    <div className="mx-auto max-w-7xl p-6">
      <SellerProductViewHeader
        loading={loading}
        onRefresh={refresh}
        onCreate={() => setFormOpen(true)}
      />

      <SellerProductFilters
        search={query.search ?? ""}
        status={query.status ?? ""}
        onSearchChange={(search) => updateQuery({ ...query, search, page: 1 })}
        onStatusChange={(status) =>
          updateQuery({
            ...query,
            status: status || undefined,
            page: 1,
          })
        }
      />

      <SellerProductViewStates
        loading={loading}
        error={error}
        hasItems={items.length > 0}
        onRefresh={refresh}
        onCreate={() => setFormOpen(true)}
      />

      {!loading && !error && items.length > 0 && (
        <SellerProductTable
          items={items}
          onEdit={(product) => {
            setEditingProduct(product);
            setFormOpen(true);
          }}
          onStatusChange={setStatusProduct}
          onDelete={setProductToDelete}
          onManage={(product) => {
            getProduct(product.id)
              .then((detail) => setManagementProduct(detail))
              .catch((reason: Error) => {
                showError(
                  getFriendlyErrorMessage(
                    reason,
                    "Không thể tải thông tin sản phẩm. Vui lòng thử lại.",
                  ),
                );
              });
          }}
        />
      )}

      {!loading && !error && pagination.totalPages > 1 && (
        <SellerProductPagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          limit={pagination.limit}
          onPageChange={(page) => updateQuery({ ...query, page })}
        />
      )}

      <SellerProductDialogs
        formOpen={formOpen}
        editingProduct={editingProduct}
        categories={categories}
        saving={saving}
        onCloseForm={closeForm}
        onSubmit={handleSubmit}
        managementProduct={managementProduct}
        onCloseManagement={() => setManagementProduct(null)}
        onEdit={(product) => {
          setEditingProduct(product);
          setFormOpen(true);
        }}
        onDelete={setProductToDelete}
        onChangeStatus={setStatusProduct}
        statusProduct={statusProduct}
        statusBusy={statusBusy}
        onCloseStatus={() => setStatusProduct(null)}
        onConfirmStatus={confirmStatusChange}
        productToDelete={productToDelete}
        deleteBusy={deleteBusy}
        onCloseDelete={() => setProductToDelete(null)}
        onConfirmDelete={handleDelete}
      />
    </div>
  );
}

import { ConfirmDialog } from "../ConfirmDialog";
import { SellerProductDetailDialog } from "./SellerProductDetailDialog";
import { SellerProductForm } from "./SellerProductForm";
import { SellerProductStatusDialog } from "./SellerProductStatusDialog";
import type {
  ProductCategory,
  SellerImagePayload,
  SellerProduct,
  SellerProductImage,
  SellerProductDraftImage,
  SellerProductPayload,
  SellerProductSku,
  SellerProductStatus,
  SellerSkuPayload,
} from "../../types/sellerProductType";
import type { DraftSku } from "./SellerProductFormSkus";

type SellerProductDialogsProps = {
  formOpen: boolean;
  editingProduct: SellerProduct | null;
  categories: ProductCategory[];
  saving: boolean;
  onCloseForm: () => void;
  onSubmit: (
    payload: SellerProductPayload,
    skuRows: DraftSku[],
    imageRows: SellerProductDraftImage[],
  ) => void;
  managementProduct: SellerProduct | null;
  onCloseManagement: () => void;
  onEdit: (product: SellerProduct) => void;
  onDelete: (product: SellerProduct) => void;
  onChangeStatus: (product: SellerProduct) => void;
  statusProduct: SellerProduct | null;
  statusBusy: boolean;
  onCloseStatus: () => void;
  onConfirmStatus: (status: SellerProductStatus) => void;
  productToDelete: SellerProduct | null;
  deleteBusy: boolean;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
};

export function SellerProductDialogs({
  formOpen,
  editingProduct,
  categories,
  saving,
  onCloseForm,
  onSubmit,
  managementProduct,
  onCloseManagement,
  onEdit,
  onDelete,
  onChangeStatus,
  statusProduct,
  statusBusy,
  onCloseStatus,
  onConfirmStatus,
  productToDelete,
  deleteBusy,
  onCloseDelete,
  onConfirmDelete,
}: SellerProductDialogsProps) {
  return (
    <>
      <SellerProductForm
        open={formOpen}
        product={editingProduct}
        categories={categories}
        onClose={onCloseForm}
        onSubmit={onSubmit}
        saving={saving}
      />
      <SellerProductDetailDialog
        open={Boolean(managementProduct)}
        product={managementProduct}
        onClose={onCloseManagement}
        onEdit={onEdit}
        onDelete={onDelete}
        onChangeStatus={onChangeStatus}
        categoryName={
          categories.find(
            (category) => category.id === managementProduct?.categoryId,
          )?.name
        }
      />
      <SellerProductStatusDialog
        open={Boolean(statusProduct)}
        product={statusProduct}
        updating={statusBusy}
        onClose={onCloseStatus}
        onConfirm={onConfirmStatus}
      />
      <ConfirmDialog
        open={Boolean(productToDelete)}
        title="Xác nhận xóa sản phẩm"
        description={`Sản phẩm “${productToDelete?.name ?? ""}” sẽ bị xóa khỏi danh sách và không thể hoàn tác.`}
        confirmLabel="Xác nhận xóa"
        busy={deleteBusy}
        onCancel={onCloseDelete}
        onConfirm={onConfirmDelete}
      />
    </>
  );
}

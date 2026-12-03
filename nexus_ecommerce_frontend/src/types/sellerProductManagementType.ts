import type {
  SellerImagePayload,
  SellerProduct,
  SellerProductImage,
  SellerProductSku,
  SellerSkuPayload,
} from "./sellerProductType";

export type SellerProductManagementProps = {
  product: SellerProduct;
  saving: boolean;
  onAddSku: (payload: SellerSkuPayload) => void;
  onUpdateSku: (sku: SellerProductSku, payload: SellerSkuPayload) => void;
  onDeleteSku: (sku: SellerProductSku) => void;
  onAddImage: (payload: SellerImagePayload) => void;
  onDeleteImage: (image: SellerProductImage) => void;
};

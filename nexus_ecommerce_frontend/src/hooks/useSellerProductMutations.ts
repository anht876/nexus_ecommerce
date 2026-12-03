import {
  addSellerProductImage,
  addSellerProductSku,
  uploadSellerProductImage,
  deleteSellerProductImage,
  deleteSellerProductSku,
  updateSellerProductImage,
  updateSellerProductSku,
} from "../api/sellerProductApi";
import type {
  SellerImagePayload,
  SellerImageUpload,
  SellerProduct,
  SellerSkuPayload,
} from "../types/sellerProductType";

type SellerProductMutationHandlers = {
  refreshProduct: (id: string) => Promise<SellerProduct>;
};

export function useSellerProductMutations({
  refreshProduct,
}: SellerProductMutationHandlers) {
  const addSku = (id: string, payload: SellerSkuPayload) =>
    addSellerProductSku(id, payload).then(() => refreshProduct(id));

  const updateSku = (
    productId: string,
    skuId: string,
    payload: SellerSkuPayload,
  ) =>
    updateSellerProductSku(productId, skuId, payload).then(() =>
      refreshProduct(productId),
    );

  const removeSku = (productId: string, skuId: string) =>
    deleteSellerProductSku(productId, skuId).then(() =>
      refreshProduct(productId),
    );

  const addImage = (id: string, payload: SellerImagePayload) =>
    addSellerProductImage(id, payload).then(() => refreshProduct(id));

  const uploadImage = (id: string, upload: SellerImageUpload) =>
    uploadSellerProductImage(id, upload).then(() => refreshProduct(id));

  const updateImage = (
    productId: string,
    imageId: string,
    payload: SellerImagePayload,
  ) =>
    updateSellerProductImage(productId, imageId, payload).then(() =>
      refreshProduct(productId),
    );

  const removeImage = (productId: string, imageId: string) =>
    deleteSellerProductImage(productId, imageId).then(() =>
      refreshProduct(productId),
    );

  return {
    addSku,
    updateSku,
    removeSku,
    addImage,
    uploadImage,
    updateImage,
    removeImage,
  };
}

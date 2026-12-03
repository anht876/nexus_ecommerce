import type {
  SellerImagePayload,
  SellerProductDraftImage,
  SellerProductImage,
} from "../types/sellerProductType";

type SellerImageActions = {
  addImage: (
    productId: string,
    payload: SellerImagePayload,
  ) => Promise<unknown>;
  uploadImage: (
    productId: string,
    upload: {
      file: File;
      altText?: string;
      sortOrder?: number;
      isPrimary?: boolean;
    },
  ) => Promise<unknown>;
  updateImage: (
    productId: string,
    imageId: string,
    payload: SellerImagePayload,
  ) => Promise<unknown>;
  removeImage: (productId: string, imageId: string) => Promise<unknown>;
};

export function useSellerProductFormSync({
  addImage,
  uploadImage,
  updateImage,
  removeImage,
}: SellerImageActions) {
  const syncImages = (
    productId: string,
    imageRows: SellerProductDraftImage[],
    previousImages: SellerProductImage[],
  ) => {
    const currentIds = new Set(imageRows.map((image) => image.originalId));
    const removed = previousImages.filter((image) => !currentIds.has(image.id));

    return removed
      .reduce<Promise<unknown>>(
        (chain, image) => chain.then(() => removeImage(productId, image.id)),
        Promise.resolve(),
      )
      .then(() =>
        imageRows.reduce<Promise<unknown>>(
          (chain, image, index) =>
            chain.then(() => {
              const payload: SellerImagePayload = {
                url: image.url,
                altText: image.altText,
                sortOrder: index,
                isPrimary: image.isPrimary,
              };

              if (image.file) {
                return uploadImage(productId, {
                  file: image.file,
                  sortOrder: index,
                  isPrimary: image.isPrimary,
                });
              }
              return image.originalId
                ? updateImage(productId, image.originalId, payload)
                : addImage(productId, payload);
            }),
          Promise.resolve(),
        ),
      );
  };

  return { syncImages };
}

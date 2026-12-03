export type SellerProductStatus = "DRAFT" | "ACTIVE" | "INACTIVE" | "ARCHIVED";
export type SellerInventoryState =
  "CHUA_NHAP_KHO" | "HET_HANG" | "DANG_CON_HANG" | "KHONG_XAC_DINH";

export type SellerProductQuery = {
  search?: string;
  status?: SellerProductStatus;
  page?: number;
  limit?: number;
};

export type SellerProductSku = {
  id: string;
  skuCode: string;
  attributes: Record<string, string> | null;
  price: number;
  compareAtPrice: number | null;
  barcode: string | null;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  isActive: boolean;
  currency: string;
  totalQty?: number | null;
  availableQty?: number | null;
  reservedQty?: number | null;
  unavailableQty?: number | null;
  inventoryState?: SellerInventoryState;
};

export type SellerProductImage = {
  id: string;
  url: string;
  storageKey?: string | null;
  altText: string | null;
  sortOrder: number;
  isPrimary: boolean;
};

export type SellerProduct = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  descriptionHtml?: string | null;
  brand: string | null;
  categoryId: string | null;
  sellerId: string;
  status: SellerProductStatus;
  createdAt: string;
  updatedAt: string;
  inventoryState?: SellerInventoryState;
  skus?: SellerProductSku[];
  images?: SellerProductImage[];
};

export type SellerProductList = {
  items: SellerProduct[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type SellerProductPayload = {
  name: string;
  description?: string;
  categoryId?: string;
  brand?: string;
  skus?: SellerSkuPayload[];
};

export type SellerProductUpdatePayload = Partial<SellerProductPayload>;

export type SellerSkuPayload = {
  skuCode: string;
  attributes?: Record<string, string>;
  price: number;
  compareAtPrice?: number;
  barcode?: string;
  weightGrams?: number;
  lengthMm?: number;
  widthMm?: number;
  heightMm?: number;
};

export type SellerImagePayload = {
  url: string;
  altText?: string;
  sortOrder?: number;
  isPrimary?: boolean;
};

export type SellerImageUpload = {
  file: File;
  altText?: string;
  sortOrder?: number;
  isPrimary?: boolean;
};

export type SellerProductDraftImage = SellerImagePayload & {
  key: string;
  file?: File;
  originalId?: string;
};

export type ProductCategory = {
  id: string;
  name: string;
};

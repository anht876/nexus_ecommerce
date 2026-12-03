import React, { useEffect, useMemo, useState } from "react";
import {
  Minus,
  PackageCheck,
  Plus,
  ShoppingCart,
  Star,
  Truck,
} from "lucide-react";
import { getProductById, type Product } from "../api/productApi";
import { addLine } from "../store/cartStore";
import { formatNumber, formatVnd } from "../lib/format";
import { ProductSellerPanel } from "../components/ProductSellerPanel";
import type { StoredUser } from "../types/authType";
import type { ToastVariant } from "../components/Toast";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

export const ProductDetailView: React.FC<{
  productId: string;
  isLoggedIn: boolean;
  currentUser: StoredUser | null;
  onBack: () => void;
  onShowToast: (message: string, variant?: ToastVariant) => void;
  onOpenReputation: (sellerName: string) => void;
  onOpenChat: (sellerId: string, productId: string) => void;
  onGoToCheckout: (intent: { skuId: string; quantity: number }) => void;
}> = ({
  productId,
  isLoggedIn,
  currentUser,
  onBack,
  onShowToast,
  onOpenReputation,
  onOpenChat,
  onGoToCheckout,
}) => {
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [imageIndex, setImageIndex] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setProduct(null);
    getProductById(productId)
      .then((result) => {
        if (!active) return;
        setProduct(result);
        setVariantId(result.variants[0]?.id ?? "");
        setQuantity(1);
        setImageIndex(0);
      })
      .catch((reason) => {
        if (active)
          setError(
            getFriendlyErrorMessage(
              reason,
              "Không thể tải thông tin sản phẩm. Vui lòng thử lại.",
            ),
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [productId]);

  const variant = useMemo(
    () =>
      product?.variants.find((item) => item.id === variantId) ??
      product?.variants[0],
    [product, variantId],
  );
  const stock = variant?.stock ?? product?.stock ?? null;
  const inventoryState =
    variant?.inventoryState ?? product?.inventoryState ?? "KHONG_XAC_DINH";
  const unavailable =
    inventoryState === "CHUA_NHAP_KHO" ||
    inventoryState === "HET_HANG" ||
    stock === 0;
  const price = variant?.price || product?.price || 0;
  const activeSkuId = variant?.id || "";
  const activeSkuCode = variant?.sku || activeSkuId;
  const isOwnProduct = Boolean(
    currentUser?.id &&
    product?.sellerId &&
    currentUser.id.trim() === product.sellerId.trim(),
  );

  const addToCart = async () => {
    if (isOwnProduct) {
      onShowToast(
        "Bạn không thể mua sản phẩm do chính mình đăng bán.",
        "error",
      );
      return;
    }
    if (!activeSkuId)
      return onShowToast(
        "Sản phẩm chưa có SKU hợp lệ để thêm vào giỏ hàng.",
        "error",
      );
    if (unavailable)
      return onShowToast(
        inventoryState === "CHUA_NHAP_KHO"
          ? "Sản phẩm chưa sẵn sàng để bán."
          : "Sản phẩm đã hết hàng.",
        "error",
      );
    try {
      const added = await addLine(activeSkuId, quantity);
      onShowToast(
        added
          ? `Đã thêm ${quantity} sản phẩm vào giỏ hàng.`
          : "Không thể thêm sản phẩm vào giỏ hàng.",
        added ? "success" : "error",
      );
    } catch (reason) {
      onShowToast(
        getFriendlyErrorMessage(
          reason,
          "Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.",
        ),
        "error",
      );
    }
  };

  const buyNow = () => {
    if (isOwnProduct) {
      onShowToast(
        "Bạn không thể mua sản phẩm do chính mình đăng bán.",
        "error",
      );
      return;
    }
    if (!activeSkuId) {
      onShowToast("Sản phẩm chưa có phiên bản hợp lệ để mua.", "error");
      return;
    }
    if (unavailable) {
      onShowToast(
        inventoryState === "CHUA_NHAP_KHO"
          ? "Sản phẩm chưa sẵn sàng để bán."
          : "Sản phẩm đã hết hàng.",
        "error",
      );
      return;
    }
    if (!isLoggedIn) {
      onShowToast("Vui lòng đăng nhập để tiếp tục mua ngay.");
      onGoToCheckout({ skuId: activeSkuId, quantity });
      return;
    }
    if (!activeSkuId) {
      onShowToast("Sản phẩm chưa có phiên bản hợp lệ để mua.");
      return;
    }
    if (unavailable || (stock !== null && (stock <= 0 || quantity > stock))) {
      onShowToast("Sản phẩm không đủ số lượng yêu cầu.", "error");
      return;
    }
    onGoToCheckout({ skuId: activeSkuId, quantity });
  };

  if (loading)
    return (
      <main className="min-h-screen bg-page p-8 text-center text-sm text-muted">
        Đang tải thông tin sản phẩm...
      </main>
    );
  if (error || !product)
    return (
      <main className="min-h-screen bg-page px-4 py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-border bg-white p-8 text-center">
          <p className="font-semibold text-rose-700">
            {error || "Không tìm thấy sản phẩm."}
          </p>
          <button
            onClick={onBack}
            className="mt-5 rounded-lg bg-primary px-5 py-2 text-sm font-bold text-white"
          >
            Quay lại danh sách
          </button>
        </div>
      </main>
    );

  const images = product.images;
  const currentImage = images[imageIndex] || images[0];
  return (
    <main className="min-h-screen bg-page px-4 py-8 md:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.05fr] lg:gap-12">
          <section className="space-y-6">
            <div className="aspect-[1.08] overflow-hidden rounded-2xl border border-border bg-slate-50 shadow-sm">
              {currentImage ? (
                <img
                  src={currentImage}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="grid h-full place-items-center text-sm text-muted">
                  Chưa có hình ảnh
                </div>
              )}
            </div>
            {images.length > 1 && (
              <div className="grid grid-cols-4 gap-3">
                {images.map((image, index) => (
                  <button
                    key={`${image}-${index}`}
                    onClick={() => setImageIndex(index)}
                    className={`aspect-square overflow-hidden rounded-xl border bg-white ${index === imageIndex ? "border-primary ring-2 ring-primary/20" : "border-border"}`}
                  >
                    <img
                      src={image}
                      alt={`${product.name} ${index + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </section>
          <section className="space-y-6 pt-0 lg:pt-1">
            <div>
              <p className="text-sm font-medium text-text-secondary">
                {product.category}
                {product.brand ? ` · ${product.brand}` : ""}
              </p>
              <h1 className="mt-2 text-3xl font-black leading-tight text-heading md:text-4xl">
                {product.name}
              </h1>
              <p className="mt-3 text-base text-text-secondary">
                {product.description ||
                  "Điện thoại cao cấp của Apple mới ra mắt"}
              </p>
              {(product.rating > 0 || product.reviewCount > 0) && (
                <div className="mt-3 flex items-center gap-2 text-xs font-bold text-amber-600">
                  <Star size={14} fill="currentColor" />
                  {product.rating.toFixed(1)} (
                  {formatNumber(product.reviewCount)} đánh giá)
                </div>
              )}
              <p className="mt-2 text-xs font-semibold text-text-secondary">
                {inventoryState === "CHUA_NHAP_KHO"
                  ? "Sản phẩm đang chờ nhập kho"
                  : inventoryState === "HET_HANG" || stock === 0
                    ? "Hết hàng"
                    : stock === null
                      ? "Chưa có thông tin tồn kho"
                      : `Còn ${formatNumber(stock)} sản phẩm`}
              </p>
            </div>
            <div className="border-y border-border py-5">
              <div className="flex items-end gap-3">
                <span className="text-3xl font-black text-heading">
                  {formatVnd(price)}
                </span>
                {product.oldPrice && (
                  <span className="pb-1 text-sm text-muted line-through">
                    {formatVnd(product.oldPrice)}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">
                Giá lấy từ dữ liệu sản phẩm trên hệ thống
              </p>
            </div>
            {product.variants.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-bold text-heading">
                  Biến thể / SKU
                </p>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setVariantId(item.id);
                        setQuantity(1);
                      }}
                      className={`rounded-xl border px-4 py-2 text-sm font-semibold ${variantId === item.id ? "border-primary bg-indigo-50 text-primary" : "border-border text-text-secondary hover:border-primary"}`}
                    >
                      {item.label}
                      {item.stock !== null && (
                        <span className="ml-2 text-xs">
                          ({formatNumber(item.stock)})
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {activeSkuCode && (
              <p className="text-xs text-muted">
                Mã SKU đang chọn:{" "}
                <b className="text-heading">{activeSkuCode}</b>
              </p>
            )}
            <p className="whitespace-pre-line text-sm leading-6 text-text-secondary">
              {product.description || "Chưa có mô tả cho sản phẩm này."}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-xl border border-border">
                <button
                  aria-label="Giảm số lượng"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                  className="p-2.5 disabled:opacity-40"
                >
                  <Minus size={15} />
                </button>
                <span className="min-w-9 text-center text-sm font-bold">
                  {formatNumber(quantity)}
                </span>
                <button
                  aria-label="Tăng số lượng"
                  disabled={
                    unavailable || (stock !== null && quantity >= stock)
                  }
                  onClick={() => setQuantity((value) => value + 1)}
                  className="p-2.5 disabled:opacity-40"
                >
                  <Plus size={15} />
                </button>
              </div>
              <span className="text-xs text-muted">
                Tạm tính:{" "}
                <b className="text-heading">{formatVnd(price * quantity)}</b>
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                disabled={!activeSkuId || unavailable || isOwnProduct}
                onClick={addToCart}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-primary py-3 text-sm font-bold text-primary hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ShoppingCart size={17} /> Thêm vào giỏ
              </button>
              <button
                disabled={unavailable || isOwnProduct}
                onClick={buyNow}
                className="rounded-xl bg-primary py-3 text-sm font-bold text-white hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                Mua ngay
              </button>
            </div>
            {isOwnProduct && (
              <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm font-semibold text-primary">
                Đây là sản phẩm của bạn. Bạn không thể tự mua sản phẩm này.
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
              <div className="flex items-start gap-2 text-xs text-text-secondary">
                <Truck size={17} className="shrink-0 text-primary" />
                <span>
                  <b className="block text-heading">Giao hàng</b>Thông tin vận
                  chuyển được xác nhận ở bước đặt hàng.
                </span>
              </div>
              <div className="flex items-start gap-2 text-xs text-text-secondary">
                <PackageCheck size={17} className="shrink-0 text-primary" />
                <span>
                  <b className="block text-heading">Tồn kho theo SKU</b>Số lượng
                  tồn kho phụ thuộc dữ liệu kho thực tế.
                </span>
              </div>
            </div>
          </section>
        </div>
        <ProductSellerPanel
          seller={product.seller}
          sellerId={product.sellerId}
          productId={product.id}
          onOpenChat={onOpenChat}
          onOpenReputation={onOpenReputation}
        />
      </div>
    </main>
  );
};

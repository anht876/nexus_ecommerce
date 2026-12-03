import { commerceClient } from "./axiosConfig";
import { buildMockCart } from "../commerce/mock/cart";
import { getStoredSession } from "../store/authStorage";
import type {
  AvailableStock,
  Cart,
  CartLine,
  CommerceCartResult,
  CommerceMode,
} from "../types/commerceType";
import {
  clearGuestCartToken,
  CommerceApiError,
  liveCartRequest,
  readGuestCartToken,
  wait,
} from "./commerceApi";
import { loadSkuPresentations } from "../commerce/skuPresentation";
import { getProductById } from "./productApi";
import { shopIdOrFallback, shopLabelFromId } from "../commerce/shopLabel";
import {
  productImageFallback,
  ensureProductImages,
} from "../commerce/productImages";
import { demoProducts } from "../data/productFixtures";

const COMMERCE_MODE: CommerceMode =
  import.meta.env.VITE_COMMERCE_MODE === "mock" ? "mock" : "live";
const MOCK_LATENCY_MS = 350;

function guestHeaders(): Record<string, string> {
  const token = readGuestCartToken();
  return !getStoredSession()?.accessToken && token
    ? { "X-Guest-Cart-Token": token }
    : {};
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value ? value : fallback;
}

/** Tồn kho chỉ được coi là đã biết khi máy chủ gửi một số nguyên không âm. */
function readStock(value: unknown): AvailableStock {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    Number.isInteger(value)
    ? value
    : null;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Chuyển dữ liệu giỏ hàng của máy chủ sang mô hình hiển thị.
 * Máy chủ chỉ gửi mã sản phẩm, mã gian hàng, tên và thuộc tính phiên bản;
 * ảnh, giá gốc, giá hiện tại và tình trạng bán được bổ sung sau.
 */
function mapCart(result: CommerceCartResult): Cart {
  return {
    id: result.cartId,
    lines: result.items.map((item) => {
      const snapshot = item.lastSeenPrice?.product ?? {};
      const price = Number(item.lastSeenPrice?.amount ?? 0);
      const shopId = shopIdOrFallback(snapshot.shopId);

      return {
        id: item.id,
        skuId: item.skuId,
        productId: optionalText(snapshot.productId),
        productName: text(snapshot.name, "Sản phẩm"),
        variantLabel: "",
        imageUrl: productImageFallback(optionalText(snapshot.name)),
        unitPrice: price,
        originalPrice: price,
        livePrice: null,
        quantity: item.quantity,
        availableStock: readStock(snapshot.availableStock),
        sellable: null,
        unavailableReason: null,
        seller: { id: shopId, name: shopLabelFromId(snapshot.shopId) },
      } satisfies CartLine;
    }),
  };
}

/**
 * Bổ sung ảnh, phiên bản, giá hiện tại và tình trạng bán cho từng dòng.
 * Một lần gọi duy nhất cho cả giỏ; lỗi tra cứu không làm hỏng giỏ hàng.
 */
async function withPresentation(cart: Cart): Promise<Cart> {
  const skuIds = cart.lines.map((line) => line.skuId);
  if (skuIds.length === 0) return cart;

  const [presentations, productEntries] = await Promise.all([
    loadSkuPresentations(skuIds),
    Promise.all(
      [
        ...new Set(cart.lines.map((line) => line.productId).filter(Boolean)),
      ].map((productId) =>
        getProductById(productId!)
          .then((product) => [productId!, product.images[0]] as const)
          .catch(() => null),
      ),
    ),
  ]);
  const productImages = new Map(
    productEntries.filter(
      (entry): entry is readonly [string, string] => entry !== null,
    ),
  );

  return {
    ...cart,
    lines: cart.lines.map((line) => {
      const extra = presentations.get(line.skuId);
      const productImage = line.productId
        ? productImages.get(line.productId)
        : undefined;
      return {
        ...line,
        productName: extra?.productName || line.productName,
        variantLabel: extra?.variantLabel || line.variantLabel,
        imageUrl:
          productImage ||
          extra?.imageUrl ||
          line.imageUrl ||
          productImageFallback(extra?.productName, line.variantLabel),
        originalPrice:
          extra?.originalPrice && extra.originalPrice > line.unitPrice
            ? extra.originalPrice
            : line.originalPrice,
        livePrice: extra?.livePrice ?? null,
        sellable: extra?.sellable ?? null,
        unavailableReason: extra?.unavailableReason ?? null,
      };
    }),
  };
}

let mockCart: Cart | null = null;

function buildDemoProductLines(): CartLine[] {
  return demoProducts.map(
    (product) =>
      ({
        id: `demo-line-${product.id}`,
        skuId: product.sku,
        productId: product.id,
        productName: product.name,
        variantLabel: product.variants[0]?.label ?? "Phiên bản tiêu chuẩn",
        imageUrl: ensureProductImages(
          product.images,
          product.name,
          product.category,
          product.brand,
        )[0],
        unitPrice: product.price,
        originalPrice: product.oldPrice ?? product.price,
        livePrice: product.price,
        quantity: 1,
        availableStock: product.stock,
        sellable: true,
        unavailableReason: null,
        seller: { id: product.sellerId, name: product.seller },
      }) satisfies CartLine,
  );
}

function getMockCart(): Cart {
  if (!mockCart) {
    const base = buildMockCart();
    mockCart = {
      ...base,
      lines: [...base.lines, ...buildDemoProductLines()],
    };
  }
  return mockCart;
}

function cloneCart(cart: Cart): Cart {
  return {
    id: cart.id,
    lines: cart.lines.map((line: CartLine) => ({
      ...line,
      seller: { ...line.seller },
      ...(line.warehouse ? { warehouse: { ...line.warehouse } } : {}),
    })),
  };
}

function mockLine(skuId: string): CartLine {
  const line = getMockCart().lines.find((item) => item.skuId === skuId);
  if (!line) {
    throw new CommerceApiError("Sản phẩm này chưa có trong giỏ hàng mẫu.", {
      code: "CART_ITEM_NOT_FOUND",
      status: 404,
    });
  }
  return line;
}

export async function fetchCart(): Promise<Cart> {
  if (COMMERCE_MODE === "live") {
    const cart = await liveCartRequest(
      () => commerceClient.get("/cart", { headers: guestHeaders() }),
      mapCart,
    );
    return withPresentation(cart);
  }
  await wait(MOCK_LATENCY_MS);
  return cloneCart(getMockCart());
}

export function getMockCartLines(): CartLine[] {
  return [...buildMockCart().lines, ...buildDemoProductLines()];
}

export async function addCartLine(
  skuId: string,
  quantity: number,
): Promise<Cart> {
  if (COMMERCE_MODE === "live") {
    const cart = await liveCartRequest(
      () =>
        commerceClient.post(
          "/cart/items",
          { skuId, quantity },
          { headers: guestHeaders() },
        ),
      mapCart,
    );
    return withPresentation(cart);
  }
  await wait(MOCK_LATENCY_MS);
  const line = mockLine(skuId);
  const mockStock = line.availableStock ?? Number.POSITIVE_INFINITY;
  line.quantity += quantity;
  if (line.quantity > mockStock) {
    line.quantity -= quantity;
    throw new CommerceApiError("Số lượng vượt quá tồn kho.", {
      code: "INSUFFICIENT_STOCK",
      status: 409,
      details: { available: line.availableStock },
    });
  }
  return cloneCart(getMockCart());
}

export async function updateCartLineQuantity(
  skuId: string,
  quantity: number,
): Promise<Cart> {
  if (COMMERCE_MODE === "live") {
    const cart = await liveCartRequest(
      () =>
        commerceClient.patch(
          `/cart/items/${skuId}`,
          { quantity },
          { headers: guestHeaders() },
        ),
      mapCart,
    );
    return withPresentation(cart);
  }
  await wait(MOCK_LATENCY_MS);
  const line = mockLine(skuId);
  if (quantity > (line.availableStock ?? Number.POSITIVE_INFINITY)) {
    throw new CommerceApiError("Số lượng vượt quá tồn kho.", {
      code: "INSUFFICIENT_STOCK",
      status: 409,
      details: { available: line.availableStock },
    });
  }
  line.quantity = quantity;
  return cloneCart(getMockCart());
}

export async function removeCartLine(skuId: string): Promise<Cart> {
  if (COMMERCE_MODE === "live") {
    const cart = await liveCartRequest(
      () =>
        commerceClient.delete(`/cart/items/${skuId}`, {
          headers: guestHeaders(),
        }),
      mapCart,
    );
    return withPresentation(cart);
  }
  await wait(MOCK_LATENCY_MS);
  const cart = getMockCart();
  const index = cart.lines.findIndex((item) => item.skuId === skuId);
  if (index < 0) {
    throw new CommerceApiError("Sản phẩm này không còn trong giỏ hàng.", {
      code: "CART_ITEM_NOT_FOUND",
      status: 404,
    });
  }
  cart.lines.splice(index, 1);
  return cloneCart(cart);
}

export async function mergeGuestCart(): Promise<Cart | null> {
  const token = readGuestCartToken();
  if (!token) return null;
  if (COMMERCE_MODE === "mock") {
    clearGuestCartToken();
    return cloneCart(getMockCart());
  }
  try {
    const cart = await liveCartRequest(
      () =>
        commerceClient.post("/cart/merge", undefined, {
          headers: { "X-Guest-Cart-Token": token },
        }),
      mapCart,
      false,
    );
    clearGuestCartToken();
    return withPresentation(cart);
  } catch (error) {
    if (
      error instanceof CommerceApiError &&
      error.code === "GUEST_CART_TOKEN_INVALID"
    ) {
      clearGuestCartToken();
      return null;
    }
    throw error;
  }
}

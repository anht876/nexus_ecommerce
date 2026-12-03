import { useEffect, useSyncExternalStore } from "react";
import {
  addCartLine,
  CommerceApiError,
  clearGuestCartToken,
  fetchCart,
  mergeGuestCart,
  removeCartLine,
  updateCartLineQuantity,
} from "../api/commerceApi";
import { isPurchasable } from "../commerce/cartMath";
import type { Cart, CartState } from "../types/commerceType";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

let state: CartState = {
  status: "idle",
  cart: null,
  error: "",
  selected: new Set(),
  pending: new Set(),
  notices: {},
};

const listeners = new Set<() => void>();
let loadPromise: Promise<void> | null = null;
let selectionInitialized = false;

function setState(patch: Partial<CartState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function messageOf(error: unknown, fallback: string): string {
  return getFriendlyErrorMessage(error, fallback);
}

function withPending(lineId: string, on: boolean): ReadonlySet<string> {
  const next = new Set(state.pending);
  if (on) next.add(lineId);
  else next.delete(lineId);
  return next;
}

function withNotice(
  lineId: string,
  message: string | null,
): Readonly<Record<string, string>> {
  const next = { ...state.notices };
  if (message) next[lineId] = message;
  else delete next[lineId];
  return next;
}

function applyCart(cart: Cart): void {
  const valid = new Set(
    cart.lines.filter(isPurchasable).map((line) => line.id),
  );
  const selected = selectionInitialized
    ? new Set([...state.selected].filter((id) => valid.has(id)))
    : new Set(valid);
  selectionInitialized = true;
  setState({ status: "ready", cart, selected, error: "" });
}

export function clearCartOnLogout(): void {
  clearGuestCartToken();
  loadPromise = null;
  selectionInitialized = false;
  setState({
    status: "idle",
    cart: null,
    error: "",
    selected: new Set(),
    pending: new Set(),
    notices: {},
  });
}

export function ensureCartLoaded(): void {
  if (state.status === "idle") void reloadCart();
}

export function reloadCart(): Promise<void> {
  if (loadPromise) return loadPromise;
  setState({ status: "loading", error: "" });
  loadPromise = fetchCart()
    .then(applyCart)
    .catch((error: unknown) => {
      setState({
        status: "error",
        error: messageOf(error, "Không thể tải giỏ hàng. Vui lòng thử lại."),
      });
    })
    .finally(() => {
      loadPromise = null;
    });
  return loadPromise;
}

export function setSelected(lineIds: string[], on: boolean): void {
  if (!state.cart) return;
  const purchasable = new Set(
    state.cart.lines.filter(isPurchasable).map((line) => line.id),
  );
  const next = new Set(state.selected);
  for (const id of lineIds) {
    if (!on) next.delete(id);
    else if (purchasable.has(id)) next.add(id);
  }
  setState({ selected: next });
}

export async function addLine(
  skuId: string,
  quantity: number,
): Promise<boolean> {
  try {
    const cart = await addCartLine(skuId, quantity);
    applyCart(cart);
    return true;
  } catch {
    return false;
  }
}

export async function mergeGuestCartIntoUser(): Promise<boolean> {
  try {
    const cart = await mergeGuestCart();
    if (cart) applyCart(cart);
    else await reloadCart();
    return true;
  } catch {
    return false;
  }
}

export async function setQuantity(
  lineId: string,
  quantity: number,
): Promise<boolean> {
  const line = state.cart?.lines.find((item) => item.id === lineId);
  if (!line || state.pending.has(lineId)) return false;
  setState({
    pending: withPending(lineId, true),
    notices: withNotice(lineId, null),
  });
  try {
    const cart = await updateCartLineQuantity(line.skuId, quantity);
    applyCart(cart);
    setState({ pending: withPending(lineId, false) });
    return true;
  } catch (error) {
    let nextCart = state.cart;
    let selected = state.selected;
    if (
      error instanceof CommerceApiError &&
      error.code === "INSUFFICIENT_STOCK" &&
      typeof error.details?.available === "number"
    ) {
      const available = error.details.available;
      nextCart = nextCart && {
        ...nextCart,
        lines: nextCart.lines.map((item) =>
          item.id === lineId ? { ...item, availableStock: available } : item,
        ),
      };
      if (
        nextCart &&
        !isPurchasable(nextCart.lines.find((item) => item.id === lineId)!)
      ) {
        const next = new Set(selected);
        next.delete(lineId);
        selected = next;
      }
    }
    setState({
      cart: nextCart,
      selected,
      pending: withPending(lineId, false),
      notices: withNotice(
        lineId,
        messageOf(error, "Không thể cập nhật số lượng. Vui lòng thử lại."),
      ),
    });
    return false;
  }
}

export async function removeLine(lineId: string): Promise<boolean> {
  const line = state.cart?.lines.find((item) => item.id === lineId);
  if (!line || state.pending.has(lineId)) return false;
  setState({
    pending: withPending(lineId, true),
    notices: withNotice(lineId, null),
  });
  try {
    const cart = await removeCartLine(line.skuId);
    applyCart(cart);
    setState({
      pending: withPending(lineId, false),
      notices: withNotice(lineId, null),
    });
    return true;
  } catch (error) {
    setState({
      pending: withPending(lineId, false),
      notices: withNotice(
        lineId,
        messageOf(error, "Không thể xóa sản phẩm. Vui lòng thử lại."),
      ),
    });
    return false;
  }
}

export function useCartState(): CartState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useCartQuantity(): number {
  useEffect(() => {
    ensureCartLoaded();
  }, []);
  return useSyncExternalStore(
    subscribe,
    () =>
      state.cart?.lines.reduce((total, line) => total + line.quantity, 0) ?? 0,
  );
}

import type { MenuItem } from "./catalog";

export type CartLineLike = MenuItem & {
  quantity: number;
  options?: string[];
  itemNotes?: string;
  isCustom?: boolean;
};

export type AddableCartItem = MenuItem & {
  options?: string[];
  itemNotes?: string;
  isCustom?: boolean;
  quantity?: number;
};

export const MAX_CART_LINE_QUANTITY = 20;

/**
 * Produces a stable, unique key for a cart line combining dish ID,
 * selected add-on/pepper options, and custom item notes.
 */
export function getCartLineKey(item: {
  id: string;
  options?: string[];
  itemNotes?: string;
}): string {
  const normalizedOptions = (item.options ?? [])
    .map((opt) => opt.trim())
    .filter(Boolean)
    .join("|");
  const normalizedNotes = (item.itemNotes ?? "").trim();
  return `${item.id}::${normalizedOptions}::${normalizedNotes}`;
}

/**
 * Adds an item to the cart (or increments its matching variant line up to MAX_CART_LINE_QUANTITY).
 * Enforces the one-kitchen-per-order rule without mutating the input array.
 */
export function addCartItem<T extends CartLineLike>(
  cart: T[],
  item: AddableCartItem,
): { ok: true; nextCart: T[] } | { ok: false; reason: "unavailable" | "different_vendor" } {
  if (!item.available) {
    return { ok: false, reason: "unavailable" };
  }
  if (cart[0] && cart[0].vendor_id !== item.vendor_id) {
    return { ok: false, reason: "different_vendor" };
  }

  const addQty = Math.max(1, Math.min(MAX_CART_LINE_QUANTITY, Math.floor(item.quantity ?? 1)));
  const targetKey = getCartLineKey(item);
  const existingIndex = cart.findIndex((line) => getCartLineKey(line) === targetKey);
  if (existingIndex >= 0) {
    const nextCart = cart.map((line, index) =>
      index === existingIndex
        ? { ...line, quantity: Math.min(MAX_CART_LINE_QUANTITY, line.quantity + addQty) }
        : line,
    );
    return { ok: true, nextCart };
  }

  const newLine = { ...item, quantity: addQty } as T;
  return { ok: true, nextCart: [...cart, newLine] };
}

/**
 * Adjusts quantity for a specific cart line (matched by unique lineKey, or by dish id as fallback).
 * Any line whose quantity drops to 0 or below is removed.
 */
export function changeCartItemQty<T extends CartLineLike>(
  cart: T[],
  lineKeyOrId: string,
  delta: number,
): T[] {
  const hasExactKeyMatch = cart.some((line) => getCartLineKey(line) === lineKeyOrId);
  return cart
    .map((line) => {
      const matched = hasExactKeyMatch
        ? getCartLineKey(line) === lineKeyOrId
        : line.id === lineKeyOrId;
      if (!matched) return line;
      return {
        ...line,
        quantity: Math.min(MAX_CART_LINE_QUANTITY, line.quantity + delta),
      };
    })
    .filter((line) => line.quantity > 0);
}

/**
 * Removes a cart line immediately regardless of its current quantity.
 * Matches by exact lineKey first, falling back to removing all lines for a dish id.
 */
export function removeCartItem<T extends CartLineLike>(cart: T[], lineKeyOrId: string): T[] {
  const hasExactKeyMatch = cart.some((line) => getCartLineKey(line) === lineKeyOrId);
  if (hasExactKeyMatch) {
    return cart.filter((line) => getCartLineKey(line) !== lineKeyOrId);
  }
  return cart.filter((line) => line.id !== lineKeyOrId);
}

/**
 * Returns total quantity in cart for a given menu item ID across all variants.
 */
export function getMenuItemCartQuantity(cart: CartLineLike[], menuItemId: string): number {
  return cart.reduce((sum, line) => (line.id === menuItemId ? sum + line.quantity : sum), 0);
}

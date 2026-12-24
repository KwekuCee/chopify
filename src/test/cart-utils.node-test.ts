import assert from "node:assert/strict";
import test from "node:test";
import type { MenuItem } from "../lib/catalog";
import {
  addCartItem,
  changeCartItemQty,
  getCartLineKey,
  getMenuItemCartQuantity,
  removeCartItem,
  type CartLineLike,
} from "../lib/cart-utils";

const baseDish: MenuItem = {
  id: "dish-banku-1",
  vendor_id: "vendor-1",
  name: "Banku and Okro Stew",
  description: "Freshly prepared",
  category: "Local dishes",
  price_pesewas: 4000,
  available: true,
  image_key: "banku",
};

const otherVendorDish: MenuItem = {
  ...baseDish,
  id: "dish-jollof-2",
  vendor_id: "vendor-2",
  name: "Jollof Rice",
};

test("getCartLineKey distinguishes customized variants of the same dish", () => {
  const normalKey = getCartLineKey({ id: baseDish.id, options: ["Pepper: Normal"] });
  const hotKey = getCartLineKey({ id: baseDish.id, options: ["Pepper: Hot"] });
  const notedKey = getCartLineKey({
    id: baseDish.id,
    options: ["Pepper: Normal"],
    itemNotes: "Extra okro",
  });

  assert.notEqual(normalKey, hotKey);
  assert.notEqual(normalKey, notedKey);
  assert.equal(
    getCartLineKey({ id: baseDish.id, options: ["Pepper: Normal"], itemNotes: "  " }),
    normalKey,
  );
});

test("removeCartItem removes only the targeted customized variant immediately even when quantity > 1", () => {
  let cart: CartLineLike[] = [];
  const res1 = addCartItem(cart, { ...baseDish, options: ["Pepper: Normal"] });
  assert.equal(res1.ok, true);
  if (!res1.ok) return;
  cart = res1.nextCart;

  // Increment Normal variant to qty 3
  const normalKey = getCartLineKey(cart[0]!);
  cart = changeCartItemQty(cart, normalKey, 2);
  assert.equal(cart[0]?.quantity, 3);

  // Add Hot variant of the same dish
  const res2 = addCartItem(cart, { ...baseDish, options: ["Pepper: Hot"] });
  assert.equal(res2.ok, true);
  if (!res2.ok) return;
  cart = res2.nextCart;
  assert.equal(cart.length, 2);
  assert.equal(getMenuItemCartQuantity(cart, baseDish.id), 4);

  // Removing Normal variant in 1 tap removes all 3 of Normal while keeping Hot untouched
  cart = removeCartItem(cart, normalKey);
  assert.equal(cart.length, 1);
  assert.deepEqual(cart[0]?.options, ["Pepper: Hot"]);
  assert.equal(cart[0]?.quantity, 1);
  assert.equal(getMenuItemCartQuantity(cart, baseDish.id), 1);

  // Removing by dish id removes remaining variant cleanly
  cart = removeCartItem(cart, baseDish.id);
  assert.equal(cart.length, 0);
});

test("changeCartItemQty decrements only the targeted variant and removes it at 0", () => {
  const r1 = addCartItem([] as CartLineLike[], { ...baseDish, options: ["Pepper: Normal"] });
  assert.equal(r1.ok, true);
  if (!r1.ok) return;
  const r2 = addCartItem(r1.nextCart, { ...baseDish, options: ["Pepper: Hot"] });
  assert.equal(r2.ok, true);
  if (!r2.ok) return;

  const hotKey = getCartLineKey(r2.nextCart[1]!);
  const afterDecrement = changeCartItemQty(r2.nextCart, hotKey, -1);
  assert.equal(afterDecrement.length, 1);
  assert.deepEqual(afterDecrement[0]?.options, ["Pepper: Normal"]);
});

test("addCartItem enforces single-vendor rule and caps quantity at 20", () => {
  const r1 = addCartItem([] as CartLineLike[], baseDish);
  assert.equal(r1.ok, true);
  if (!r1.ok) return;

  const wrongVendor = addCartItem(r1.nextCart, otherVendorDish);
  assert.deepEqual(wrongVendor, { ok: false, reason: "different_vendor" });

  const maxed = changeCartItemQty(r1.nextCart, getCartLineKey(r1.nextCart[0]!), 50);
  assert.equal(maxed[0]?.quantity, 20);
});

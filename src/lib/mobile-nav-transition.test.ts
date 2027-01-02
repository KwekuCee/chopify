import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getNavPosition,
  getPageSlideKeyframes,
  getSlideDirection,
  MOBILE_PAGE_SLIDE_OFFSET_PX,
} from "./mobile-nav-transition.ts";

test("customer lower nav routes map left-to-right and produce matching slide directions", () => {
  const home = getNavPosition({
    path: "/",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const vendorDetail = getNavPosition({
    path: "/vendors/123",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const orders = getNavPosition({
    path: "/orders",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const history = getNavPosition({
    path: "/history",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const wallet = getNavPosition({
    path: "/wallet",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const checkout = getNavPosition({
    path: "/checkout",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const account = getNavPosition({
    path: "/account",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });

  assert.equal(getSlideDirection(null, home), 0);
  assert.equal(getSlideDirection(home, home), 0);
  assert.equal(getSlideDirection(home, vendorDetail), 1);
  assert.equal(getSlideDirection(vendorDetail, home), -1);
  assert.equal(getSlideDirection(home, orders), 1);
  assert.equal(getSlideDirection(orders, history), 1);
  assert.equal(getSlideDirection(history, wallet), 1);
  assert.equal(getSlideDirection(wallet, account), 1);
  assert.equal(getSlideDirection(orders, checkout), 1);
  assert.equal(getSlideDirection(checkout, account), 1);
  assert.equal(getSlideDirection(account, home), -1);
  assert.equal(getSlideDirection(account, wallet), -1);
  assert.equal(getSlideDirection(checkout, orders), -1);
});

test("portal tabs keep routeKey stable while computing directional slide across tabs", () => {
  const vOrders = getNavPosition({
    path: "/vendor",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const vMenu = getNavPosition({
    path: "/vendor",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "menu",
  });
  const vProfile = getNavPosition({
    path: "/vendor",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "profile",
  });

  assert.equal(vOrders.routeKey, "/vendor");
  assert.equal(vMenu.routeKey, "/vendor");
  assert.notEqual(vOrders.transitionKey, vMenu.transitionKey);
  assert.equal(getSlideDirection(vOrders, vMenu), 1);
  assert.equal(getSlideDirection(vMenu, vProfile), 1);
  assert.equal(getSlideDirection(vProfile, vOrders), -1);

  const cRuns = getNavPosition({
    path: "/courier",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const cWallet = getNavPosition({
    path: "/courier",
    adminTab: "board",
    courierTab: "wallet",
    vendorTab: "orders",
  });
  assert.equal(getSlideDirection(cRuns, cWallet), 1);
  assert.equal(getSlideDirection(cWallet, cRuns), -1);

  const aBoard = getNavPosition({
    path: "/admin",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const aLedger = getNavPosition({
    path: "/admin",
    adminTab: "ledger",
    courierTab: "runs",
    vendorTab: "orders",
  });
  assert.equal(getSlideDirection(aBoard, aLedger), 1);
  assert.equal(getSlideDirection(aLedger, aBoard), -1);
});

test("cross-portal and standalone page transitions return neutral direction", () => {
  const home = getNavPosition({
    path: "/",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const admin = getNavPosition({
    path: "/admin",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });
  const privacy = getNavPosition({
    path: "/privacy",
    adminTab: "board",
    courierTab: "runs",
    vendorTab: "orders",
  });

  assert.equal(getSlideDirection(home, admin), 0);
  assert.equal(getSlideDirection(home, privacy), 0);
  assert.equal(getSlideDirection(privacy, home), 0);
});

test("page slide keyframes use GPU-composited translate3d transforms and opacity only", () => {
  const forward = getPageSlideKeyframes(1);
  assert.equal(forward.length, 2);
  const [forwardStart, forwardEnd] = forward;
  assert.ok(forwardStart);
  assert.ok(forwardEnd);
  assert.equal(forwardStart["transform"], `translate3d(${MOBILE_PAGE_SLIDE_OFFSET_PX}px, 0, 0)`);
  assert.equal(forwardEnd["transform"], "translate3d(0, 0, 0)");

  const backward = getPageSlideKeyframes(-1);
  const [backwardStart] = backward;
  assert.ok(backwardStart);
  assert.equal(backwardStart["transform"], `translate3d(-${MOBILE_PAGE_SLIDE_OFFSET_PX}px, 0, 0)`);

  const neutral = getPageSlideKeyframes(0);
  const [neutralStart] = neutral;
  assert.ok(neutralStart);
  assert.equal(neutralStart["transform"], "translate3d(0, 8px, 0)");
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  PULL_MAX_PX,
  PULL_TRIGGER_PX,
  computePullDistance,
  computePullProgress,
  resolvePullPhase,
  shouldBlockPullToRefresh,
  shouldTriggerRefresh,
} from "./pull-to-refresh";

test("computePullDistance applies rubber-band damping and caps at max", () => {
  assert.equal(computePullDistance(0), 0);
  assert.equal(computePullDistance(-40), 0);
  const mild = computePullDistance(60);
  assert.ok(mild > 0 && mild < 60, `Expected damped distance between 0 and 60, got ${mild}`);
  const extreme = computePullDistance(2000);
  assert.ok(extreme <= PULL_MAX_PX && extreme > PULL_TRIGGER_PX);
});

test("computePullProgress clamps between 0 and 1", () => {
  assert.equal(computePullProgress(-10), 0);
  assert.equal(computePullProgress(0), 0);
  assert.equal(computePullProgress(PULL_TRIGGER_PX / 2), 0.5);
  assert.equal(computePullProgress(PULL_TRIGGER_PX), 1);
  assert.equal(computePullProgress(PULL_MAX_PX * 2), 1);
});

test("shouldTriggerRefresh triggers only at or past threshold", () => {
  assert.equal(shouldTriggerRefresh(PULL_TRIGGER_PX - 0.5), false);
  assert.equal(shouldTriggerRefresh(PULL_TRIGGER_PX), true);
  assert.equal(shouldTriggerRefresh(PULL_MAX_PX), true);
});

test("shouldBlockPullToRefresh blocks scrolled pages, modals, inputs, and nested scrollers", () => {
  const clean = {
    scrollY: 0,
    hasScrollableAncestorAboveTop: false,
    isInteractiveTarget: false,
    isDialogOpen: false,
    isRefreshing: false,
    isMultiTouch: false,
  };
  assert.equal(shouldBlockPullToRefresh(clean), false);
  assert.equal(shouldBlockPullToRefresh({ ...clean, scrollY: 12 }), true);
  assert.equal(shouldBlockPullToRefresh({ ...clean, hasScrollableAncestorAboveTop: true }), true);
  assert.equal(shouldBlockPullToRefresh({ ...clean, isInteractiveTarget: true }), true);
  assert.equal(shouldBlockPullToRefresh({ ...clean, isDialogOpen: true }), true);
  assert.equal(shouldBlockPullToRefresh({ ...clean, isRefreshing: true }), true);
  assert.equal(shouldBlockPullToRefresh({ ...clean, isMultiTouch: true }), true);
});

test("resolvePullPhase returns accurate gesture phases", () => {
  assert.equal(resolvePullPhase(false, 0), "idle");
  assert.equal(resolvePullPhase(false, 30), "pulling");
  assert.equal(resolvePullPhase(false, PULL_TRIGGER_PX), "ready");
  assert.equal(resolvePullPhase(true, 0), "refreshing");
  assert.equal(resolvePullPhase(true, PULL_MAX_PX), "refreshing");
});

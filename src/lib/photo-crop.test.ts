import assert from "node:assert/strict";
import test from "node:test";
import { clampCropOffset, computeBaseCoverScale, computeCropSourceRect } from "./photo-crop.ts";

test("computeCropSourceRect centers square crop on landscape photo at 1x zoom", () => {
  const rect = computeCropSourceRect({
    naturalWidth: 1600,
    naturalHeight: 800,
    viewportSize: 280,
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  });

  assert.equal(Math.round(rect.sw), 800);
  assert.equal(Math.round(rect.sh), 800);
  assert.equal(Math.round(rect.sx), 400);
  assert.equal(Math.round(rect.sy), 0);
});

test("computeCropSourceRect centers square crop on portrait photo at 1x zoom", () => {
  const rect = computeCropSourceRect({
    naturalWidth: 600,
    naturalHeight: 1200,
    viewportSize: 280,
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
  });

  assert.equal(Math.round(rect.sw), 600);
  assert.equal(Math.round(rect.sh), 600);
  assert.equal(Math.round(rect.sx), 0);
  assert.equal(Math.round(rect.sy), 300);
});

test("computeCropSourceRect halves crop area when zoomed to 2x", () => {
  const rect = computeCropSourceRect({
    naturalWidth: 1000,
    naturalHeight: 1000,
    viewportSize: 250,
    zoom: 2,
    offsetX: 0,
    offsetY: 0,
  });

  assert.equal(Math.round(rect.sw), 500);
  assert.equal(Math.round(rect.sh), 500);
  assert.equal(Math.round(rect.sx), 250);
  assert.equal(Math.round(rect.sy), 250);
});

test("clampCropOffset prevents dragging past image edges", () => {
  const clamped = clampCropOffset({
    offsetX: 9999,
    offsetY: -9999,
    naturalWidth: 1200,
    naturalHeight: 600,
    viewportSize: 240,
    zoom: 1,
  });

  // Cover scale is 240/600 = 0.4 -> rendered width = 480, maxOffsetX = (480-240)/2 = 120, maxOffsetY = 0
  assert.equal(Math.round(clamped.offsetX), 120);
  assert.equal(Math.round(clamped.offsetY), 0);

  const rect = computeCropSourceRect({
    naturalWidth: 1200,
    naturalHeight: 600,
    viewportSize: 240,
    zoom: 1,
    offsetX: 9999,
    offsetY: -9999,
  });
  assert.equal(Math.round(rect.sx), 0);
  assert.equal(Math.round(rect.sy), 0);
  assert.ok(rect.sx + rect.sw <= 1200.001);
  assert.ok(rect.sy + rect.sh <= 600.001);
});

test("handles invalid dimensions safely without NaN", () => {
  assert.equal(computeBaseCoverScale(0, 100, 280), 1);
  assert.deepEqual(
    computeCropSourceRect({
      naturalWidth: 0,
      naturalHeight: 0,
      viewportSize: 280,
      zoom: 1.5,
      offsetX: 20,
      offsetY: 20,
    }),
    { sx: 0, sy: 0, sw: 0, sh: 0 },
  );
});

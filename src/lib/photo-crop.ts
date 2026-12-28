export const CROP_MIN_ZOOM = 1;
export const CROP_MAX_ZOOM = 3;

export type CropOffset = {
  offsetX: number;
  offsetY: number;
};

export type CropSourceRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return CROP_MIN_ZOOM;
  return Math.min(CROP_MAX_ZOOM, Math.max(CROP_MIN_ZOOM, zoom));
}

/**
 * Base scale needed so an image completely covers a square viewport of `viewportSize`.
 */
export function computeBaseCoverScale(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): number {
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportSize <= 0) return 1;
  return viewportSize / Math.min(naturalWidth, naturalHeight);
}

/**
 * Clamps pan offsets (in viewport CSS px) so the zoomed image always covers the entire crop square.
 */
export function clampCropOffset(input: {
  offsetX: number;
  offsetY: number;
  naturalWidth: number;
  naturalHeight: number;
  viewportSize: number;
  zoom: number;
}): CropOffset {
  const { naturalWidth, naturalHeight, viewportSize } = input;
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportSize <= 0) {
    return { offsetX: 0, offsetY: 0 };
  }
  const zoom = clampZoom(input.zoom);
  const scale = computeBaseCoverScale(naturalWidth, naturalHeight, viewportSize) * zoom;
  const renderedW = naturalWidth * scale;
  const renderedH = naturalHeight * scale;
  const maxOffsetX = Math.max(0, (renderedW - viewportSize) / 2);
  const maxOffsetY = Math.max(0, (renderedH - viewportSize) / 2);

  const rawX = Number.isFinite(input.offsetX) ? input.offsetX : 0;
  const rawY = Number.isFinite(input.offsetY) ? input.offsetY : 0;

  const offsetX = Math.min(maxOffsetX, Math.max(-maxOffsetX, rawX));
  const offsetY = Math.min(maxOffsetY, Math.max(-maxOffsetY, rawY));

  return {
    offsetX: offsetX === 0 ? 0 : offsetX,
    offsetY: offsetY === 0 ? 0 : offsetY,
  };
}

/**
 * Maps viewport pan & zoom into exact source pixel coordinates for canvas drawImage().
 */
export function computeCropSourceRect(input: {
  naturalWidth: number;
  naturalHeight: number;
  viewportSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): CropSourceRect {
  const { naturalWidth, naturalHeight, viewportSize } = input;
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportSize <= 0) {
    return { sx: 0, sy: 0, sw: 0, sh: 0 };
  }
  const zoom = clampZoom(input.zoom);
  const scale = computeBaseCoverScale(naturalWidth, naturalHeight, viewportSize) * zoom;
  const clamped = clampCropOffset({
    offsetX: input.offsetX,
    offsetY: input.offsetY,
    naturalWidth,
    naturalHeight,
    viewportSize,
    zoom,
  });

  const sw = Math.min(naturalWidth, viewportSize / scale);
  const sh = Math.min(naturalHeight, viewportSize / scale);
  const centerX = naturalWidth / 2 - clamped.offsetX / scale;
  const centerY = naturalHeight / 2 - clamped.offsetY / scale;

  const sx = Math.min(Math.max(0, centerX - sw / 2), Math.max(0, naturalWidth - sw));
  const sy = Math.min(Math.max(0, centerY - sh / 2), Math.max(0, naturalHeight - sh));

  return { sx, sy, sw, sh };
}

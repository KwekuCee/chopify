import { useEffect, useRef, useState } from "react";
import { Check, Crop, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import {
  clampCropOffset,
  clampZoom,
  computeBaseCoverScale,
  computeCropSourceRect,
  CROP_MAX_ZOOM,
  CROP_MIN_ZOOM,
} from "@/lib/photo-crop";

const CROP_VIEWPORT_SIZE = 264;
const CROP_OUTPUT_SIZE = 480;

type ProfilePhotoCropDialogProps = {
  file: File | null;
  uploading?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
};

export function ProfilePhotoCropDialog({
  file,
  uploading = false,
  onCancel,
  onConfirm,
}: ProfilePhotoCropDialogProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ offsetX: 0, offsetY: 0 });
  const [exporting, setExporting] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    if (!file) {
      setObjectUrl(null);
      setNaturalSize(null);
      setZoom(1);
      setOffset({ offsetX: 0, offsetY: 0 });
      return;
    }
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    setNaturalSize(null);
    setZoom(1);
    setOffset({ offsetX: 0, offsetY: 0 });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!file || !objectUrl) return null;

  const naturalWidth = naturalSize?.width ?? 0;
  const naturalHeight = naturalSize?.height ?? 0;
  const baseScale = computeBaseCoverScale(naturalWidth, naturalHeight, CROP_VIEWPORT_SIZE);
  const totalScale = baseScale * zoom;
  const renderedWidth = naturalWidth * totalScale;
  const renderedHeight = naturalHeight * totalScale;

  const updateZoom = (nextZoomRaw: number) => {
    const nextZoom = clampZoom(nextZoomRaw);
    setZoom(nextZoom);
    if (naturalWidth > 0 && naturalHeight > 0) {
      setOffset((prev) =>
        clampCropOffset({
          offsetX: prev.offsetX,
          offsetY: prev.offsetY,
          naturalWidth,
          naturalHeight,
          viewportSize: CROP_VIEWPORT_SIZE,
          zoom: nextZoom,
        }),
      );
    }
  };

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img || naturalWidth <= 0 || naturalHeight <= 0) return;

    setExporting(true);
    try {
      const { sx, sy, sw, sh } = computeCropSourceRect({
        naturalWidth,
        naturalHeight,
        viewportSize: CROP_VIEWPORT_SIZE,
        zoom,
        offsetX: offset.offsetX,
        offsetY: offset.offsetY,
      });

      const canvas = document.createElement("canvas");
      canvas.width = CROP_OUTPUT_SIZE;
      canvas.height = CROP_OUTPUT_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas rendering is unavailable.");

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, CROP_OUTPUT_SIZE, CROP_OUTPUT_SIZE);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(
          (webpBlob) => {
            if (webpBlob) {
              resolve(webpBlob);
            } else {
              canvas.toBlob((jpegBlob) => resolve(jpegBlob), "image/jpeg", 0.88);
            }
          },
          "image/webp",
          0.84,
        );
      });
      if (!blob) throw new Error("Could not export cropped photo.");

      const stem = file.name.replace(/\.[^.]+$/, "").trim() || "profile-photo";
      const ext = blob.type === "image/webp" ? "webp" : "jpg";
      const croppedFile = new File([blob], `${stem}-cropped.${ext}`, {
        type: blob.type || "image/webp",
      });
      await onConfirm(croppedFile);
    } finally {
      setExporting(false);
    }
  };

  const busy = exporting || uploading;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crop-photo-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3
            id="crop-photo-title"
            className="flex items-center gap-2 text-base font-bold text-foreground"
          >
            <Crop size={17} className="text-primary" />
            Crop profile photo
          </h3>
          <button
            type="button"
            aria-label="Cancel photo crop"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={18} />
          </button>
        </div>

        <p className="text-xs text-muted-foreground">
          Drag to center your photo and adjust zoom before saving.
        </p>

        <div className="flex justify-center">
          <div
            className="relative overflow-hidden rounded-2xl border border-border bg-neutral-900 select-none touch-none cursor-grab active:cursor-grabbing"
            style={{ width: CROP_VIEWPORT_SIZE, height: CROP_VIEWPORT_SIZE }}
            onPointerDown={(e) => {
              if (naturalWidth <= 0 || busy) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                originX: offset.offsetX,
                originY: offset.offsetY,
              };
            }}
            onPointerMove={(e) => {
              const drag = dragRef.current;
              if (!drag || drag.pointerId !== e.pointerId) return;
              const nextOffset = clampCropOffset({
                offsetX: drag.originX + (e.clientX - drag.startX),
                offsetY: drag.originY + (e.clientY - drag.startY),
                naturalWidth,
                naturalHeight,
                viewportSize: CROP_VIEWPORT_SIZE,
                zoom,
              });
              setOffset(nextOffset);
            }}
            onPointerUp={(e) => {
              if (dragRef.current?.pointerId === e.pointerId) {
                dragRef.current = null;
              }
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
          >
            <img
              ref={imgRef}
              src={objectUrl}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                const target = e.currentTarget;
                setNaturalSize({
                  width: target.naturalWidth,
                  height: target.naturalHeight,
                });
              }}
              className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
              style={
                renderedWidth > 0 && renderedHeight > 0
                  ? {
                      width: renderedWidth,
                      height: renderedHeight,
                      transform: `translate(-50%, -50%) translate(${offset.offsetX}px, ${offset.offsetY}px)`,
                    }
                  : { opacity: 0 }
              }
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/85"
              style={{ boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)" }}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="crop-zoom-slider" className="text-xs font-semibold text-foreground">
              Zoom ({zoom.toFixed(1)}×)
            </label>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
              disabled={busy}
              onClick={() => {
                setZoom(1);
                setOffset({ offsetX: 0, offsetY: 0 });
              }}
            >
              <RotateCcw size={12} />
              Reset
            </button>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              aria-label="Zoom out"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              disabled={busy || zoom <= CROP_MIN_ZOOM}
              onClick={() => updateZoom(zoom - 0.2)}
            >
              <ZoomOut size={15} />
            </button>
            <input
              id="crop-zoom-slider"
              type="range"
              min={CROP_MIN_ZOOM}
              max={CROP_MAX_ZOOM}
              step={0.05}
              value={zoom}
              disabled={busy}
              onChange={(e) => updateZoom(Number(e.target.value))}
              className="h-2 flex-1 accent-[var(--primary)] cursor-pointer"
            />
            <button
              type="button"
              aria-label="Zoom in"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              disabled={busy || zoom >= CROP_MAX_ZOOM}
              onClick={() => updateZoom(zoom + 0.2)}
            >
              <ZoomIn size={15} />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            className="outline-button min-h-[42px]"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="primary-button min-h-[42px]"
            disabled={busy || !naturalSize}
            onClick={() => void handleConfirm()}
          >
            <Check size={16} />
            {busy ? "Saving photo..." : "Crop & save"}
          </button>
        </div>
      </div>
    </div>
  );
}

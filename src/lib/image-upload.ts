const MAX_CLIENT_SOURCE_BYTES = 10 * 1024 * 1024; // 10 MB pre-compression camera photo

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read selected image."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read selected image."));
    reader.readAsDataURL(file);
  });
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image."));
    };
    img.src = url;
  });
}

function toWebpFileName(originalName: string): string {
  const stem = originalName.replace(/\.[^.]+$/, "").trim() || "photo";
  return `${stem}.webp`;
}

export type PreparedImageUpload = {
  fileName: string;
  contentType: string;
  base64Data: string;
};

/**
 * Downscales and encodes selected photos to lightweight WebP on the client so
 * low-data uploads succeed quickly, while still keeping a raw base64 fallback
 * so the server guarantees WebP output via sharp.
 */
export async function prepareLowDataWebpUpload(
  file: File,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<PreparedImageUpload> {
  if (file.size === 0 || file.size > MAX_CLIENT_SOURCE_BYTES) {
    throw new Error("Photo must be under 10 MB.");
  }

  const maxDimension = options.maxDimension ?? 960;
  const quality = options.quality ?? 0.78;
  const fallbackMime = file.type || "image/jpeg";

  if (typeof document !== "undefined") {
    try {
      const img = await loadImageFromFile(file);
      const srcWidth = img.naturalWidth || img.width;
      const srcHeight = img.naturalHeight || img.height;
      if (srcWidth > 0 && srcHeight > 0) {
        const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
        const targetWidth = Math.max(1, Math.round(srcWidth * scale));
        const targetHeight = Math.max(1, Math.round(srcHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          const webpDataUrl = canvas.toDataURL("image/webp", quality);
          if (webpDataUrl.startsWith("data:image/webp;base64,")) {
            return {
              fileName: toWebpFileName(file.name),
              contentType: "image/webp",
              base64Data: webpDataUrl,
            };
          }
        }
      }
    } catch {
      // Fall through to raw DataURL read; server-side sharp will convert to WebP.
    }
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  return {
    fileName: file.name,
    contentType: fallbackMime,
    base64Data: rawDataUrl,
  };
}

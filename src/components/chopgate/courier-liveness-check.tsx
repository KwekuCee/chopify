import { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  Upload,
  VideoOff,
} from "lucide-react";
import type { AccountProfile } from "@/lib/auth-types";
import type { CourierLivenessStatus } from "@/lib/ops-types";
import { uploadCourierVerificationMediaFn } from "@/lib/ops.functions";
import { toast } from "sonner";

const LIVENESS_PROMPTS = [
  "Hold your Ghana Card beside your chin and look directly at the camera",
  "Smile clearly with your Ghana Card held beside your right cheek",
  "Hold up 2 fingers beside your Ghana Card and face the camera",
];

async function compressImageFileToJpeg(file: File): Promise<{
  base64Data: string;
  contentType: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read selected image."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Selected file is not a valid image."));
    el.src = dataUrl;
  });

  const maxSide = 960;
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { base64Data: dataUrl, contentType: file.type || "image/jpeg" };
  }
  ctx.drawImage(img, 0, 0, width, height);
  return {
    base64Data: canvas.toDataURL("image/jpeg", 0.82),
    contentType: "image/jpeg",
  };
}

export function CourierLivenessCheck({
  ghanaCardId,
  livenessStatus,
  ghanaCardPhotoUrl,
  livenessSelfieUrl,
  livenessChallenge,
  livenessCapturedAt,
  onMediaSaved,
}: {
  ghanaCardId: string;
  livenessStatus: CourierLivenessStatus;
  ghanaCardPhotoUrl?: string | undefined;
  livenessSelfieUrl?: string | undefined;
  livenessChallenge?: string | undefined;
  livenessCapturedAt?: string | undefined;
  onMediaSaved: (account: AccountProfile | null) => void;
}) {
  const [promptIndex, setPromptIndex] = useState(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploadingKind, setUploadingKind] = useState<"ghana_card" | "liveness_selfie" | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cardInputRef = useRef<HTMLInputElement | null>(null);
  const selfieInputRef = useRef<HTMLInputElement | null>(null);

  const activePrompt = LIVENESS_PROMPTS[promptIndex % LIVENESS_PROMPTS.length]!;
  const validCardFormat = /^GHA-\d{9}-\d$/i.test(ghanaCardId.trim());

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Live camera preview is unavailable in this browser. Use the mobile camera / photo upload button below.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        "Camera permission was blocked or no webcam was found. Use the mobile selfie upload fallback below.",
      );
      setCameraActive(false);
    }
  };

  const uploadMedia = async (
    kind: "ghana_card" | "liveness_selfie",
    fileName: string,
    contentType: string,
    base64Data: string,
    challenge?: string,
  ) => {
    setUploadingKind(kind);
    try {
      const res = await uploadCourierVerificationMediaFn({
        data: {
          kind,
          fileName,
          contentType,
          base64Data,
          ...(challenge ? { challenge } : {}),
        },
      });
      onMediaSaved(res.account);
      toast.success(
        kind === "ghana_card"
          ? "Ghana Card photo saved."
          : "Live Liveness selfie captured & submitted for Admin check.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload verification photo.");
    } finally {
      setUploadingKind(null);
    }
  };

  const captureFromWebcam = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      toast.error("Camera feed is still warming up. Try again in a second.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    stopCamera();
    await uploadMedia(
      "liveness_selfie",
      `liveness-${Date.now()}.jpg`,
      "image/jpeg",
      dataUrl,
      activePrompt,
    );
  };

  const handleFilePicked = async (
    kind: "ghana_card" | "liveness_selfie",
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressImageFileToJpeg(file);
      await uploadMedia(
        kind,
        file.name,
        compressed.contentType,
        compressed.base64Data,
        kind === "liveness_selfie" ? activePrompt : undefined,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not process image.");
    }
  };

  return (
    <div className="mt-5 rounded-xl border border-border bg-background p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong className="text-sm flex items-center gap-1.5">
            <ShieldCheck size={16} className="text-primary" />
            Live Liveness + Ghana Card Identity Check
          </strong>
          <p className="small muted mt-0.5">
            Upload your Ghana Card photo and complete the live selfie challenge so Admin can match
            your face against your national ID before approval.
          </p>
        </div>
        <span className="status-pill">
          {livenessStatus === "verified"
            ? "BIOMETRIC VERIFIED"
            : livenessStatus === "submitted"
              ? "SUBMITTED FOR REVIEW"
              : livenessStatus === "rejected"
                ? "RECAPTURE REQUIRED"
                : "ACTION REQUIRED"}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium ${
            validCardFormat
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : "bg-amber-50 text-amber-800 border border-amber-200"
          }`}
        >
          <CreditCard size={13} />
          {validCardFormat
            ? `Valid ID format: ${ghanaCardId.toUpperCase()}`
            : "Enter Ghana Card ID above in format GHA-XXXXXXXXX-X"}
        </span>
        {livenessCapturedAt && (
          <span className="muted">
            Selfie captured {new Date(livenessCapturedAt).toLocaleString("en-GB")}
          </span>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Step 1: Ghana Card Front Photo */}
        <div className="rounded-lg border border-border bg-card p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-xs">1. Ghana Card Front Photo</strong>
            {ghanaCardPhotoUrl && (
              <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1">
                <CheckCircle2 size={13} /> Uploaded
              </span>
            )}
          </div>
          {ghanaCardPhotoUrl ? (
            <img
              src={ghanaCardPhotoUrl}
              alt="Courier Ghana Card upload"
              className="h-40 w-full rounded-lg object-cover border border-border"
            />
          ) : (
            <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 p-3 text-center text-xs muted">
              Capture a clear, well-lit photo of the front of your Ghana Card.
            </div>
          )}
          <input
            ref={cardInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleFilePicked("ghana_card", e)}
          />
          <button
            type="button"
            className="outline-button w-full"
            disabled={uploadingKind === "ghana_card"}
            onClick={() => cardInputRef.current?.click()}
          >
            <Upload size={14} />
            {uploadingKind === "ghana_card"
              ? "Uploading Ghana Card..."
              : ghanaCardPhotoUrl
                ? "Replace Ghana Card photo"
                : "Upload / Snap Ghana Card"}
          </button>
        </div>

        {/* Step 2: Live Liveness Selfie */}
        <div className="rounded-lg border border-border bg-card p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-xs">2. Live Liveness Selfie Challenge</strong>
            {livenessSelfieUrl && (
              <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1">
                <CheckCircle2 size={13} /> Captured
              </span>
            )}
          </div>

          <div className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-primary">Prompt:</strong>
              <button
                type="button"
                className="text-button py-0 text-xs inline-flex items-center gap-1"
                onClick={() => setPromptIndex((i) => (i + 1) % LIVENESS_PROMPTS.length)}
              >
                <RefreshCw size={11} /> New prompt
              </button>
            </div>
            <p className="mt-1 font-medium text-foreground">{livenessChallenge || activePrompt}</p>
          </div>

          {cameraActive ? (
            <div className="relative overflow-hidden rounded-lg border border-primary bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-44 w-full object-cover"
              />
              <div className="pointer-events-none absolute inset-0 border-2 border-dashed border-white/50 m-4 rounded-xl" />
            </div>
          ) : livenessSelfieUrl ? (
            <img
              src={livenessSelfieUrl}
              alt="Courier live liveness selfie"
              className="h-40 w-full rounded-lg object-cover border border-border"
            />
          ) : (
            <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 p-3 text-center text-xs muted">
              Start your camera to perform the live liveness prompt while holding your Ghana Card.
            </div>
          )}

          {cameraError && <p className="text-xs text-amber-700">{cameraError}</p>}

          <input
            ref={selfieInputRef}
            type="file"
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={(e) => void handleFilePicked("liveness_selfie", e)}
          />

          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <button
                type="button"
                className="primary-button flex-1"
                disabled={uploadingKind === "liveness_selfie"}
                onClick={() => void startLiveCamera()}
              >
                <Camera size={14} /> Start Live Camera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="primary-button flex-1"
                  disabled={uploadingKind === "liveness_selfie"}
                  onClick={() => void captureFromWebcam()}
                >
                  <Camera size={14} />
                  {uploadingKind === "liveness_selfie" ? "Saving..." : "Capture Selfie"}
                </button>
                <button type="button" className="outline-button" onClick={stopCamera}>
                  <VideoOff size={14} /> Stop
                </button>
              </>
            )}
            <button
              type="button"
              className="outline-button"
              disabled={uploadingKind === "liveness_selfie"}
              onClick={() => selfieInputRef.current?.click()}
            >
              <Upload size={14} /> Mobile camera / Upload
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

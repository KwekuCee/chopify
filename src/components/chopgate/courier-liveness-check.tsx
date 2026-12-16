import { useState } from "react";
import { CheckCircle2, LoaderCircle, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { submitCourierIdentityVerificationFn } from "@/lib/ops.functions";
import type { CourierLivenessStatus } from "@/lib/ops-types";

export function CourierLivenessCheck({
  livenessStatus,
  onSubmitted,
}: {
  livenessStatus: CourierLivenessStatus;
  onSubmitted: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const submitForReview = async () => {
    setSubmitting(true);
    try {
      await submitCourierIdentityVerificationFn({ data: {} });
      onSubmitted();
      toast.success("Manual identity check requested. An admin will arrange a live verification.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not request identity review.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mt-5 space-y-3 rounded-xl border border-border bg-background p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="flex items-center gap-1.5 text-sm">
          <ShieldCheck size={16} className="text-primary" />
          In-person or live-video identity check
        </strong>
        <span className="status-pill">
          {livenessStatus === "verified"
            ? "VERIFIED"
            : livenessStatus === "submitted"
              ? "REVIEW REQUESTED"
              : livenessStatus === "rejected"
                ? "REVIEW AGAIN"
                : "ACTION REQUIRED"}
        </span>
      </div>
      <p className="small muted">
        An admin will meet you or arrange a brief live video call. Be ready to show your physical
        Ghana Card beside your face and complete a live prompt such as blinking, turning your head,
        or holding a handwritten code. Do not upload your card or a selfie here; the app stores only
        the verification outcome.
      </p>
      {livenessStatus === "verified" ? (
        <p className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
          <CheckCircle2 size={16} /> Your identity check is complete.
        </p>
      ) : (
        <button
          type="button"
          className="outline-button"
          disabled={submitting || livenessStatus === "submitted"}
          onClick={() => void submitForReview()}
        >
          {submitting && <LoaderCircle size={14} className="animate-spin" />}
          {submitting
            ? "Requesting review..."
            : livenessStatus === "submitted"
              ? "Manual review requested"
              : "Request manual identity check"}
        </button>
      )}
    </section>
  );
}

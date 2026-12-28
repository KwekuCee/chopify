import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";
import { requestGoogleEmailOtpFn, verifyGoogleEmailOtpFn } from "@/lib/auth.functions";
import { useChopGate } from "./provider";

export function GoogleEmailOtpPanel() {
  const { pendingGoogleOtp, setPendingGoogleOtp, cancelPendingGoogleOtp, applyAuthSession } =
    useChopGate();
  const navigate = useNavigate();
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [busy, setBusy] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(30);
  const [errorText, setErrorText] = useState<string | null>(null);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const challengeKey = pendingGoogleOtp ? `${pendingGoogleOtp.role}:${pendingGoogleOtp.email}` : "";

  useEffect(() => {
    if (!challengeKey) return;
    setOtp(["", "", "", "", "", ""]);
    setErrorText(null);
    setResendSeconds(30);
    const frame = window.requestAnimationFrame(() => {
      inputRefs.current[0]?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [challengeKey]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  if (!pendingGoogleOtp) return null;

  const focusIndex = (idx: number) => {
    const target = inputRefs.current[Math.max(0, Math.min(5, idx))];
    if (target) {
      target.focus();
      target.select();
    }
  };

  const applyDigits = (startIndex: number, raw: string) => {
    const clean = raw.replace(/\D/g, "");
    if (!clean) return;
    const start = clean.length >= 6 ? 0 : startIndex;
    const chars = clean.slice(0, 6 - start).split("");
    setOtp((curr) => {
      const next = [...curr];
      chars.forEach((ch, offset) => {
        if (start + offset < 6) next[start + offset] = ch;
      });
      return next;
    });
    const nextIdx = Math.min(5, start + chars.length);
    window.requestAnimationFrame(() => inputRefs.current[nextIdx]?.focus());
  };

  const handleDigitChange = (index: number, value: string) => {
    const digits = value.replace(/\D/g, "");
    if (!digits) {
      setOtp((curr) => curr.map((d, i) => (i === index ? "" : d)));
      return;
    }
    if (digits.length > 1) {
      applyDigits(index, digits);
      return;
    }
    setOtp((curr) => curr.map((d, i) => (i === index ? digits : d)));
    if (index < 5) {
      window.requestAnimationFrame(() => focusIndex(index + 1));
    }
  };

  const handleVerify = async () => {
    const code = otp.join("");
    if (code.length !== 6) return;
    setBusy(true);
    setErrorText(null);
    try {
      const session = await verifyGoogleEmailOtpFn({
        data: {
          role: pendingGoogleOtp.role,
          accessToken: pendingGoogleOtp.accessToken,
          code,
        },
      });
      applyAuthSession(session);
      const missingPhone = !session.account?.phone;
      toast.success(
        missingPhone
          ? "Google email verified! Add your phone number in Account Settings."
          : "Google email verified. Welcome back to Chopify!",
      );
      if (session.role === "vendor") {
        void navigate({ to: "/vendor" });
      } else if (session.role === "courier") {
        void navigate({ to: "/courier" });
      } else if (missingPhone) {
        void navigate({ to: "/account" });
      } else {
        void navigate({ to: "/" });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not verify email code.";
      setErrorText(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      const res = await requestGoogleEmailOtpFn({
        data: {
          role: pendingGoogleOtp.role,
          accessToken: pendingGoogleOtp.accessToken,
        },
      });
      setPendingGoogleOtp({
        ...pendingGoogleOtp,
        delivery: res.delivery,
        ...(res.previewCode ? { previewCode: res.previewCode } : {}),
      });
      setOtp(["", "", "", "", "", ""]);
      setResendSeconds(30);
      toast.success(
        res.delivery === "preview" && res.previewCode
          ? `New preview email code: ${res.previewCode}`
          : `New verification code sent to ${res.email}.`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not resend verification code.";
      setErrorText(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void handleVerify();
      }}
    >
      <div className="rounded-xl border border-border bg-secondary/45 p-3 text-center space-y-1">
        <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MailCheck size={16} />
        </div>
        <strong className="block text-[13px] font-bold text-foreground">
          Verify your Google email
        </strong>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          We sent a 6-digit verification code to{" "}
          <span className="font-semibold text-foreground">{pendingGoogleOtp.email}</span>.
        </p>
        {pendingGoogleOtp.delivery === "preview" && pendingGoogleOtp.previewCode && (
          <p className="text-[11px] text-primary font-semibold">
            Preview code (Resend key not set): {pendingGoogleOtp.previewCode}
          </p>
        )}
      </div>

      {errorText && (
        <div className="preview-alert my-0" role="alert">
          <strong>Verification issue</strong>
          <p>{errorText}</p>
        </div>
      )}

      <div>
        <label className="auth-phone-label" htmlFor="google-otp-0">
          6-digit email verification code
        </label>
        <div className="otp-grid mt-1.5">
          {otp.map((digit, index) => (
            <input
              key={index}
              id={`google-otp-${index}`}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              aria-label={`Email OTP digit ${index + 1}`}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              value={digit}
              onFocus={(e) => e.target.select()}
              onChange={(e) => handleDigitChange(index, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !otp[index] && index > 0) {
                  e.preventDefault();
                  setOtp((curr) => curr.map((d, i) => (i === index - 1 ? "" : d)));
                  window.requestAnimationFrame(() => focusIndex(index - 1));
                } else if (e.key === "ArrowLeft" && index > 0) {
                  e.preventDefault();
                  focusIndex(index - 1);
                } else if (e.key === "ArrowRight" && index < 5) {
                  e.preventDefault();
                  focusIndex(index + 1);
                }
              }}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
                if (!pasted) return;
                e.preventDefault();
                applyDigits(pasted.length >= 6 ? 0 : index, pasted);
              }}
            />
          ))}
        </div>
      </div>

      <button type="submit" className="primary-button" disabled={busy || otp.join("").length !== 6}>
        {busy ? "Verifying..." : "Verify & continue"}
      </button>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        {resendSeconds > 0 ? (
          <span className="text-muted-foreground">Resend code in {resendSeconds}s</span>
        ) : (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => void handleResend()}
          >
            Resend email code
          </button>
        )}
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => void cancelPendingGoogleOtp()}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

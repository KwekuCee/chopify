import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Mail, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { BRAND_NAME, pageHead } from "@/lib/catalog";
import {
  completePasswordResetFn,
  requestPasswordResetFn,
  verifyPasswordResetTokenFn,
} from "@/lib/auth.functions";
import { validateNewPasswordInput } from "@/lib/account-sync";
import { reportAndFormatError } from "@/lib/user-errors";
import { BrandLogo } from "@/components/chopgate/brand-logo";
import { PasswordInput } from "@/components/chopgate/password-input";
import { useChopGate, type UserPortalRole } from "@/components/chopgate/provider";

type ResetPasswordSearch = {
  token?: string;
};

export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>): ResetPasswordSearch => {
    const raw = typeof search["token"] === "string" ? search["token"].trim() : "";
    return raw ? { token: raw } : {};
  },
  head: () =>
    pageHead(
      "Reset Password",
      `Choose a new password for your ${BRAND_NAME} account.`,
      undefined,
      "/reset-password",
      { noindex: true },
    ),
  component: ResetPasswordPage,
});

type TokenStatus =
  | { state: "idle" }
  | { state: "checking" }
  | {
      state: "valid";
      maskedEmail: string;
      fullName: string;
      role: UserPortalRole;
      expiresAt: string;
    }
  | { state: "invalid"; message: string }
  | { state: "completed"; role: UserPortalRole };

function roleDestination(role: UserPortalRole): "/account" | "/vendor" | "/courier" {
  if (role === "vendor") return "/vendor";
  if (role === "courier") return "/courier";
  return "/account";
}

function roleLabel(role: UserPortalRole): string {
  if (role === "vendor") return "Vendor";
  if (role === "courier") return "Courier";
  return "Customer";
}

function ResetPasswordPage() {
  const { token = "" } = Route.useSearch();
  const navigate = useNavigate();
  const { applyAuthSession } = useChopGate();

  const [status, setStatus] = useState<TokenStatus>(() =>
    token ? { state: "checking" } : { state: "idle" },
  );
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Request-a-new-link state (used when no token or expired/invalid token)
  const [requestIdentifier, setRequestIdentifier] = useState("");
  const [requestRole, setRequestRole] = useState<UserPortalRole>("customer");
  const [sendingLink, setSendingLink] = useState(false);
  const [requestSent, setRequestSent] = useState<{
    message: string;
    previewResetUrl?: string;
  } | null>(null);

  const completedRef = useRef(false);

  useEffect(() => {
    let active = true;
    const trimmed = token.trim();
    if (!trimmed) {
      if (!completedRef.current) {
        setStatus({ state: "idle" });
      }
      return undefined;
    }
    completedRef.current = false;

    setStatus({ state: "checking" });
    setFormError(null);

    void verifyPasswordResetTokenFn({ data: { token: trimmed } })
      .then((res) => {
        if (!active) return;
        if (res.valid) {
          setStatus({
            state: "valid",
            maskedEmail: res.maskedEmail,
            fullName: res.fullName,
            role: res.role,
            expiresAt: res.expiresAt,
          });
        } else {
          setStatus({ state: "invalid", message: res.message });
        }
      })
      .catch((error) => {
        if (!active) return;
        setStatus({
          state: "invalid",
          message: reportAndFormatError(
            "reset-password.verify-token",
            error,
            "We couldn't verify this password reset link. Request a fresh link below.",
            "auth",
          ),
        });
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || status.state !== "valid") return;

    const check = validateNewPasswordInput({
      newPassword,
      confirmPassword,
      requireCurrentPassword: false,
    });
    if (!check.ok) {
      setFormError(check.message);
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const session = await completePasswordResetFn({
        data: {
          token: token.trim(),
          newPassword,
          confirmPassword,
        },
      });
      if (!session.account)
        throw new Error("Your account could not be loaded. Please sign in again.");
      applyAuthSession(session);
      completedRef.current = true;
      setNewPassword("");
      setConfirmPassword("");
      setStatus({ state: "completed", role: session.account.role });
      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/reset-password");
      }
      toast.success("Password updated. Your old password has been replaced.");
    } catch (error) {
      const msg = reportAndFormatError(
        "reset-password.complete",
        error,
        "We couldn't update your password with this link. Request a fresh link and try again.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingLink) return;
    const clean = requestIdentifier.trim();
    if (clean.length < 4) {
      setFormError("Enter the email address or Ghana phone number on your account.");
      return;
    }
    setFormError(null);
    setSendingLink(true);
    try {
      const res = await requestPasswordResetFn({
        data: {
          identifier: clean,
          role: requestRole,
        },
      });
      setRequestSent({
        message: res.message,
        ...(res.previewResetUrl ? { previewResetUrl: res.previewResetUrl } : {}),
      });
      toast.success("Check your email for your password reset link.");
    } catch (error) {
      const msg = reportAndFormatError(
        "reset-password.request-link",
        error,
        "We couldn't send a reset link right now. Please try again in a moment.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSendingLink(false);
    }
  };

  const previewToken = requestSent?.previewResetUrl
    ? (() => {
        try {
          return new URL(requestSent.previewResetUrl).searchParams.get("token") ?? "";
        } catch {
          return "";
        }
      })()
    : "";

  return (
    <div className="mx-auto flex min-h-[72vh] w-full max-w-[460px] flex-col justify-center px-4 py-8">
      <div className="mb-5 flex flex-col items-center text-center">
        <Link to="/" aria-label={`${BRAND_NAME} home`}>
          <BrandLogo className="h-9 w-auto object-contain" />
        </Link>
      </div>

      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-sm">
        {status.state === "checking" && (
          <div className="py-8 text-center space-y-3">
            <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            <p className="text-sm font-medium text-muted-foreground">Verifying your reset link…</p>
          </div>
        )}

        {status.state === "valid" && (
          <form className="space-y-4" onSubmit={handleCompleteReset}>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound size={18} className="text-primary shrink-0" />
                <h1 className="text-lg font-bold tracking-tight text-foreground m-0">
                  Set a new password
                </h1>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Resetting {roleLabel(status.role).toLowerCase()} account for{" "}
                <strong className="text-foreground">{status.fullName}</strong> ({status.maskedEmail}
                ). Once saved, your old password is automatically replaced and other devices are
                signed out.
              </p>
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="reset-new-password">
                New password
              </label>
              <PasswordInput
                id="reset-new-password"
                wrapperClassName="mt-1.5"
                className="auth-text-input"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (formError) setFormError(null);
                }}
              />
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="reset-confirm-password">
                Confirm new password
              </label>
              <PasswordInput
                id="reset-confirm-password"
                wrapperClassName="mt-1.5"
                className="auth-text-input"
                autoComplete="new-password"
                placeholder="Repeat your new password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (formError) setFormError(null);
                }}
              />
            </div>

            {formError && (
              <p className="cg-field-error" role="alert">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="primary-button w-full min-h-[44px]"
              disabled={submitting || newPassword.length < 8 || confirmPassword.length < 8}
            >
              {submitting ? "Updating password..." : "Save new password"}
            </button>
          </form>
        )}

        {status.state === "completed" && (
          <div className="space-y-4 text-center py-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 size={24} />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold tracking-tight text-foreground m-0">
                Password updated
              </h1>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Your new password is active and your old password has been replaced. You are now
                signed in on this device.
              </p>
            </div>
            <button
              type="button"
              className="primary-button w-full min-h-[44px]"
              onClick={() => void navigate({ to: roleDestination(status.role) })}
            >
              Continue to {BRAND_NAME}
              <ArrowRight size={16} />
            </button>
          </div>
        )}

        {(status.state === "idle" || status.state === "invalid") && (
          <form className="space-y-4" onSubmit={handleRequestResetLink}>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {status.state === "invalid" ? (
                  <ShieldAlert size={18} className="text-primary shrink-0" />
                ) : (
                  <Mail size={18} className="text-primary shrink-0" />
                )}
                <h1 className="text-lg font-bold tracking-tight text-foreground m-0">
                  Reset your password
                </h1>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {status.state === "invalid"
                  ? status.message
                  : "Enter your registered email address or Ghana phone number. We will email a secure reset link that opens directly on chopify.shop."}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Account type">
              {(["customer", "vendor", "courier"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={requestRole === r}
                  onClick={() => setRequestRole(r)}
                  className={`min-h-[38px] rounded-lg border px-2 text-xs font-semibold transition-colors ${
                    requestRole === r
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {roleLabel(r)}
                </button>
              ))}
            </div>

            <div>
              <label className="auth-phone-label" htmlFor="reset-request-identifier">
                Email address or phone number
              </label>
              <input
                id="reset-request-identifier"
                className="auth-text-input mt-1.5"
                type="text"
                autoComplete="username"
                placeholder="you@example.com or 024 123 4567"
                value={requestIdentifier}
                onChange={(e) => {
                  setRequestIdentifier(e.target.value);
                  if (formError) setFormError(null);
                }}
              />
            </div>

            {formError && (
              <p className="cg-field-error" role="alert">
                {formError}
              </p>
            )}

            <button
              type="submit"
              className="primary-button w-full min-h-[44px]"
              disabled={sendingLink || requestIdentifier.trim().length < 4}
            >
              <Mail size={15} />
              {sendingLink ? "Sending reset link..." : "Email password reset link"}
            </button>

            {requestSent && (
              <div
                className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-2"
                role="status"
              >
                <div className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="text-emerald-700 shrink-0 mt-0.5" />
                  <span>{requestSent.message}</span>
                </div>
                {previewToken && (
                  <div className="pl-6">
                    <Link
                      to="/reset-password"
                      search={{ token: previewToken }}
                      className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2"
                    >
                      Open reset link (dev preview)
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                )}
              </div>
            )}
          </form>
        )}

        <div className="mt-5 border-t border-border pt-4 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft size={13} />
            Back to {BRAND_NAME}
          </Link>
        </div>
      </section>
    </div>
  );
}

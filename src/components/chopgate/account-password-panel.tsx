import { useState } from "react";
import { KeyRound, Mail, CheckCircle2, ArrowRight, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { changeAccountPasswordFn, requestPasswordResetFn } from "@/lib/auth.functions";
import { validateNewPasswordInput } from "@/lib/account-sync";
import { reportAndFormatError } from "@/lib/user-errors";
import { PasswordInput } from "./password-input";
import { useChopGate } from "./provider";

export function AccountPasswordPanel() {
  const { account, applyAuthSession } = useChopGate();
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetSentInfo, setResetSentInfo] = useState<{
    message: string;
    previewResetUrl?: string;
  } | null>(null);

  if (!account) return null;

  const hasPassword = Boolean(account.passwordSet);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const check = validateNewPasswordInput({
      currentPassword,
      newPassword,
      confirmPassword,
      requireCurrentPassword: hasPassword,
    });
    if (!check.ok) {
      setFormError(check.message);
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      const res = await changeAccountPasswordFn({
        data: {
          ...(hasPassword ? { currentPassword } : {}),
          newPassword,
          confirmPassword,
          signOutOtherDevices: signOutOthers,
        },
      });
      applyAuthSession(res);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success(
        hasPassword
          ? res.revokedOtherSessions > 0
            ? `Password updated. ${res.revokedOtherSessions} other device${res.revokedOtherSessions === 1 ? "" : "s"} signed out.`
            : "Password updated. Your old password has been replaced."
          : "New password saved to your account.",
      );
    } catch (error) {
      const msg = reportAndFormatError(
        "account.change-password",
        error,
        "We couldn't update your password right now. Please try again.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSendResetEmail = async () => {
    if (sendingReset) return;
    if (!account.email) {
      toast.error("Add and save your email address above before requesting a reset link.");
      return;
    }
    setSendingReset(true);
    setFormError(null);
    try {
      const res = await requestPasswordResetFn({ data: {} });
      setResetSentInfo({
        message: res.message,
        ...(res.previewResetUrl ? { previewResetUrl: res.previewResetUrl } : {}),
      });
      toast.success(res.message);
    } catch (error) {
      const msg = reportAndFormatError(
        "account.request-password-reset",
        error,
        "We couldn't send the password reset email right now. Please try again.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSendingReset(false);
    }
  };

  const previewResetToken = resetSentInfo?.previewResetUrl
    ? (() => {
        try {
          return new URL(resetSentInfo.previewResetUrl).searchParams.get("token") ?? "";
        } catch {
          return "";
        }
      })()
    : "";

  return (
    <section className="checkout-section mt-4" aria-label="Password and security">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound size={17} className="text-primary shrink-0" />
          <h2 className="text-[15px] font-bold tracking-tight text-foreground m-0 truncate">
            {hasPassword ? "Change password" : "Set a password"}
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-medium text-muted-foreground">
            {hasPassword ? "Password active" : "No password set"}
          </span>
          <ChevronDown
            size={17}
            className={`text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {open && (
        <div className="mt-3 pt-3 border-t border-border/70">
          <p className="text-[12px] leading-relaxed text-muted-foreground mb-4">
            {hasPassword
              ? "Set a new password anytime. Your old password is automatically replaced as soon as you save."
              : "Add a password so you can also sign in with your email or phone number on any device."}
          </p>

          <form className="space-y-3.5" onSubmit={handleUpdatePassword}>
            {hasPassword && (
              <div>
                <label className="auth-phone-label" htmlFor="acct-current-password">
                  Current password
                </label>
                <PasswordInput
                  id="acct-current-password"
                  wrapperClassName="mt-1.5"
                  className="auth-text-input"
                  autoComplete="current-password"
                  placeholder="Enter current password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    if (formError) setFormError(null);
                  }}
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="auth-phone-label" htmlFor="acct-new-password">
                  New password
                </label>
                <PasswordInput
                  id="acct-new-password"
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
                <label className="auth-phone-label" htmlFor="acct-confirm-new-password">
                  Confirm new password
                </label>
                <PasswordInput
                  id="acct-confirm-new-password"
                  wrapperClassName="mt-1.5"
                  className="auth-text-input"
                  autoComplete="new-password"
                  placeholder="Repeat new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (formError) setFormError(null);
                  }}
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-[12px] text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary shrink-0"
                checked={signOutOthers}
                onChange={(e) => setSignOutOthers(e.target.checked)}
              />
              <span>Sign out other devices when password changes</span>
            </label>

            {formError && (
              <p className="cg-field-error" role="alert">
                {formError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                className="primary-button min-h-[44px]"
                disabled={
                  saving ||
                  newPassword.length < 8 ||
                  confirmPassword.length < 8 ||
                  (hasPassword && !currentPassword)
                }
              >
                {saving ? "Updating..." : hasPassword ? "Update password" : "Set password"}
              </button>

              <button
                type="button"
                className="outline-button min-h-[44px]"
                disabled={sendingReset || !account.email}
                onClick={() => void handleSendResetEmail()}
              >
                <Mail size={15} />
                {sendingReset ? "Sending link..." : "Email reset link"}
              </button>
            </div>

            <p className="text-[11px] text-muted-foreground">
              {account.email
                ? `Forgot your current password? We'll email a one-time reset link to ${account.email}.`
                : "Save an email address in your profile above to enable email password reset links."}
            </p>

            {resetSentInfo && (
              <div
                className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[12px] text-emerald-950 space-y-2"
                role="status"
              >
                <div className="flex items-start gap-2">
                  <CheckCircle2 size={15} className="text-emerald-700 shrink-0 mt-0.5" />
                  <span>{resetSentInfo.message}</span>
                </div>
                {previewResetToken && (
                  <div className="pl-6">
                    <Link
                      to="/reset-password"
                      search={{ token: previewResetToken }}
                      className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2"
                    >
                      Open reset password page (dev preview)
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>
      )}
    </section>
  );
}

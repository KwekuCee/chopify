import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase-client";
import { hasSupabaseConfig } from "@/integrations/supabase/mock-client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useChopGate, type UserPortalRole } from "./provider";
import {
  passwordSignInFn,
  requestPasswordResetFn,
  requestSmsOtpFn,
  verifySmsOtpFn,
} from "@/lib/auth.functions";
import { clearFormDraft, loadFormDraft, useFormDraftPersistence } from "@/lib/form-draft";
import { reportAndFormatError } from "@/lib/user-errors";
import { toast } from "sonner";
import { Store, Bike, UserRound, LogIn, UserPlus, ArrowRight, CheckCircle2 } from "lucide-react";
import { PasswordInput } from "./password-input";
import { BrandLogo } from "./brand-logo";
import { GoogleEmailOtpPanel } from "./google-email-otp-panel";
import {
  buildGoogleOAuthRedirectUrl,
  checkSupabaseGoogleProviderStatus,
  promptNativeGoogleAccountPicker,
} from "@/lib/google-oauth";
import { isEligibleMobileWelcomeRoute, MOBILE_WELCOME_MAX_WIDTH } from "@/lib/mobile-welcome";

const DESKTOP_AUTH_DRAFT_ID = "desktop_auth_draft_v1";

type DesktopAuthDraft = {
  fullName: string;
  phone: string;
  identifier: string;
  referralCode: string;
};

const ROLE_OPTIONS: Array<{
  role: UserPortalRole;
  label: string;
  route: "/" | "/account" | "/vendor" | "/courier";
  title: string;
  signInDescription: string;
  registerDescription: string;
  note: string;
  icon: typeof UserRound;
}> = [
  {
    role: "customer",
    label: "Customer",
    route: "/account",
    title: "Good lunch starts here.",
    signInDescription: "Phone, email, password.",
    registerDescription: "Verify with SMS.",
    note: "Add email & password next.",
    icon: UserRound,
  },
  {
    role: "vendor",
    label: "Vendor",
    route: "/vendor",
    title: "Vendor kitchen portal.",
    signInDescription: "Phone, email, password.",
    registerDescription: "Verify via SMS.",
    note: "Complete shop setup next.",
    icon: Store,
  },
  {
    role: "courier",
    label: "Courier",
    route: "/courier",
    title: "Courier dispatch portal.",
    signInDescription: "Phone, email, password.",
    registerDescription: "Verify via SMS.",
    note: "Admin approval required.",
    icon: Bike,
  },
];

export function AuthDialog() {
  const {
    account,
    adminAuthenticated,
    pendingGoogleOtp,
    authOpen,
    setAuthOpen,
    authMode,
    setAuthMode,
    authRole,
    setAuthRole,
    applyAuthSession,
  } = useChopGate();
  const initialDraft = useMemo(() => loadFormDraft<DesktopAuthDraft>(DESKTOP_AUTH_DRAFT_ID), []);
  const [busy, setBusy] = useState(false);
  const [fullName, setFullName] = useState(initialDraft?.fullName ?? "");
  const [phone, setPhone] = useState(initialDraft?.phone ?? "");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [referralCode, setReferralCode] = useState(initialDraft?.referralCode ?? "");
  const [otpSent, setOtpSent] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [previewOtpCode, setPreviewOtpCode] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState(initialDraft?.identifier ?? "");
  const [password, setPassword] = useState("");
  const [forgotMode, setForgotMode] = useState(false);
  const [resetSent, setResetSent] = useState<{ message: string; previewResetUrl?: string } | null>(
    null,
  );
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const draftPayload = useMemo<DesktopAuthDraft>(
    () => ({ fullName, phone, identifier, referralCode }),
    [fullName, phone, identifier, referralCode],
  );
  useFormDraftPersistence(DESKTOP_AUTH_DRAFT_ID, draftPayload, !account);
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });

  const lockedPortalRole: UserPortalRole =
    path.startsWith("/vendor") && !path.startsWith("/vendors/")
      ? "vendor"
      : path.startsWith("/courier") || path.startsWith("/rider")
        ? "courier"
        : "customer";

  useEffect(() => {
    if (authRole !== lockedPortalRole) {
      setAuthRole(lockedPortalRole);
    }
  }, [authRole, lockedPortalRole, setAuthRole]);

  useEffect(() => {
    if (!authOpen) {
      setFormError(null);
      setForgotMode(false);
      setResetSent(null);
      return;
    }
    setAuthRole(lockedPortalRole);
    setFormError(null);
  }, [authOpen, lockedPortalRole, setAuthRole]);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  useEffect(() => {
    if (!otpSent) return;
    const frame = window.requestAnimationFrame(() => {
      otpInputRefs.current[0]?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [otpSent]);

  const currentRole = ROLE_OPTIONS.find((r) => r.role === lockedPortalRole) ?? ROLE_OPTIONS[0]!;
  const RoleIcon = currentRole.icon;

  const resetOtpFlow = () => {
    setOtpSent(false);
    setOtp(["", "", "", "", "", ""]);
    setReferralCode("");
    setPreviewOtpCode(null);
    setResendSeconds(0);
    setFormError(null);
  };

  const focusOtpIndex = (idx: number) => {
    const target = otpInputRefs.current[Math.max(0, Math.min(5, idx))];
    if (target) {
      target.focus();
      target.select();
    }
  };

  const applyOtpDigits = (startIndex: number, rawDigits: string) => {
    const clean = rawDigits.replace(/\D/g, "");
    if (!clean) return;
    const start = clean.length >= 6 ? 0 : startIndex;
    const chars = clean.slice(0, 6 - start).split("");
    setOtp((current) => {
      const next = [...current];
      chars.forEach((ch, offset) => {
        if (start + offset < 6) {
          next[start + offset] = ch;
        }
      });
      return next;
    });
    const nextFocus = Math.min(5, start + chars.length);
    window.requestAnimationFrame(() => {
      otpInputRefs.current[nextFocus]?.focus();
    });
  };

  const handleOtpChange = (index: number, rawValue: string) => {
    const digits = rawValue.replace(/\D/g, "");
    if (!digits) {
      setOtp((current) => current.map((part, i) => (i === index ? "" : part)));
      return;
    }
    if (digits.length > 1) {
      applyOtpDigits(index, digits);
      return;
    }
    setOtp((current) => current.map((part, i) => (i === index ? digits : part)));
    if (index < 5) {
      window.requestAnimationFrame(() => {
        focusOtpIndex(index + 1);
      });
    }
  };

  const handleOtpKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      if (!otp[index] && index > 0) {
        event.preventDefault();
        setOtp((current) => current.map((part, i) => (i === index - 1 ? "" : part)));
        window.requestAnimationFrame(() => {
          focusOtpIndex(index - 1);
        });
      }
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusOtpIndex(index - 1);
      return;
    }
    if (event.key === "ArrowRight" && index < 5) {
      event.preventDefault();
      focusOtpIndex(index + 1);
      return;
    }
    if (event.key === "Enter" && otp.join("").length === 6 && !busy) {
      event.preventDefault();
      void handleVerifyOtp();
    }
  };

  const handleOtpPaste = (index: number, event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    event.preventDefault();
    applyOtpDigits(pasted.length >= 6 ? 0 : index, pasted);
  };

  const completeSession = async (
    session: Awaited<ReturnType<typeof verifySmsOtpFn>>,
    successMessage: string,
  ) => {
    clearFormDraft(DESKTOP_AUTH_DRAFT_ID);
    applyAuthSession(session);
    if (!hasSupabaseConfig()) {
      await supabase.auth.setSession({
        access_token: session.token,
        refresh_token: "preview-refresh-token",
      });
    }
    toast.success(successMessage);
    setPassword("");
    resetOtpFlow();

    if (session.role === "vendor") {
      void navigate({ to: "/vendor" });
    } else if (session.role === "courier") {
      void navigate({ to: "/courier" });
    } else if (path !== "/checkout") {
      void navigate({ to: "/account" });
    }
  };

  const handleSendOtp = async () => {
    setFormError(null);
    if (fullName.trim().length < 2) {
      const msg = "Please enter your full name before requesting an SMS code.";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    if (phone.replace(/\D/g, "").length < 9) {
      const msg = "Enter a valid 9-digit Ghana phone number.";
      setFormError(msg);
      toast.error(msg);
      return;
    }

    setBusy(true);
    try {
      const res = await requestSmsOtpFn({
        data: {
          role: currentRole.role,
          fullName: fullName.trim(),
          phone,
        },
      });
      setOtpSent(true);
      setOtp(["", "", "", "", "", ""]);
      setResendSeconds(30);
      if (res.delivery === "preview" && res.previewCode) {
        setPreviewOtpCode(res.previewCode);
        toast.success(`Preview code: ${res.previewCode}`);
      } else {
        setPreviewOtpCode(null);
        toast.success(
          res.channel === "both"
            ? "6-digit verification code sent via SMS & WhatsApp."
            : res.channel === "whatsapp"
              ? "6-digit verification code sent via WhatsApp."
              : "6-digit verification code sent via SMS.",
        );
      }
    } catch (error) {
      const msg = reportAndFormatError(
        "auth-dialog.send-otp",
        error,
        "We couldn't send your verification code right now. Check your phone number and try again.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (busy) return;
    setFormError(null);
    const code = otp.join("");
    if (code.length !== 6) return;
    setBusy(true);
    try {
      const trimmedRef = currentRole.role === "customer" ? referralCode.trim() : "";
      const session = await verifySmsOtpFn({
        data: {
          role: currentRole.role,
          fullName: fullName.trim(),
          phone,
          code,
          ...(trimmedRef ? { referralCode: trimmedRef } : {}),
        },
      });
      const needsOnboarding = !session.account?.profileCompleted;
      await completeSession(
        session,
        needsOnboarding
          ? "Temporary access granted. Add your email and set your password to finish setup."
          : `Signed in as ${currentRole.label}.`,
      );
    } catch (error) {
      const msg = reportAndFormatError(
        "auth-dialog.verify-otp",
        error,
        "That verification code didn't work. Check the 6 digits or request a new code.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSignIn = async () => {
    if (busy) return;
    setFormError(null);
    if (!identifier.trim() || !password) {
      const msg = "Enter your phone number or email and password.";
      setFormError(msg);
      toast.error(msg);
      return;
    }
    setBusy(true);
    try {
      const session = await passwordSignInFn({
        data: {
          role: currentRole.role,
          identifier: identifier.trim(),
          password,
        },
      });
      await completeSession(session, `Signed in as ${currentRole.label}.`);
      setPassword("");
    } catch (error) {
      const msg = reportAndFormatError(
        "auth-dialog.password-signin",
        error,
        "We couldn't sign you in. Check your phone/email and password and try again.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestPasswordReset = async () => {
    if (busy) return;
    setFormError(null);
    const clean = identifier.trim();
    if (clean.length < 4) {
      const msg = "Enter the email address or phone number on your account.";
      setFormError(msg);
      return;
    }
    setBusy(true);
    try {
      const res = await requestPasswordResetFn({
        data: { identifier: clean, role: currentRole.role },
      });
      setResetSent({
        message: res.message,
        ...(res.previewResetUrl ? { previewResetUrl: res.previewResetUrl } : {}),
      });
      toast.success("Password reset link sent if an email is on file.");
    } catch (error) {
      const msg = reportAndFormatError(
        "auth-dialog.request-password-reset",
        error,
        "We couldn't send a password reset email right now. Please try again.",
        "auth",
      );
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      if (!hasSupabaseConfig()) {
        const msg =
          "Google sign-in requires Supabase Auth configuration. Use phone OTP or password sign-in.";
        setFormError(msg);
        toast.error(msg);
        return;
      }
      const providerCheck = await checkSupabaseGoogleProviderStatus();
      if (providerCheck.status === "disabled" || providerCheck.status === "unconfigured") {
        setFormError(providerCheck.message);
        toast.error(providerCheck.message);
        return;
      }
      const redirectTo = buildGoogleOAuthRedirectUrl(window.location.origin, currentRole.role);
      try {
        window.localStorage.setItem("chopgate_portal_role", currentRole.role);
      } catch {
        // Ignore storage write errors
      }
      const nativePicker = await promptNativeGoogleAccountPicker({ mode: authMode });
      if (nativePicker.status === "cancelled") {
        return;
      }
      if (nativePicker.status === "credential") {
        const { error: idTokenError } = await supabase.auth.signInWithIdToken({
          provider: "google",
          token: nativePicker.idToken,
          nonce: nativePicker.rawNonce,
        });
        if (!idTokenError) {
          return;
        }
        const msg =
          idTokenError.message?.toLowerCase().includes("provider is not enabled") ||
          idTokenError.message?.toLowerCase().includes("unsupported provider")
            ? "Google sign-in is temporarily unavailable while we finish connecting it. Please continue with your Ghana phone number."
            : "Google sign-in did not finish. Please try again.";
        setFormError(msg);
        toast.error(msg);
        return;
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) {
        const msg =
          error.message?.toLowerCase().includes("provider is not enabled") ||
          error.message?.toLowerCase().includes("unsupported provider")
            ? "Google sign-in is temporarily unavailable while we finish connecting it. Please continue with your Ghana phone number."
            : "Google sign-in did not finish. Please try again.";
        setFormError(msg);
        toast.error(msg);
      }
    } catch {
      const msg = "Google sign-in could not connect. Please try again.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const isMobileFullScreenGateActive =
    typeof window !== "undefined" &&
    window.innerWidth <= MOBILE_WELCOME_MAX_WIDTH &&
    !account &&
    !adminAuthenticated &&
    isEligibleMobileWelcomeRoute(path);

  if (isMobileFullScreenGateActive) {
    return null;
  }

  return (
    <Dialog
      open={authOpen || (Boolean(pendingGoogleOtp) && !account && !adminAuthenticated)}
      onOpenChange={setAuthOpen}
    >
      <DialogContent className="auth-dialog">
        <div className="flex items-center gap-3 pr-7">
          <BrandLogo className="brand-logo auth-dialog-brand-logo shrink-0" />
          <div className="min-w-0">
            <DialogTitle>{currentRole.title}</DialogTitle>
          </div>
        </div>
        <div className="role-switcher" aria-label="Choose account portal">
          {ROLE_OPTIONS.map((option) => {
            const Icon = option.icon;
            const isCurrent = option.role === lockedPortalRole;
            if (isCurrent) {
              return (
                <span key={option.role} className="role-pill selected" aria-current="page">
                  <Icon size={13} />
                  {option.label}
                </span>
              );
            }
            return (
              <Link
                key={option.role}
                to={option.route}
                className="role-pill"
                onClick={() => setAuthOpen(false)}
              >
                <Icon size={13} />
                {option.label}
              </Link>
            );
          })}
        </div>
        <DialogDescription className="sr-only">
          {authMode === "signin" ? currentRole.signInDescription : currentRole.registerDescription}
        </DialogDescription>

        {pendingGoogleOtp ? (
          <GoogleEmailOtpPanel />
        ) : (
          <>
            <div
              className="auth-mode-switch"
              role="tablist"
              aria-label="Choose Sign in or Register"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authMode === "signin"}
                className={authMode === "signin" ? "selected" : ""}
                onClick={() => {
                  setFormError(null);
                  setForgotMode(false);
                  setResetSent(null);
                  setAuthMode("signin");
                }}
              >
                <LogIn size={13} />
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === "register"}
                className={authMode === "register" ? "selected" : ""}
                onClick={() => {
                  setFormError(null);
                  setForgotMode(false);
                  setResetSent(null);
                  setAuthMode("register");
                }}
              >
                <UserPlus size={13} />
                Register
              </button>
            </div>

            {formError && (
              <div className="preview-alert my-0" role="alert">
                <strong>
                  {forgotMode
                    ? "Password reset"
                    : authMode === "signin"
                      ? "Sign-in issue"
                      : "Registration issue"}
                </strong>
                <p>{formError}</p>
              </div>
            )}

            {authMode === "signin" ? (
              forgotMode ? (
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRequestPasswordReset();
                  }}
                >
                  <p className="small muted">
                    Enter your registered email address or Ghana phone number. We’ll email a reset
                    link that opens directly on chopify.shop.
                  </p>
                  <div>
                    <label className="auth-phone-label" htmlFor="auth-reset-identifier">
                      Email address or phone number
                    </label>
                    <input
                      id="auth-reset-identifier"
                      className="auth-text-input mt-1.5"
                      type="text"
                      autoComplete="username"
                      placeholder="you@example.com or 024 123 4567"
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={busy || identifier.trim().length < 4}
                  >
                    {busy ? "Sending link..." : "Email reset link"}
                  </button>
                  {resetSent && (
                    <div
                      className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 space-y-1.5"
                      role="status"
                    >
                      <div className="flex items-start gap-2">
                        <CheckCircle2 size={14} className="text-emerald-700 shrink-0 mt-0.5" />
                        <span>{resetSent.message}</span>
                      </div>
                      {resetSent.previewResetUrl && (
                        <div className="pl-5">
                          <Link
                            to="/reset-password"
                            search={{
                              token:
                                new URL(resetSent.previewResetUrl).searchParams.get("token") ?? "",
                            }}
                            onClick={() => setAuthOpen(false)}
                            className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2"
                          >
                            Open reset link (dev preview)
                            <ArrowRight size={12} />
                          </Link>
                        </div>
                      )}
                    </div>
                  )}
                  <p className="small muted text-center">
                    <button
                      type="button"
                      className="text-button py-0"
                      onClick={() => {
                        setFormError(null);
                        setForgotMode(false);
                        setResetSent(null);
                      }}
                    >
                      Back to sign in
                    </button>
                  </p>
                </form>
              ) : (
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handlePasswordSignIn();
                  }}
                >
                  <div>
                    <label className="auth-phone-label" htmlFor="auth-identifier">
                      Phone number or email
                    </label>
                    <input
                      id="auth-identifier"
                      className="auth-text-input mt-1.5"
                      type="text"
                      autoComplete="username"
                      placeholder="024 123 4567 or you@example.com"
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="auth-phone-label" htmlFor="auth-password">
                        Password
                      </label>
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-primary hover:underline"
                        onClick={() => {
                          setFormError(null);
                          setResetSent(null);
                          setForgotMode(true);
                        }}
                      >
                        Forgot password?
                      </button>
                    </div>
                    <PasswordInput
                      id="auth-password"
                      wrapperClassName="mt-1.5"
                      className="auth-text-input"
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={busy || !identifier.trim() || !password}
                  >
                    {busy ? "Signing in..." : "Sign in"}
                  </button>
                  <p className="small muted text-center">
                    New here?{" "}
                    <button
                      type="button"
                      className="text-button py-0"
                      onClick={() => {
                        setFormError(null);
                        setAuthMode("register");
                      }}
                    >
                      Register with name &amp; phone
                    </button>
                  </p>
                </form>
              )
            ) : (
              <div className="grid gap-3">
                <div>
                  <label className="auth-phone-label" htmlFor="auth-full-name">
                    Full name
                  </label>
                  <input
                    id="auth-full-name"
                    className="auth-text-input mt-1.5"
                    type="text"
                    autoComplete="name"
                    placeholder="e.g. Kwame Mensah"
                    value={fullName}
                    disabled={otpSent}
                    onChange={(event) => setFullName(event.target.value)}
                  />
                </div>

                <div>
                  <label className="auth-phone-label" htmlFor="auth-phone">
                    Ghana phone number
                  </label>
                  <div className="auth-phone mt-1.5">
                    <span>+233</span>
                    <input
                      id="auth-phone"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="24 123 4567"
                      value={phone}
                      disabled={otpSent}
                      onChange={(event) => setPhone(event.target.value.replace(/[^0-9 ]/g, ""))}
                    />
                  </div>
                </div>

                {otpSent && (
                  <form
                    className="grid gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleVerifyOtp();
                    }}
                  >
                    <label className="auth-phone-label" htmlFor="otp-digit-0">
                      Enter or paste the 6-digit verification code
                    </label>
                    {previewOtpCode && (
                      <p className="small muted">
                        Preview code (provider key not set): <strong>{previewOtpCode}</strong>
                      </p>
                    )}
                    <div className="otp-grid">
                      {otp.map((digit, index) => (
                        <input
                          key={index}
                          id={`otp-digit-${index}`}
                          ref={(el) => {
                            otpInputRefs.current[index] = el;
                          }}
                          aria-label={`OTP digit ${index + 1}`}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          autoComplete={index === 0 ? "one-time-code" : "off"}
                          value={digit}
                          onFocus={(event) => event.target.select()}
                          onChange={(event) => handleOtpChange(index, event.target.value)}
                          onKeyDown={(event) => handleOtpKeyDown(index, event)}
                          onPaste={(event) => handleOtpPaste(index, event)}
                        />
                      ))}
                    </div>
                    {currentRole.role === "customer" && (
                      <div className="pt-1">
                        <label className="auth-phone-label" htmlFor="auth-referral-code">
                          Colleague referral code (optional)
                        </label>
                        <input
                          id="auth-referral-code"
                          className="auth-text-input mt-1.5 uppercase placeholder:normal-case"
                          type="text"
                          autoComplete="off"
                          placeholder="e.g. CHOP-KWAM-1234"
                          value={referralCode}
                          onChange={(event) =>
                            setReferralCode(event.target.value.toUpperCase().slice(0, 24))
                          }
                        />
                      </div>
                    )}
                    <button
                      type="submit"
                      className="primary-button"
                      disabled={busy || otp.join("").length !== 6}
                    >
                      {busy ? "Verifying..." : "Verify & continue"}
                    </button>
                  </form>
                )}

                {!otpSent ? (
                  <>
                    <button
                      type="button"
                      className="primary-button"
                      disabled={
                        busy || fullName.trim().length < 2 || phone.replace(/\D/g, "").length < 9
                      }
                      onClick={handleSendOtp}
                    >
                      {busy ? "Sending code..." : "Send verification code"}
                    </button>
                  </>
                ) : resendSeconds > 0 ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="small muted">Resend available in {resendSeconds}s</p>
                    <button type="button" className="text-button" onClick={resetOtpFlow}>
                      Change details
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="text-button"
                      disabled={busy}
                      onClick={handleSendOtp}
                    >
                      Resend verification code
                    </button>
                    <button type="button" className="text-button" onClick={resetOtpFlow}>
                      Change details
                    </button>
                  </div>
                )}

                <p className="small muted text-center">
                  Already configured a password?{" "}
                  <button
                    type="button"
                    className="text-button py-0"
                    onClick={() => {
                      setFormError(null);
                      setAuthMode("signin");
                    }}
                  >
                    Sign in with phone or email
                  </button>
                </p>
              </div>
            )}

            <button className="google-button" disabled={busy} onClick={signInWithGoogle}>
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              Continue with Google
            </button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

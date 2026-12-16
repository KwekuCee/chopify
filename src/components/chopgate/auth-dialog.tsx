import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { hasSupabaseConfig } from "@/integrations/supabase/mock-client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useChopGate, type UserPortalRole } from "./provider";
import {
  googleSessionBridgeFn,
  passwordSignInFn,
  requestSmsOtpFn,
  verifySmsOtpFn,
} from "@/lib/auth.functions";
import { toast } from "sonner";
import { Store, Bike, UserRound, KeyRound } from "lucide-react";

const ROLE_OPTIONS: Array<{
  role: UserPortalRole;
  label: string;
  route: "/" | "/account" | "/vendor" | "/courier";
  title: string;
  description: string;
  note: string;
  icon: typeof UserRound;
}> = [
  {
    role: "customer",
    label: "Customer",
    route: "/account",
    title: "Good lunch starts here.",
    description:
      "Enter your full name and phone number to verify with SMS and set up your account.",
    note: "You will get temporary access to complete your profile and set your password.",
    icon: UserRound,
  },
  {
    role: "vendor",
    label: "Vendor",
    route: "/vendor",
    title: "Vendor kitchen sign in.",
    description:
      "Enter your full name and phone number to sign in, register your shop details, and pin your kitchen on Google Maps.",
    note: "You will receive temporary access to complete your shop profile and set a password.",
    icon: Store,
  },
  {
    role: "courier",
    label: "Courier",
    route: "/courier",
    title: "Courier dispatch sign in.",
    description:
      "Enter your full name and phone number to verify via SMS and complete your courier onboarding.",
    note: "Approved couriers require at least GH¢20.00 available Courier Credit to go online.",
    icon: Bike,
  },
];

export function AuthDialog() {
  const { authOpen, setAuthOpen, authRole, setAuthRole, applyAuthSession } = useChopGate();
  const [authMode, setAuthMode] = useState<"otp" | "password">("otp");
  const [busy, setBusy] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [otpSent, setOtpSent] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [previewOtpCode, setPreviewOtpCode] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const currentRole = ROLE_OPTIONS.find((r) => r.role === authRole) ?? ROLE_OPTIONS[0]!;
  const RoleIcon = currentRole.icon;

  const resetOtpFlow = () => {
    setOtpSent(false);
    setOtp(["", "", "", "", "", ""]);
    setPreviewOtpCode(null);
    setResendSeconds(0);
    setFormError(null);
  };

  const completeSession = async (
    session: Awaited<ReturnType<typeof verifySmsOtpFn>>,
    successMessage: string,
  ) => {
    applyAuthSession(session);
    if (!hasSupabaseConfig()) {
      await supabase.auth.setSession({
        access_token: session.token,
        refresh_token: "preview-refresh-token",
      });
    }
    toast.success(successMessage);
    resetOtpFlow();

    if (session.role === "vendor") {
      void navigate({ to: "/vendor" });
    } else if (session.role === "courier") {
      void navigate({ to: "/courier" });
    } else if (session.account && !session.account.profileCompleted) {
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
        toast.success(`Preview SMS code: ${res.previewCode}`);
      } else {
        setPreviewOtpCode(null);
        toast.success("SMS verification code sent via mNotify BMS.");
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Could not send SMS code.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    setFormError(null);
    const code = otp.join("");
    if (code.length !== 6) return;
    setBusy(true);
    try {
      const session = await verifySmsOtpFn({
        data: {
          role: currentRole.role,
          fullName: fullName.trim(),
          phone,
          code,
        },
      });
      const needsOnboarding = !session.account?.profileCompleted;
      await completeSession(
        session,
        needsOnboarding
          ? "Temporary access granted. Complete your profile and set your password."
          : `Signed in as ${currentRole.label}.`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Invalid SMS code.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSignIn = async () => {
    setFormError(null);
    if (!identifier.trim() || !password) {
      const msg = "Enter your phone or email and password.";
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
      const msg = error instanceof Error ? error.message : "Sign-in failed.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    setBusy(true);
    try {
      if (!hasSupabaseConfig()) {
        const session = await googleSessionBridgeFn({
          data: {
            role: currentRole.role,
            email: `google.${currentRole.role}@chopify.gh`,
            fullName: fullName.trim() || undefined,
          },
        });
        await completeSession(session, "Signed in with Google.");
        return;
      }
      const targetRoute =
        currentRole.role === "vendor"
          ? "/vendor"
          : currentRole.role === "courier"
            ? "/courier"
            : "/account";
      const result = await lovable.auth.signInWithOAuth("google", {
        redirect_uri: `${window.location.origin}${targetRoute}`,
      });
      if (result.error) toast.error("Google sign-in did not finish. Please try again.");
    } catch {
      toast.error("Google sign-in could not connect. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={authOpen} onOpenChange={setAuthOpen}>
      <DialogContent className="auth-dialog">
        <div className="brand-icon">
          <RoleIcon size={24} />
        </div>
        <div className="role-switcher" role="tablist" aria-label="Choose your account type">
          {ROLE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const selected = opt.role === currentRole.role;
            return (
              <button
                key={opt.role}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`role-pill${selected ? " selected" : ""}`}
                onClick={() => {
                  setAuthRole(opt.role);
                  resetOtpFlow();
                }}
              >
                <Icon size={14} />
                {opt.label}
              </button>
            );
          })}
        </div>
        <DialogTitle>{currentRole.title}</DialogTitle>
        <DialogDescription>{currentRole.description}</DialogDescription>

        <div className="auth-mode-switch" role="tablist" aria-label="Sign-in method">
          <button
            type="button"
            className={authMode === "otp" ? "selected" : ""}
            onClick={() => {
              setFormError(null);
              setAuthMode("otp");
            }}
          >
            SMS Verification
          </button>
          <button
            type="button"
            className={authMode === "password" ? "selected" : ""}
            onClick={() => {
              setFormError(null);
              setAuthMode("password");
            }}
          >
            <KeyRound size={13} />
            Password
          </button>
        </div>

        {formError && (
          <div className="preview-alert my-0" role="alert">
            <strong>Could not complete sign in</strong>
            <p>{formError}</p>
          </div>
        )}

        {authMode === "otp" ? (
          <>
            <label className="auth-phone-label" htmlFor="auth-full-name">
              Full name
            </label>
            <input
              id="auth-full-name"
              className="auth-text-input"
              type="text"
              autoComplete="name"
              placeholder="e.g. Kwame Mensah"
              value={fullName}
              disabled={otpSent}
              onChange={(event) => setFullName(event.target.value)}
            />

            <label className="auth-phone-label" htmlFor="auth-phone">
              Ghana phone number
            </label>
            <div className="auth-phone">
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

            {otpSent && (
              <>
                <label className="auth-phone-label">Enter the 6-digit SMS code</label>
                {previewOtpCode && (
                  <p className="small muted">
                    Preview SMS code (Notify API key not set): <strong>{previewOtpCode}</strong>
                  </p>
                )}
                <div className="otp-grid">
                  {otp.map((digit, index) => (
                    <input
                      key={index}
                      aria-label={`OTP digit ${index + 1}`}
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(event) => {
                        const value = event.target.value.replace(/\D/g, "").slice(-1);
                        setOtp((current) => current.map((part, i) => (i === index ? value : part)));
                      }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy || otp.join("").length !== 6}
                  onClick={handleVerifyOtp}
                >
                  Verify &amp; continue
                </button>
              </>
            )}

            {!otpSent ? (
              <button
                type="button"
                className="primary-button"
                disabled={busy || fullName.trim().length < 2 || phone.replace(/\D/g, "").length < 9}
                onClick={handleSendOtp}
              >
                Send SMS code
              </button>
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
                  Resend SMS code
                </button>
                <button type="button" className="text-button" onClick={resetOtpFlow}>
                  Change details
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            <label className="auth-phone-label" htmlFor="auth-identifier">
              Phone number or email
            </label>
            <input
              id="auth-identifier"
              className="auth-text-input"
              type="text"
              placeholder="+233 24 123 4567 or email"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
            />
            <label className="auth-phone-label" htmlFor="auth-password">
              Password
            </label>
            <input
              id="auth-password"
              className="auth-text-input"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="primary-button"
              disabled={busy || !identifier.trim() || !password}
              onClick={handlePasswordSignIn}
            >
              Sign in
            </button>
          </>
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
        <p className="small muted">{currentRole.note}</p>
      </DialogContent>
    </Dialog>
  );
}

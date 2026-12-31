import { AnimatePresence, motion } from "framer-motion";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bike,
  CheckCircle2,
  LogIn,
  Store,
  UserPlus,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "./brand-logo";
import { PasswordInput } from "./password-input";
import { GoogleEmailOtpPanel } from "./google-email-otp-panel";
import { useChopGate, type AuthDialogMode, type UserPortalRole } from "./provider";
import {
  passwordSignInFn,
  requestPasswordResetFn,
  requestSmsOtpFn,
  verifySmsOtpFn,
} from "@/lib/auth.functions";
import { clearFormDraft, loadFormDraft, useFormDraftPersistence } from "@/lib/form-draft";
import { reportAndFormatError } from "@/lib/user-errors";
import { supabase } from "@/lib/supabase-client";
import { hasSupabaseConfig } from "@/integrations/supabase/mock-client";
import {
  MOBILE_SPLASH_HOLD_MS,
  MOBILE_SPLASH_REDUCED_HOLD_MS,
  hasMobileBootSplashPlayed,
  markMobileBootSplashPlayed,
  markMobileWelcomeSeen,
  resolvePostSplashStage,
  shouldRunMobileBootSplash,
  shouldShowMobileWelcome,
} from "@/lib/mobile-welcome";
import {
  buildGoogleOAuthRedirectUrl,
  checkSupabaseGoogleProviderStatus,
  promptNativeGoogleAccountPicker,
} from "@/lib/google-oauth";
import { resolveLandingRedirect } from "@/lib/role-routing";
import splashMotoRoadImg from "@/assets/images/splash_moto_road_1798732943783.jpg";
import welcomeScooterRouteImg from "@/assets/images/welcome_scooter_portrait_1798739197602.jpg";

const MOBILE_AUTH_DRAFT_ID = "mobile_auth_draft_v1";

type MobileAuthDraft = {
  selectedRole: UserPortalRole;
  mode: AuthDialogMode;
  fullName: string;
  phone: string;
  identifier: string;
  referralCode: string;
};

type IntroStage = "hidden" | "splash" | "welcome" | "auth";

const MOBILE_ROLE_OPTIONS: Array<{
  role: UserPortalRole;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof UserRound;
}> = [
  {
    role: "customer",
    label: "Customer",
    title: "Order lunch in seconds",
    subtitle: "Sign in or create your Chopify customer account.",
    icon: UserRound,
  },
  {
    role: "vendor",
    label: "Vendor",
    title: "Vendor kitchen portal",
    subtitle: "Manage menus, daily lunch drops, and kitchen payouts.",
    icon: Store,
  },
  {
    role: "courier",
    label: "Courier",
    title: "Courier dispatch portal",
    subtitle: "Accept delivery runs and track your dispatch earnings.",
    icon: Bike,
  },
];

function readStartupQueryFlags() {
  if (typeof window === "undefined") {
    return { previewFlag: false, autostartSkip: false };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    previewFlag: params.get("welcome") === "1" || params.get("splash") === "1",
    autostartSkip: params.get("autostart") === "1",
  };
}

function dismissPreHydrationBootSplash(state: "hydrated" | "skip") {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.cgSplash = state;
}

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function MobileSplashScreen() {
  const {
    account,
    adminAuthenticated,
    pendingGoogleOtp,
    ready,
    authOpen,
    setAuthOpen,
    authMode: providerAuthMode,
    authRole: providerAuthRole,
    applyAuthSession,
  } = useChopGate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();

  const isAuthenticated = Boolean(account || adminAuthenticated);

  // Start as "hidden" to match SSR 100% (zero hydration mismatch). The static
  // #cg-boot-splash layer covers mobile from pixel 0 until useLayoutEffect
  // mounts stage="splash" right on top of it, then hides #cg-boot-splash seamlessly.
  const [stage, setStage] = useState<IntroStage>("hidden");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [forcePreview, setForcePreview] = useState(false);
  const [splashElapsed, setSplashElapsed] = useState(false);
  const [splashImageError, setSplashImageError] = useState(false);
  const [welcomeImageError, setWelcomeImageError] = useState(false);

  // Mobile dedicated auth form state (non-sensitive fields persisted; password & OTP NEVER persisted)
  const initialDraft = useMemo(() => loadFormDraft<MobileAuthDraft>(MOBILE_AUTH_DRAFT_ID), []);
  const [selectedRole, setSelectedRole] = useState<UserPortalRole>(
    initialDraft?.selectedRole ?? "customer",
  );
  const [mode, setMode] = useState<AuthDialogMode>(initialDraft?.mode ?? "register");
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

  const draftPayload = useMemo<MobileAuthDraft>(
    () => ({
      selectedRole,
      mode,
      fullName,
      phone,
      identifier,
      referralCode,
    }),
    [selectedRole, mode, fullName, phone, identifier, referralCode],
  );
  useFormDraftPersistence(MOBILE_AUTH_DRAFT_ID, draftPayload, !isAuthenticated);

  const initializedRef = useRef(false);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const resetOtpFlow = useCallback(() => {
    setOtpSent(false);
    setOtp(["", "", "", "", "", ""]);
    setPreviewOtpCode(null);
    setResendSeconds(0);
    setFormError(null);
  }, []);

  // Once the React splash overlay is mounted in the DOM, seamlessly remove the
  // pre-hydration static #cg-boot-splash underneath (zero flicker).
  useIsomorphicLayoutEffect(() => {
    if (typeof window === "undefined") return;
    if (stage === "splash" || stage === "welcome" || stage === "auth") {
      dismissPreHydrationBootSplash("hydrated");
    } else if (initializedRef.current) {
      dismissPreHydrationBootSplash("skip");
    }
  }, [stage]);

  // Dismiss welcome/auth gate immediately once authenticated (but NEVER cut short the startup splash).
  useEffect(() => {
    if (!isAuthenticated) return;
    markMobileWelcomeSeen();
    if (!forcePreview && stage !== "hidden" && stage !== "splash") {
      setStage("hidden");
    }
  }, [isAuthenticated, forcePreview, stage]);

  // Initial mount & responsive gate check on mobile viewports (runs before paint via layout effect).
  useIsomorphicLayoutEffect(() => {
    if (typeof window === "undefined") return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReducedMotion(prefersReduced);

    const { previewFlag, autostartSkip } = readStartupQueryFlags();
    setForcePreview(previewFlag);

    if (!initializedRef.current) {
      initializedRef.current = true;
      const shouldSplash = shouldRunMobileBootSplash({
        viewportWidth: window.innerWidth,
        pathname,
        alreadyPlayedThisSession: hasMobileBootSplashPlayed(),
        forcePreview: previewFlag,
        autostartSkip,
      });

      if (shouldSplash) {
        setStage("splash");
        setSplashElapsed(false);
        return;
      }

      dismissPreHydrationBootSplash("skip");

      if (pendingGoogleOtp) {
        setSelectedRole(pendingGoogleOtp.role);
        setStage("auth");
        return;
      }

      const needsAuthGate = shouldShowMobileWelcome({
        viewportWidth: window.innerWidth,
        isAuthenticated,
        pathname,
        forcePreview: previewFlag,
        autostartSkip,
      });
      setStage(needsAuthGate && ready ? "welcome" : "hidden");
      return;
    }

    // While splash is actively playing, let the splash timer finish cleanly.
    if (stage === "splash") return;

    if (pendingGoogleOtp) {
      setSelectedRole(pendingGoogleOtp.role);
      setStage("auth");
      return;
    }

    const eligible = shouldShowMobileWelcome({
      viewportWidth: window.innerWidth,
      isAuthenticated,
      pathname,
      forcePreview: previewFlag,
      autostartSkip,
    });

    if (!eligible) {
      if (!previewFlag && stage !== "hidden") {
        setStage("hidden");
      }
      return;
    }

    if (stage === "hidden" && ready && !isAuthenticated) {
      // User signed out or navigated to a gated route while signed out on mobile.
      setStage("welcome");
    }
  }, [isAuthenticated, pathname, pendingGoogleOtp, ready, forcePreview, stage]);

  // If something in the app calls openAuthForRole on mobile while signed out, transition cleanly to stage="auth".
  useEffect(() => {
    if (typeof window === "undefined" || !authOpen || isAuthenticated) return;
    const { autostartSkip } = readStartupQueryFlags();
    const eligible = shouldShowMobileWelcome({
      viewportWidth: window.innerWidth,
      isAuthenticated,
      pathname,
      forcePreview,
      autostartSkip,
    });
    if (!eligible) return;
    setSelectedRole(providerAuthRole);
    setMode(providerAuthMode);
    setStage("auth");
    setAuthOpen(false);
  }, [
    authOpen,
    isAuthenticated,
    pathname,
    forcePreview,
    providerAuthRole,
    providerAuthMode,
    setAuthOpen,
  ]);

  // Hold animated delivery splash for ~2.0s before switching to logged-in app OR neat Get Started welcome screen.
  useEffect(() => {
    if (stage !== "splash" || typeof window === "undefined") return;
    const holdMs = reducedMotion ? MOBILE_SPLASH_REDUCED_HOLD_MS : MOBILE_SPLASH_HOLD_MS;
    const timer = window.setTimeout(() => {
      setSplashElapsed(true);
    }, holdMs);
    return () => window.clearTimeout(timer);
  }, [stage, reducedMotion]);

  // While the mobile startup splash is still covering the viewport, pre-route
  // already-signed-in courier/vendor/admin accounts off "/" so their dashboard
  // is already mounted when the splash fades out.
  useEffect(() => {
    if (!ready || !isAuthenticated || forcePreview) return;
    const target = resolveLandingRedirect({
      pathname,
      ready,
      accountRole: account?.role,
      adminAuthenticated,
    });
    if (target) {
      void navigate({ to: target, replace: true });
    }
  }, [ready, isAuthenticated, forcePreview, pathname, account?.role, adminAuthenticated, navigate]);

  useEffect(() => {
    if (stage !== "splash" || !splashElapsed) return;
    if (!ready && !forcePreview) return;

    markMobileBootSplashPlayed();
    const nextStage = resolvePostSplashStage({
      isAuthenticated,
      hasPendingGoogleOtp: Boolean(pendingGoogleOtp),
      forcePreview,
    });

    if (nextStage === "hidden") {
      markMobileWelcomeSeen();
      const target = resolveLandingRedirect({
        pathname,
        ready,
        accountRole: account?.role,
        adminAuthenticated,
      });
      if (target) {
        void navigate({ to: target, replace: true });
      }
      setStage("hidden");
      return;
    }

    if (nextStage === "auth" && pendingGoogleOtp) {
      setSelectedRole(pendingGoogleOtp.role);
      setStage("auth");
      return;
    }

    setStage("welcome");
  }, [
    stage,
    splashElapsed,
    ready,
    isAuthenticated,
    pendingGoogleOtp,
    forcePreview,
    pathname,
    account?.role,
    adminAuthenticated,
    navigate,
  ]);

  // Lock background page scroll while full-screen mobile splash/welcome/auth is open.
  useEffect(() => {
    if (stage === "hidden" || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [stage]);

  // Resend timer for SMS OTP.
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => setResendSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  useEffect(() => {
    if (!otpSent) return;
    const frame = window.requestAnimationFrame(() => {
      otpInputRefs.current[0]?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [otpSent]);

  const currentRole =
    MOBILE_ROLE_OPTIONS.find((item) => item.role === selectedRole) ?? MOBILE_ROLE_OPTIONS[0]!;

  const openMobileAuth = (nextMode: AuthDialogMode) => {
    setFormError(null);
    setForgotMode(false);
    setResetSent(null);
    resetOtpFlow();
    setMode(nextMode);
    setStage("auth");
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
        if (start + offset < 6) next[start + offset] = ch;
      });
      return next;
    });
    const nextFocus = Math.min(5, start + chars.length);
    window.requestAnimationFrame(() => otpInputRefs.current[nextFocus]?.focus());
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
      window.requestAnimationFrame(() => focusOtpIndex(index + 1));
    }
  };

  const handleOtpKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      if (!otp[index] && index > 0) {
        event.preventDefault();
        setOtp((current) => current.map((part, i) => (i === index - 1 ? "" : part)));
        window.requestAnimationFrame(() => focusOtpIndex(index - 1));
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
    clearFormDraft(MOBILE_AUTH_DRAFT_ID);
    applyAuthSession(session);
    markMobileWelcomeSeen();
    setForcePreview(false);
    setStage("hidden");
    if (!hasSupabaseConfig()) {
      await supabase.auth.setSession({
        access_token: session.token,
        refresh_token: "preview-refresh-token",
      });
    }
    toast.success(successMessage);
    setReferralCode("");
    setPassword("");
    resetOtpFlow();

    if (session.role === "vendor") {
      void navigate({ to: "/vendor" });
    } else if (session.role === "courier") {
      void navigate({ to: "/courier" });
    } else if (!session.account?.profileCompleted) {
      void navigate({ to: "/account" });
    } else {
      void navigate({ to: "/" });
    }
  };

  const handleSendOtp = async () => {
    setFormError(null);
    if (fullName.trim().length < 2) {
      const msg = "Please enter your full name before requesting a verification code.";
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
          role: selectedRole,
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
        "mobile-auth.send-otp",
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
      const trimmedRef = selectedRole === "customer" ? referralCode.trim() : "";
      const session = await verifySmsOtpFn({
        data: {
          role: selectedRole,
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
        "mobile-auth.verify-otp",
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
          role: selectedRole,
          identifier: identifier.trim(),
          password,
        },
      });
      await completeSession(session, `Signed in as ${currentRole.label}.`);
      setPassword("");
    } catch (error) {
      const msg = reportAndFormatError(
        "mobile-auth.password-signin",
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
      setFormError("Enter the email address or phone number on your account.");
      return;
    }
    setBusy(true);
    try {
      const res = await requestPasswordResetFn({
        data: { identifier: clean, role: selectedRole },
      });
      setResetSent({
        message: res.message,
        ...(res.previewResetUrl ? { previewResetUrl: res.previewResetUrl } : {}),
      });
      toast.success("Password reset link sent if an email is on file.");
    } catch (error) {
      const msg = reportAndFormatError(
        "mobile-auth.request-password-reset",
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

  const handleGoogleSignIn = async () => {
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
      const redirectTo = buildGoogleOAuthRedirectUrl(window.location.origin, selectedRole);
      try {
        window.localStorage.setItem("chopgate_portal_role", selectedRole);
      } catch {
        // Ignore storage errors
      }
      // Try native in-app Google Account Picker (FedCM / One Tap) first — zero
      // website redirect and zero browser loading bar on supported mobile browsers.
      const nativePicker = await promptNativeGoogleAccountPicker({ mode });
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

  const visible = stage !== "hidden";

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={
            stage === "splash"
              ? "Opening Chopify"
              : stage === "welcome"
                ? "Welcome to Chopify"
                : mode === "register"
                  ? "Register on Chopify"
                  : "Sign in to Chopify"
          }
          data-testid="mobile-splash-screen"
          data-stage={stage}
          className={`cg-mobile-splash ${
            stage === "splash"
              ? "cg-mobile-splash-delivery-mode"
              : stage === "welcome"
                ? "cg-mobile-splash-welcome-mode"
                : "cg-mobile-splash-auth-mode"
          } ${forcePreview ? "cg-mobile-splash-preview" : ""}`}
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: reducedMotion ? 1 : 0.98 }}
          transition={{ duration: reducedMotion ? 0.18 : 0.34, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Living Chopify ambient washes (shown on dedicated Sign In / Register canvas) */}
          {stage === "auth" && (
            <>
              <motion.span
                className="cg-splash-glow cg-splash-glow-crimson"
                aria-hidden="true"
                animate={
                  reducedMotion
                    ? undefined
                    : {
                        x: [0, 22, -16, 0],
                        y: [0, -18, 14, 0],
                        scale: [1, 1.1, 0.96, 1],
                      }
                }
                transition={{ duration: 7.5, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.span
                className="cg-splash-glow cg-splash-glow-gold"
                aria-hidden="true"
                animate={
                  reducedMotion
                    ? undefined
                    : {
                        x: [0, -20, 14, 0],
                        y: [0, 18, -12, 0],
                        scale: [1, 0.95, 1.08, 1],
                      }
                }
                transition={{ duration: 8.5, repeat: Infinity, ease: "easeInOut" }}
              />
              <motion.span
                className="cg-splash-glow cg-splash-glow-blush"
                aria-hidden="true"
                animate={
                  reducedMotion
                    ? undefined
                    : {
                        x: [0, 12, -12, 0],
                        y: [0, -12, 10, 0],
                        opacity: [0.45, 0.78, 0.45],
                      }
                }
                transition={{ duration: 6.2, repeat: Infinity, ease: "easeInOut" }}
              />
            </>
          )}

          <AnimatePresence mode="wait">
            {stage === "splash" ? (
              <motion.div
                key="splash-stage"
                className="cg-splash-delivery-stage"
                initial={{ opacity: 1 }}
                animate={{ opacity: 1 }}
                exit={{
                  opacity: 0,
                  y: reducedMotion ? 0 : -18,
                  scale: reducedMotion ? 1 : 0.985,
                }}
                transition={{ duration: reducedMotion ? 0.2 : 0.42, ease: [0.22, 1, 0.36, 1] }}
              >
                {/* Upper Brand & Bold Display Copy — Reference Layout in Chopify Platform Colors */}
                <div className="cg-splash-delivery-header">
                  <motion.div
                    className="cg-splash-brand-chip"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -10, scale: 0.94 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <BrandLogo className="cg-splash-brand-logo" />
                  </motion.div>

                  <motion.h1
                    className="cg-splash-delivery-title"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.48, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                  >
                    Delivered.
                    <br />
                    On Time.
                  </motion.h1>

                  <motion.p
                    className="cg-splash-delivery-subtitle"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.46, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                  >
                    Fresh Ghanaian lunch from trusted kitchens, routed straight to your door.
                  </motion.p>
                </div>

                {/* Continuously Animated 3D Motorcycle-on-Winding-Road Scene */}
                <div className="cg-splash-road-stage" aria-hidden="true">
                  <motion.div
                    className="cg-splash-road-motion"
                    initial={reducedMotion ? { scale: 1 } : { scale: 1, x: -6, y: 4 }}
                    animate={
                      reducedMotion
                        ? { scale: 1 }
                        : {
                            scale: [1, 1.028, 1.055],
                            x: [-6, 2, -2, 4, 0],
                            y: [4, -4, 1, -5, -1],
                          }
                    }
                    transition={{
                      duration: 2.0,
                      ease: "easeInOut",
                      repeat: Infinity,
                      repeatType: "mirror",
                    }}
                  >
                    {!splashImageError ? (
                      <img
                        src={splashMotoRoadImg}
                        alt=""
                        className="cg-splash-road-img"
                        referrerPolicy="no-referrer"
                        onError={() => setSplashImageError(true)}
                      />
                    ) : (
                      <div className="cg-splash-road-fallback">
                        <Bike size={52} />
                      </div>
                    )}
                  </motion.div>

                  {/* Continuous Warm-Gold Destination Pin Pulse Rings */}
                  {!reducedMotion && (
                    <div className="cg-splash-pin-beacon">
                      <motion.span
                        className="cg-splash-pin-ring"
                        initial={{ scale: 0.55, opacity: 0.85 }}
                        animate={{ scale: 2.25, opacity: 0 }}
                        transition={{ duration: 1.0, repeat: Infinity, ease: [0.16, 1, 0.3, 1] }}
                      />
                      <motion.span
                        className="cg-splash-pin-ring"
                        initial={{ scale: 0.55, opacity: 0.7 }}
                        animate={{ scale: 2.25, opacity: 0 }}
                        transition={{
                          duration: 1.0,
                          delay: 0.45,
                          repeat: Infinity,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                      />
                    </div>
                  )}

                  {/* Subtle Continuous Forward Wind Streaks Behind the Rider */}
                  {!reducedMotion && (
                    <div className="cg-splash-streaks">
                      <motion.span
                        className="cg-splash-streak cg-splash-streak-1"
                        animate={{ x: [24, -46], opacity: [0, 0.75, 0] }}
                        transition={{ duration: 0.85, repeat: Infinity, ease: "easeOut" }}
                      />
                      <motion.span
                        className="cg-splash-streak cg-splash-streak-2"
                        animate={{ x: [32, -52], opacity: [0, 0.65, 0] }}
                        transition={{
                          duration: 0.92,
                          delay: 0.3,
                          repeat: Infinity,
                          ease: "easeOut",
                        }}
                      />
                    </div>
                  )}
                </div>

                {/* Bottom Continuous 2-Second Animated Route Progress Dock */}
                <div className="cg-splash-route-dock" aria-hidden="true">
                  <div className="cg-splash-route-track">
                    <motion.span
                      className="cg-splash-route-fill"
                      initial={{ scaleX: reducedMotion ? 1 : 0.04 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: reducedMotion ? 0.3 : 1.92,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                    />
                    <motion.span
                      className="cg-splash-route-rider"
                      initial={{ left: reducedMotion ? "92%" : "4%" }}
                      animate={{ left: "92%" }}
                      transition={{
                        duration: reducedMotion ? 0.3 : 1.92,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                    >
                      <Bike size={14} />
                    </motion.span>
                  </div>
                </div>
              </motion.div>
            ) : stage === "welcome" ? (
              <motion.div
                key="welcome-stage"
                className="cg-mobile-welcome"
                initial={{
                  opacity: 0,
                  y: reducedMotion ? 0 : 20,
                  scale: reducedMotion ? 1 : 0.985,
                }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: reducedMotion ? 0 : -24 }}
                transition={{ duration: reducedMotion ? 0.2 : 0.44, ease: [0.16, 1, 0.3, 1] }}
              >
                {/* Full-Bleed Top 3D Scooter Delivery Backdrop */}
                <motion.div
                  className="cg-welcome-hero-bleed"
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0.85, scale: 1.04 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
                >
                  {!welcomeImageError ? (
                    <img
                      src={welcomeScooterRouteImg}
                      alt="Chopify delivery courier on a crimson scooter carrying fresh Ghanaian lunch toward a map pin"
                      className="cg-welcome-hero-img"
                      referrerPolicy="no-referrer"
                      onError={() => setWelcomeImageError(true)}
                    />
                  ) : (
                    <div className="cg-welcome-photo-fallback">
                      <BrandLogo className="cg-welcome-brand-logo" />
                    </div>
                  )}
                </motion.div>

                {/* Rounded-Top White Sheet Card Extending to Screen Bottom */}
                <div className="cg-welcome-sheet">
                  <motion.div
                    className="cg-welcome-copy"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <h1 className="cg-welcome-title">
                      Your Lunch Break,
                      <br />
                      Upgraded.
                    </h1>
                    <p className="cg-welcome-subtitle">
                      Order fresh local dishes from Accra kitchens.
                    </p>
                  </motion.div>

                  <motion.div
                    className="cg-welcome-actions"
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <button
                      type="button"
                      className="cg-welcome-btn-gold"
                      onClick={() => openMobileAuth("signin")}
                    >
                      <span>Continue to Sign In</span>
                      <ArrowRight size={17} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="cg-welcome-btn-primary"
                      onClick={() => openMobileAuth("register")}
                    >
                      <span>Create Chopify Account</span>
                    </button>
                  </motion.div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="auth-stage"
                className="cg-mobile-auth-shell"
                initial={{ opacity: 0, x: reducedMotion ? 0 : 32 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: reducedMotion ? 0 : 24 }}
                transition={{ duration: reducedMotion ? 0.2 : 0.38, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="cg-mobile-auth-topbar">
                  <button
                    type="button"
                    className="cg-mobile-auth-back"
                    aria-label="Back to welcome"
                    onClick={() => {
                      resetOtpFlow();
                      setStage("welcome");
                    }}
                  >
                    <ArrowLeft size={17} />
                  </button>
                </div>

                <div className="cg-mobile-auth-scroll">
                  <div className="cg-mobile-auth-center">
                    <BrandLogo className="cg-mobile-auth-logo" />
                    <div className="cg-mobile-auth-card">
                      <div className="cg-mobile-auth-heading">
                        <h1>{currentRole.title}</h1>
                        <p>{currentRole.subtitle}</p>
                      </div>

                      {/* Interactive Role Picker — Customer, Vendor, Courier */}
                      <div
                        className="cg-mobile-role-grid"
                        role="group"
                        aria-label="Choose account type"
                      >
                        {MOBILE_ROLE_OPTIONS.map((option) => {
                          const Icon = option.icon;
                          const active = selectedRole === option.role;
                          return (
                            <button
                              key={option.role}
                              type="button"
                              aria-pressed={active}
                              disabled={Boolean(pendingGoogleOtp)}
                              className={`cg-mobile-role-btn ${active ? "selected" : ""}`}
                              onClick={() => {
                                setSelectedRole(option.role);
                                setFormError(null);
                                resetOtpFlow();
                              }}
                            >
                              <Icon size={13} />
                              <span>{option.label}</span>
                            </button>
                          );
                        })}
                      </div>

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
                              aria-selected={mode === "register"}
                              className={mode === "register" ? "selected" : ""}
                              onClick={() => {
                                setFormError(null);
                                setForgotMode(false);
                                setResetSent(null);
                                setMode("register");
                              }}
                            >
                              <UserPlus size={13} />
                              Register
                            </button>
                            <button
                              type="button"
                              role="tab"
                              aria-selected={mode === "signin"}
                              className={mode === "signin" ? "selected" : ""}
                              onClick={() => {
                                setFormError(null);
                                setForgotMode(false);
                                setResetSent(null);
                                setMode("signin");
                              }}
                            >
                              <LogIn size={13} />
                              Sign in
                            </button>
                          </div>

                          {formError && (
                            <div className="preview-alert my-0" role="alert">
                              <strong>
                                {forgotMode
                                  ? "Password reset"
                                  : mode === "signin"
                                    ? "Sign-in issue"
                                    : "Registration issue"}
                              </strong>
                              <p>{formError}</p>
                            </div>
                          )}

                          {mode === "signin" ? (
                            forgotMode ? (
                              <form
                                className="grid gap-3"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleRequestPasswordReset();
                                }}
                              >
                                <p className="text-[12px] leading-relaxed text-muted-foreground m-0">
                                  Enter your email or Ghana phone number. We’ll send a reset link
                                  that opens directly on chopify.shop.
                                </p>
                                <div>
                                  <label
                                    className="auth-phone-label"
                                    htmlFor="mobile-auth-reset-identifier"
                                  >
                                    Email address or phone number
                                  </label>
                                  <input
                                    id="mobile-auth-reset-identifier"
                                    className="auth-text-input mt-1.5"
                                    type="text"
                                    autoComplete="username"
                                    placeholder="you@example.com or 024 123 4567"
                                    value={identifier}
                                    onChange={(e) => setIdentifier(e.target.value)}
                                  />
                                </div>
                                <button
                                  type="submit"
                                  className="cg-welcome-btn-primary mt-1"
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
                                      <CheckCircle2
                                        size={14}
                                        className="text-emerald-700 shrink-0 mt-0.5"
                                      />
                                      <span>{resetSent.message}</span>
                                    </div>
                                    {resetSent.previewResetUrl && (
                                      <div className="pl-5">
                                        <Link
                                          to="/reset-password"
                                          search={{
                                            token:
                                              new URL(resetSent.previewResetUrl).searchParams.get(
                                                "token",
                                              ) ?? "",
                                          }}
                                          onClick={() => {
                                            setForcePreview(false);
                                            setStage("hidden");
                                          }}
                                          className="inline-flex items-center gap-1 font-semibold text-primary underline underline-offset-2"
                                        >
                                          Open reset link (dev preview)
                                          <ArrowRight size={12} />
                                        </Link>
                                      </div>
                                    )}
                                  </div>
                                )}
                                <button
                                  type="button"
                                  className="text-button py-1 text-center"
                                  onClick={() => {
                                    setFormError(null);
                                    setForgotMode(false);
                                    setResetSent(null);
                                  }}
                                >
                                  Back to sign in
                                </button>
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
                                  <label
                                    className="auth-phone-label"
                                    htmlFor="mobile-auth-identifier"
                                  >
                                    Phone number or email
                                  </label>
                                  <input
                                    id="mobile-auth-identifier"
                                    className="auth-text-input mt-1.5"
                                    type="text"
                                    autoComplete="username"
                                    placeholder="024 123 4567 or you@example.com"
                                    value={identifier}
                                    onChange={(e) => setIdentifier(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <label
                                      className="auth-phone-label"
                                      htmlFor="mobile-auth-password"
                                    >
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
                                    id="mobile-auth-password"
                                    wrapperClassName="mt-1.5"
                                    className="auth-text-input"
                                    autoComplete="current-password"
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                  />
                                </div>
                                <button
                                  type="submit"
                                  className="cg-welcome-btn-primary mt-1"
                                  disabled={busy || !identifier.trim() || !password}
                                >
                                  {busy ? "Signing in..." : "Sign in"}
                                </button>
                              </form>
                            )
                          ) : (
                            <div className="grid gap-3">
                              <div>
                                <label className="auth-phone-label" htmlFor="mobile-auth-full-name">
                                  Full name
                                </label>
                                <input
                                  id="mobile-auth-full-name"
                                  className="auth-text-input mt-1.5"
                                  type="text"
                                  autoComplete="name"
                                  placeholder="e.g. Kwame Mensah"
                                  value={fullName}
                                  disabled={otpSent}
                                  onChange={(e) => setFullName(e.target.value)}
                                />
                              </div>

                              <div>
                                <label className="auth-phone-label" htmlFor="mobile-auth-phone">
                                  Ghana phone number
                                </label>
                                <div className="auth-phone mt-1.5">
                                  <span>+233</span>
                                  <input
                                    id="mobile-auth-phone"
                                    inputMode="tel"
                                    autoComplete="tel"
                                    placeholder="24 123 4567"
                                    value={phone}
                                    disabled={otpSent}
                                    onChange={(e) =>
                                      setPhone(e.target.value.replace(/[^0-9 ]/g, ""))
                                    }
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
                                  <label className="auth-phone-label" htmlFor="mobile-otp-0">
                                    Enter or paste the 6-digit verification code
                                  </label>
                                  {previewOtpCode && (
                                    <p className="small muted">
                                      Preview code (provider key not set):{" "}
                                      <strong>{previewOtpCode}</strong>
                                    </p>
                                  )}
                                  <div className="otp-grid">
                                    {otp.map((digit, index) => (
                                      <input
                                        key={index}
                                        id={`mobile-otp-${index}`}
                                        ref={(el) => {
                                          otpInputRefs.current[index] = el;
                                        }}
                                        aria-label={`OTP digit ${index + 1}`}
                                        type="text"
                                        inputMode="numeric"
                                        pattern="[0-9]*"
                                        autoComplete={index === 0 ? "one-time-code" : "off"}
                                        value={digit}
                                        onFocus={(e) => e.target.select()}
                                        onChange={(e) => handleOtpChange(index, e.target.value)}
                                        onKeyDown={(e) => handleOtpKeyDown(index, e)}
                                        onPaste={(e) => handleOtpPaste(index, e)}
                                      />
                                    ))}
                                  </div>
                                  {selectedRole === "customer" && (
                                    <div>
                                      <label
                                        className="auth-phone-label"
                                        htmlFor="mobile-auth-referral"
                                      >
                                        Colleague referral code (optional)
                                      </label>
                                      <input
                                        id="mobile-auth-referral"
                                        className="auth-text-input mt-1.5 uppercase placeholder:normal-case"
                                        type="text"
                                        autoComplete="off"
                                        placeholder="e.g. CHOP-KWAM-1234"
                                        value={referralCode}
                                        onChange={(e) =>
                                          setReferralCode(e.target.value.toUpperCase().slice(0, 24))
                                        }
                                      />
                                    </div>
                                  )}
                                  <button
                                    type="submit"
                                    className="cg-welcome-btn-primary"
                                    disabled={busy || otp.join("").length !== 6}
                                  >
                                    {busy ? "Verifying..." : "Verify & continue"}
                                  </button>
                                </form>
                              )}

                              {!otpSent ? (
                                <button
                                  type="button"
                                  className="cg-welcome-btn-primary mt-1"
                                  disabled={
                                    busy ||
                                    fullName.trim().length < 2 ||
                                    phone.replace(/\D/g, "").length < 9
                                  }
                                  onClick={() => void handleSendOtp()}
                                >
                                  {busy ? "Sending code..." : "Send verification code"}
                                </button>
                              ) : resendSeconds > 0 ? (
                                <div className="flex items-center justify-between gap-2">
                                  <p className="small muted">
                                    Resend available in {resendSeconds}s
                                  </p>
                                  <button
                                    type="button"
                                    className="text-button"
                                    onClick={resetOtpFlow}
                                  >
                                    Change details
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    className="text-button"
                                    disabled={busy}
                                    onClick={() => void handleSendOtp()}
                                  >
                                    Resend verification code
                                  </button>
                                  <button
                                    type="button"
                                    className="text-button"
                                    onClick={resetOtpFlow}
                                  >
                                    Change details
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="cg-mobile-auth-divider" aria-hidden="true">
                            <span />
                            <em>or</em>
                            <span />
                          </div>

                          <button
                            type="button"
                            className="google-button rounded-full"
                            disabled={busy}
                            onClick={() => void handleGoogleSignIn()}
                          >
                            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24">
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
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const MOBILE_WELCOME_SEEN_KEY = "chopify_mobile_welcome_seen_v1";
export const MOBILE_BOOT_SPLASH_SESSION_KEY = "chopify_mobile_boot_splash_v1";
export const MOBILE_WELCOME_MAX_WIDTH = 767;
export const MOBILE_SPLASH_HOLD_MS = 2000;
export const MOBILE_SPLASH_REDUCED_HOLD_MS = 700;

export const MOBILE_SPLASH_EXCLUDED_PREFIXES = [
  "/admin",
  "/privacy",
  "/terms",
  "/help",
  "/reset-password",
] as const;

export type MobilePostSplashStage = "hidden" | "welcome" | "auth";

export function isEligibleMobileWelcomeRoute(pathname: string): boolean {
  const normalized = (pathname || "/").trim().toLowerCase();
  return !MOBILE_SPLASH_EXCLUDED_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

/**
 * Determines whether the mobile startup splash screen should run FIRST when
 * the app opens — for BOTH already-signed-in users and new/signed-out users.
 * Once played in the current browser tab/session, in-app route clicks will not
 * replay the splash.
 */
export function shouldRunMobileBootSplash(input: {
  viewportWidth: number;
  pathname: string;
  alreadyPlayedThisSession?: boolean;
  forcePreview?: boolean;
  autostartSkip?: boolean;
}): boolean {
  if (input.forcePreview) return true;
  if (input.autostartSkip) return false;
  if (input.viewportWidth > MOBILE_WELCOME_MAX_WIDTH) return false;
  if (!isEligibleMobileWelcomeRoute(input.pathname)) return false;
  return !input.alreadyPlayedThisSession;
}

/**
 * Resolves where mobile users land right after the splash animation finishes:
 * - Already registered & signed in -> "hidden" (straight into their app/account)
 * - Pending Google 6-digit email OTP -> "auth"
 * - Not signed in -> "welcome" (Get Started / Sign in)
 */
export function resolvePostSplashStage(input: {
  isAuthenticated: boolean;
  hasPendingGoogleOtp?: boolean;
  forcePreview?: boolean;
}): MobilePostSplashStage {
  if (input.forcePreview) return "welcome";
  if (input.isAuthenticated) return "hidden";
  if (input.hasPendingGoogleOtp) return "auth";
  return "welcome";
}

/**
 * On mobile viewports (<= 767px), signed-out users must authenticate via the
 * dedicated Splash -> Welcome -> Sign in / Register flow before accessing
 * ordering or dashboard pages. Desktop web (> 767px) keeps standard browsing.
 */
export function shouldShowMobileWelcome(input: {
  viewportWidth: number;
  isAuthenticated: boolean;
  hasSeenWelcome?: boolean;
  pathname: string;
  forcePreview?: boolean;
  autostartSkip?: boolean;
}): boolean {
  if (input.forcePreview) return true;
  if (input.autostartSkip) return false;
  if (input.viewportWidth > MOBILE_WELCOME_MAX_WIDTH) return false;
  if (input.isAuthenticated) return false;
  return isEligibleMobileWelcomeRoute(input.pathname);
}

export function readMobileWelcomeSeen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MOBILE_WELCOME_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markMobileWelcomeSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MOBILE_WELCOME_SEEN_KEY, "1");
  } catch {
    // Ignore storage errors (private browsing)
  }
}

export function hasMobileBootSplashPlayed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(MOBILE_BOOT_SPLASH_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function markMobileBootSplashPlayed(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(MOBILE_BOOT_SPLASH_SESSION_KEY, "1");
  } catch {
    // Ignore storage errors (private browsing)
  }
}

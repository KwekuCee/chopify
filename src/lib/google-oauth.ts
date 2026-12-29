export type GooglePortalRole = "customer" | "vendor" | "courier";
export type GoogleAuthPromptMode = "signin" | "register";

export type GoogleProviderCheckResult =
  | { status: "enabled" }
  | { status: "disabled"; message: string }
  | { status: "unconfigured"; message: string }
  | { status: "unknown" };

export type NativeGooglePickerResult =
  | { status: "credential"; idToken: string; rawNonce: string }
  | { status: "cancelled" }
  | { status: "unavailable" };

export const GOOGLE_PROVIDER_DISABLED_MESSAGE =
  "Google sign-in is temporarily unavailable while we finish connecting it. Please continue with your Ghana phone number.";

export const GOOGLE_PROVIDER_UNCONFIGURED_MESSAGE =
  "Google sign-in is not configured in this environment. Please continue with your Ghana phone number or password.";

export function buildGoogleOAuthRedirectUrl(origin: string, role: GooglePortalRole): string {
  const safeOrigin = (origin || "").replace(/\/+$/, "");
  const path = role === "vendor" ? "/vendor" : role === "courier" ? "/courier" : "/account";
  return `${safeOrigin}${path}`;
}

export function isGoogleProviderEnabledFromSettings(payload: unknown): boolean | null {
  if (!payload || typeof payload !== "object") return null;
  const external = (payload as { external?: unknown }).external;
  if (!external || typeof external !== "object") return null;
  const google = (external as { google?: unknown }).google;
  if (typeof google === "boolean") return google;
  return null;
}

export function isGoogleOAuthUser(
  user:
    | {
        app_metadata?: Record<string, unknown> | null;
      }
    | null
    | undefined,
): boolean {
  if (!user?.app_metadata || typeof user.app_metadata !== "object") return false;
  if (user.app_metadata["provider"] === "google") return true;
  const providers = user.app_metadata["providers"];
  return Array.isArray(providers) && providers.includes("google");
}

export function hasOAuthCallbackParams(search: string, hash: string): boolean {
  const searchParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  return Boolean(
    searchParams.get("code") ||
    hashParams.get("access_token") ||
    searchParams.get("error") ||
    hashParams.get("error"),
  );
}

export function parseOAuthCallbackError(search: string, hash: string): string | null {
  const searchParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);

  const errorCode = (
    searchParams.get("error_code") ||
    hashParams.get("error_code") ||
    searchParams.get("error") ||
    hashParams.get("error") ||
    ""
  )
    .trim()
    .toLowerCase();

  const rawDescription = (
    searchParams.get("error_description") ||
    hashParams.get("error_description") ||
    ""
  ).trim();

  if (!errorCode && !rawDescription) return null;

  const combined = `${errorCode} ${rawDescription}`.toLowerCase();
  if (
    combined.includes("provider is not enabled") ||
    combined.includes("unsupported provider") ||
    errorCode === "validation_failed"
  ) {
    return GOOGLE_PROVIDER_DISABLED_MESSAGE;
  }
  if (combined.includes("access_denied") || combined.includes("cancel")) {
    return "Google sign-in was cancelled. You can try again or use your Ghana phone number.";
  }
  if (rawDescription) {
    return `Google sign-in could not finish: ${rawDescription}`;
  }
  return "Google sign-in did not finish. Please try again or use your Ghana phone number.";
}

export function readGoogleClientId(): string {
  const id =
    (typeof import.meta !== "undefined" ? import.meta.env?.["VITE_GOOGLE_CLIENT_ID"] : undefined) ||
    (typeof process !== "undefined" ? process.env["VITE_GOOGLE_CLIENT_ID"] : undefined) ||
    "";
  return id.trim();
}

export function shouldUseNativeGooglePicker(input: {
  clientId: string;
  hasWindow: boolean;
  hasSubtleCrypto: boolean;
}): boolean {
  return Boolean(input.clientId.trim() && input.hasWindow && input.hasSubtleCrypto);
}

function readPublicSupabaseConfig(): { url: string; key: string } | null {
  const url =
    (typeof import.meta !== "undefined" ? import.meta.env?.["VITE_SUPABASE_URL"] : undefined) ||
    (typeof process !== "undefined" ? process.env["SUPABASE_URL"] : undefined) ||
    "";
  const key =
    (typeof import.meta !== "undefined"
      ? import.meta.env?.["VITE_SUPABASE_PUBLISHABLE_KEY"]
      : undefined) ||
    (typeof process !== "undefined" ? process.env["SUPABASE_PUBLISHABLE_KEY"] : undefined) ||
    "";
  const cleanUrl = url.trim().replace(/\/+$/, "");
  const cleanKey = key.trim();
  if (!cleanUrl || !cleanKey) return null;
  return { url: cleanUrl, key: cleanKey };
}

let cachedProviderCheck: { expiresAt: number; result: GoogleProviderCheckResult } | null = null;

/**
 * Checks Supabase's public `/auth/v1/settings` endpoint before redirecting the
 * browser to `/auth/v1/authorize?provider=google`. Prevents dumping users onto
 * Supabase's raw 400 JSON error page when the Google provider is disabled.
 */
export async function checkSupabaseGoogleProviderStatus(): Promise<GoogleProviderCheckResult> {
  const config = readPublicSupabaseConfig();
  if (!config) {
    return { status: "unconfigured", message: GOOGLE_PROVIDER_UNCONFIGURED_MESSAGE };
  }

  const now = Date.now();
  if (cachedProviderCheck && cachedProviderCheck.expiresAt > now) {
    return cachedProviderCheck.result;
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch(`${config.url}/auth/v1/settings`, {
      method: "GET",
      headers: {
        apikey: config.key,
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { status: "unknown" };
    }
    const payload: unknown = await res.json();
    const enabled = isGoogleProviderEnabledFromSettings(payload);
    if (enabled === true) {
      const result: GoogleProviderCheckResult = { status: "enabled" };
      cachedProviderCheck = { expiresAt: now + 30_000, result };
      return result;
    }
    if (enabled === false) {
      const result: GoogleProviderCheckResult = {
        status: "disabled",
        message: GOOGLE_PROVIDER_DISABLED_MESSAGE,
      };
      cachedProviderCheck = { expiresAt: now + 15_000, result };
      return result;
    }
    return { status: "unknown" };
  } catch {
    return { status: "unknown" };
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

interface GooglePromptMomentNotification {
  isNotDisplayed?: () => boolean;
  isSkippedMoment?: () => boolean;
  isDismissedMoment?: () => boolean;
  getDismissedReason?: () => string;
}

interface GoogleIdentityAccountsId {
  initialize: (config: {
    client_id: string;
    nonce?: string;
    callback: (response: { credential?: string }) => void;
    use_fedcm_for_prompt?: boolean;
    itp_support?: boolean;
    cancel_on_tap_outside?: boolean;
    auto_select?: boolean;
    context?: "signin" | "signup" | "use";
  }) => void;
  prompt: (momentListener?: (notification: GooglePromptMomentNotification) => void) => void;
  cancel?: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleIdentityAccountsId;
      };
    };
  }
}

let gisScriptPromise: Promise<GoogleIdentityAccountsId | null> | null = null;

function loadGoogleIdentityScript(): Promise<GoogleIdentityAccountsId | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(null);
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://accounts.google.com/gsi/client"]',
    );
    const finish = () => {
      resolve(window.google?.accounts?.id ?? null);
    };
    const timeoutId = window.setTimeout(() => {
      gisScriptPromise = null;
      resolve(window.google?.accounts?.id ?? null);
    }, 4500);

    if (existing) {
      existing.addEventListener(
        "load",
        () => {
          window.clearTimeout(timeoutId);
          finish();
        },
        { once: true },
      );
      existing.addEventListener(
        "error",
        () => {
          window.clearTimeout(timeoutId);
          gisScriptPromise = null;
          resolve(null);
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      window.clearTimeout(timeoutId);
      finish();
    };
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      gisScriptPromise = null;
      resolve(null);
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

async function generateNoncePair(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const encoded = new TextEncoder().encode(rawNonce);
  const digest = await window.crypto.subtle.digest("SHA-256", encoded);
  const hashedNonce = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { rawNonce, hashedNonce };
}

/**
 * Triggers Google's native in-page account sheet (FedCM / One Tap) so mobile
 * Chrome/Android users pick directly from their device's signed-in Google
 * accounts without leaving Chopify or showing a browser navigation/loading bar.
 * Returns `{ status: "unavailable" }` when FedCM/One Tap isn't configured or
 * supported by the current browser so callers can fall back to standard OAuth.
 */
export async function promptNativeGoogleAccountPicker(options: {
  mode: GoogleAuthPromptMode;
}): Promise<NativeGooglePickerResult> {
  const clientId = readGoogleClientId();
  const hasSubtleCrypto =
    typeof window !== "undefined" && Boolean(window.crypto && window.crypto.subtle);
  if (
    !shouldUseNativeGooglePicker({
      clientId,
      hasWindow: typeof window !== "undefined",
      hasSubtleCrypto,
    })
  ) {
    return { status: "unavailable" };
  }

  const gis = await loadGoogleIdentityScript();
  if (!gis) {
    return { status: "unavailable" };
  }

  const { rawNonce, hashedNonce } = await generateNoncePair();

  return new Promise<NativeGooglePickerResult>((resolve) => {
    let settled = false;
    const settle = (result: NativeGooglePickerResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      resolve(result);
    };

    const safetyTimer = window.setTimeout(() => {
      settle({ status: "unavailable" });
    }, 60_000);

    try {
      gis.initialize({
        client_id: clientId,
        nonce: hashedNonce,
        use_fedcm_for_prompt: true,
        itp_support: true,
        auto_select: false,
        cancel_on_tap_outside: true,
        context: options.mode === "register" ? "signup" : "signin",
        callback: (response) => {
          const token = typeof response?.credential === "string" ? response.credential.trim() : "";
          if (token) {
            settle({ status: "credential", idToken: token, rawNonce });
          } else {
            settle({ status: "unavailable" });
          }
        },
      });

      gis.prompt((notification) => {
        if (settled) return;
        if (notification?.isDismissedMoment?.()) {
          const reason = notification.getDismissedReason?.() || "";
          if (reason === "credential_returned") {
            return;
          }
          settle({ status: "cancelled" });
          return;
        }
        if (notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.()) {
          settle({ status: "unavailable" });
        }
      });
    } catch {
      settle({ status: "unavailable" });
    }
  });
}

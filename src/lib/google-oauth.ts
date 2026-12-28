export type GooglePortalRole = "customer" | "vendor" | "courier";

export type GoogleProviderCheckResult =
  | { status: "enabled" }
  | { status: "disabled"; message: string }
  | { status: "unconfigured"; message: string }
  | { status: "unknown" };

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

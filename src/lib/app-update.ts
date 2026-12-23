import { setMemoryAuthToken } from "./auth-memory";

export const APP_UPDATE_ENDPOINT = "/api/app-version";
export const APP_UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
export const APP_UPDATE_MIN_FOCUS_GAP_MS = 30 * 1000;
export const REFRESH_QUERY_PARAM = "_r";
export const APP_UPDATE_EVENT = "chopify:app-update-available";

const COOKIE_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const EXPIRES_EPOCH = "Thu, 01 Jan 1970 00:00:00 GMT";

export function getCurrentAppBuildId(): string {
  try {
    if (typeof __APP_BUILD_ID__ === "string" && __APP_BUILD_ID__.trim()) {
      return __APP_BUILD_ID__.trim();
    }
  } catch {
    // Fallback when imported directly outside Vite (e.g. node:test).
  }
  return "dev";
}

/**
 * Returns true only when the server reports a real, non-dev build ID that
 * differs from the client's baked build ID.
 */
export function isNewAppVersionAvailable(
  currentBuildId: string | null | undefined,
  remoteBuildId: string | null | undefined,
): boolean {
  const current = typeof currentBuildId === "string" ? currentBuildId.trim() : "";
  const remote = typeof remoteBuildId === "string" ? remoteBuildId.trim() : "";
  if (!current || !remote) return false;
  if (remote === "dev") return false;
  return current !== remote;
}

export function shouldCheckForUpdate(
  lastCheckedMs: number,
  nowMs: number,
  minIntervalMs: number = APP_UPDATE_MIN_FOCUS_GAP_MS,
): boolean {
  if (!Number.isFinite(nowMs)) return false;
  if (!Number.isFinite(lastCheckedMs) || lastCheckedMs <= 0) return true;
  if (nowMs < lastCheckedMs) return true;
  return nowMs - lastCheckedMs >= Math.max(0, minIntervalMs);
}

/**
 * Builds a cache-busting navigation URL while preserving pathname, other query
 * parameters, and hash fragments.
 */
export function buildHardRefreshUrl(href: string, token: string): string {
  const safeToken =
    token
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, "")
      .slice(0, 48) || String(Date.now());
  try {
    const parsed = new URL(href);
    parsed.searchParams.set(REFRESH_QUERY_PARAM, safeToken);
    return parsed.toString();
  } catch {
    const base = href.split("#")[0] ?? "/";
    const hashIdx = href.indexOf("#");
    const hash = hashIdx >= 0 ? href.slice(hashIdx) : "";
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}${REFRESH_QUERY_PARAM}=${encodeURIComponent(safeToken)}${hash}`;
  }
}

/**
 * Strips the transient cache-busting query param from a URL after a hard
 * refresh. Returns null if the parameter was not present.
 */
export function stripRefreshQueryParam(href: string): string | null {
  try {
    const parsed = new URL(href);
    if (!parsed.searchParams.has(REFRESH_QUERY_PARAM)) return null;
    parsed.searchParams.delete(REFRESH_QUERY_PARAM);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

/**
 * Extracts validated RFC 6265 cookie names from a Cookie header or
 * document.cookie string so header injection is impossible.
 */
export function parseCookieNames(cookieHeader: string | null | undefined): string[] {
  if (!cookieHeader || typeof cookieHeader !== "string") return [];
  const names = new Set<string>();
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const rawName = part.slice(0, eqIndex).trim();
    if (rawName && COOKIE_NAME_RE.test(rawName)) {
      names.add(rawName);
    }
  }
  return Array.from(names);
}

/**
 * Generates cookie-expiration directives across path prefixes and hostname
 * suffixes so accessible cookies are reliably cleared on mobile & desktop.
 */
export function buildCookieExpirationStrings(
  cookieHeader: string | null | undefined,
  hostname: string,
  pathname: string,
): string[] {
  const names = parseCookieNames(cookieHeader);
  if (names.length === 0) return [];

  const paths = new Set<string>(["/"]);
  const segments = pathname.split("/").filter(Boolean);
  let acc = "";
  for (const segment of segments) {
    acc += `/${segment}`;
    paths.add(acc);
  }

  const domains = new Set<string>([""]);
  const cleanHost = hostname.trim();
  if (cleanHost && cleanHost !== "localhost" && !/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost)) {
    const parts = cleanHost.split(".").filter(Boolean);
    if (parts.length >= 2) {
      domains.add(cleanHost);
      domains.add(`.${parts.slice(-2).join(".")}`);
    }
  }

  const directives: string[] = [];
  for (const name of names) {
    for (const path of paths) {
      for (const domain of domains) {
        const domainAttr = domain ? `; domain=${domain}` : "";
        directives.push(`${name}=; expires=${EXPIRES_EPOCH}; max-age=0; path=${path}${domainAttr}`);
      }
    }
  }
  return directives;
}

export function isChunkLoadErrorMessage(message: string | null | undefined): boolean {
  if (!message || typeof message !== "string") return false;
  return (
    message.includes("Failed to fetch dynamically imported module") ||
    message.includes("Importing a module script failed") ||
    message.includes("ChunkLoadError") ||
    message.includes("error loading dynamically imported module")
  );
}

export function notifyAppUpdateAvailable(remoteBuildId?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(APP_UPDATE_EVENT, {
      detail: { buildId: remoteBuildId?.trim() || "update" },
    }),
  );
}

export async function fetchRemoteAppBuildId(): Promise<string | null> {
  if (typeof window === "undefined" || typeof fetch === "undefined") return null;
  try {
    const res = await fetch(`${APP_UPDATE_ENDPOINT}?t=${Date.now()}`, {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        "cache-control": "no-cache, no-store, must-revalidate",
        pragma: "no-cache",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { buildId?: unknown };
    return typeof data.buildId === "string" && data.buildId.trim() ? data.buildId.trim() : null;
  } catch {
    return null;
  }
}

function clearAccessibleCookies(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  try {
    const directives = buildCookieExpirationStrings(
      document.cookie,
      window.location.hostname,
      window.location.pathname,
    );
    for (const directive of directives) {
      document.cookie = directive;
    }
  } catch {
    // Ignore cookie errors in restricted webviews.
  }
}

async function clearServerCookies(): Promise<void> {
  if (typeof window === "undefined" || typeof fetch === "undefined") return;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);
    await fetch(APP_UPDATE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "clear_cookies" }),
      signal: controller.signal,
    }).finally(() => window.clearTimeout(timer));
  } catch {
    // Proceed with hard refresh even if server cookie reset is unreachable.
  }
}

async function clearAllBrowserCaches(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.allSettled(keys.map((key) => window.caches.delete(key)));
  } catch {
    // Ignore Cache Storage errors on restricted contexts.
  }
}

async function resetServiceWorkers(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.allSettled(
      registrations.map(async (reg) => {
        try {
          reg.waiting?.postMessage({ type: "SKIP_WAITING" });
          reg.active?.postMessage({ type: "CLEAR_CACHES" });
        } catch {
          // Ignore postMessage failures before unregistering.
        }
        await reg.unregister();
      }),
    );
  } catch {
    // Ignore service worker cleanup errors on unsupported browsers.
  }
}

function clearTransientSessionFlags(): void {
  if (typeof window === "undefined") return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (
        key &&
        (key.startsWith("chopify_route_recover:") || key === "chopify_mobile_splash_seen")
      ) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore sessionStorage errors in private browsing.
  }
}

/**
 * Clears accessible and server-set cookies, wipes Cache Storage, unregisters
 * stale service workers, and performs a cache-bypassing hard navigation.
 */
export async function performHardAppRefresh(targetBuildId?: string): Promise<void> {
  if (typeof window === "undefined") return;

  setMemoryAuthToken(null);
  clearAccessibleCookies();
  clearTransientSessionFlags();

  await Promise.allSettled([clearServerCookies(), clearAllBrowserCaches(), resetServiceWorkers()]);

  const token = `${targetBuildId?.trim() || "v"}-${Date.now()}`;
  const nextUrl = buildHardRefreshUrl(window.location.href, token);
  window.location.replace(nextUrl);
}

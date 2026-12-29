import type { UserPortalRole } from "./auth-types";

export type DeviceType = "mobile" | "tablet" | "desktop";

export type DeviceSessionRecord = {
  id: string;
  accountId: string;
  role: UserPortalRole;
  deviceName: string;
  deviceType: DeviceType;
  browser: string;
  os: string;
  locationLabel: string;
  ipHint: string;
  signedInAt: string;
  lastActiveAt: string;
  revokedAt: string | null;
  isCurrent?: boolean;
  isActiveNow?: boolean;
};

export type ParsedDeviceInfo = {
  deviceName: string;
  deviceType: DeviceType;
  browser: string;
  os: string;
};

export const SESSION_ACTIVE_NOW_WINDOW_MS = 5 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;

/**
 * Appends a deterministic cache-busting query token (`v`) to remote HTTP(S)
 * profile photo URLs so refreshes across devices always render the newest image
 * rather than a stale browser-cached asset. Data URLs are returned unchanged.
 */
export function withAvatarCacheKey(
  rawUrl: string | null | undefined,
  version?: string | number | null,
): string {
  const url = (rawUrl ?? "").trim();
  if (!url) return "";
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  if (!version) return url;
  const rawVersion = String(version).trim();
  const parsedMs = /^\d+$/.test(rawVersion) ? Number(rawVersion) : Date.parse(rawVersion);
  const cleanVersion = Number.isFinite(parsedMs)
    ? String(parsedMs)
    : rawVersion.replace(/[^A-Za-z0-9_-]/g, "").slice(-18);
  if (!cleanVersion) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return url;
    parsed.searchParams.set("v", cleanVersion);
    return parsed.toString();
  } catch {
    return url;
  }
}

export function parseDeviceInfoFromUserAgent(rawUa: string | null | undefined): ParsedDeviceInfo {
  const ua = (rawUa ?? "").trim();
  if (!ua) {
    return {
      deviceName: "Web browser",
      deviceType: "desktop",
      browser: "Browser",
      os: "Unknown OS",
    };
  }

  // Detect browser
  let browser = "Browser";
  if (/SamsungBrowser\//i.test(ua)) browser = "Samsung Internet";
  else if (/EdgA?\/|EdgiOS\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Edg|OPR|SamsungBrowser/i.test(ua))) {
    browser = "Chrome";
  } else if (/FxiOS\//i.test(ua) || /Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome|CriOS|Android/i.test(ua)) browser = "Safari";
  else if (/Safari\//i.test(ua) && /iPhone|iPad|iPod/i.test(ua)) browser = "Safari";

  // Detect OS & device type
  let os = "Web";
  let deviceLabel = "Web device";
  let deviceType: DeviceType = "desktop";

  if (/iPhone/i.test(ua)) {
    os = "iOS";
    deviceLabel = "iPhone";
    deviceType = "mobile";
  } else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\//i.test(ua))) {
    os = "iPadOS";
    deviceLabel = "iPad";
    deviceType = "tablet";
  } else if (/Android/i.test(ua)) {
    os = "Android";
    const isMobile = /Mobile/i.test(ua);
    deviceType = isMobile ? "mobile" : "tablet";
    const modelMatch = ua.match(/Android\s[\d.]+;\s*([^;)]+?)(?:\sBuild\/|\))/i);
    const rawModel = modelMatch?.[1]?.trim() ?? "";
    const cleanModel =
      rawModel && rawModel !== "K" && rawModel.length >= 3 && rawModel.length <= 28 ? rawModel : "";
    deviceLabel = cleanModel || (isMobile ? "Android phone" : "Android tablet");
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = "macOS";
    deviceLabel = "Mac";
    deviceType = "desktop";
  } else if (/Windows NT/i.test(ua)) {
    os = "Windows";
    deviceLabel = "Windows PC";
    deviceType = "desktop";
  } else if (/CrOS/i.test(ua)) {
    os = "ChromeOS";
    deviceLabel = "Chromebook";
    deviceType = "desktop";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
    deviceLabel = "Linux PC";
    deviceType = "desktop";
  }

  return {
    deviceName: `${deviceLabel} · ${browser}`,
    deviceType,
    browser,
    os,
  };
}

export function maskClientIp(rawIp: string | null | undefined): string {
  const first = (rawIp ?? "").split(",")[0]?.trim() ?? "";
  if (!first) return "";
  if (first === "::1" || first === "127.0.0.1" || first === "::ffff:127.0.0.1") {
    return "Local device";
  }
  const cleanV4 = first.startsWith("::ffff:") ? first.slice(7) : first;
  const v4Parts = cleanV4.split(".");
  if (v4Parts.length === 4 && v4Parts.every((p) => /^\d{1,3}$/.test(p))) {
    return `${v4Parts[0]}.${v4Parts[1]}.*.*`;
  }
  if (first.includes(":")) {
    const v6Parts = first.split(":").filter(Boolean);
    if (v6Parts.length >= 2) {
      return `${v6Parts[0]}:${v6Parts[1]}:*:*`;
    }
  }
  return "";
}

export function formatSessionLocation(input: {
  city?: string | null;
  region?: string | null;
  country?: string | null;
}): string {
  const decodeSafe = (val: string | null | undefined): string => {
    const trimmed = (val ?? "").trim();
    if (!trimmed) return "";
    try {
      return decodeURIComponent(trimmed).trim().slice(0, 48);
    } catch {
      return trimmed.slice(0, 48);
    }
  };
  const city = decodeSafe(input.city);
  const region = decodeSafe(input.region);
  const country = decodeSafe(input.country).toUpperCase();

  if (city && country) return `${city}, ${country}`;
  if (city && region) return `${city}, ${region}`;
  if (city) return city;
  if (country === "GH") return "Ghana";
  if (country) return country;
  return "Web session";
}

export function isSessionActiveNow(
  session: Pick<DeviceSessionRecord, "lastActiveAt" | "revokedAt">,
  nowMs = Date.now(),
): boolean {
  if (session.revokedAt) return false;
  const ts = Date.parse(session.lastActiveAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= SESSION_ACTIVE_NOW_WINDOW_MS;
}

export function sortDeviceSessions(
  sessions: DeviceSessionRecord[],
  currentSessionId: string | null | undefined,
  nowMs = Date.now(),
): DeviceSessionRecord[] {
  return [...sessions]
    .map((item) => ({
      ...item,
      isCurrent: Boolean(currentSessionId && item.id === currentSessionId),
      isActiveNow: isSessionActiveNow(item, nowMs),
    }))
    .sort((a, b) => {
      if (a.isCurrent && !b.isCurrent) return -1;
      if (!a.isCurrent && b.isCurrent) return 1;
      const aRevoked = Boolean(a.revokedAt);
      const bRevoked = Boolean(b.revokedAt);
      if (!aRevoked && bRevoked) return -1;
      if (aRevoked && !bRevoked) return 1;
      return Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt);
    });
}

export function formatRelativeSessionTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Recently";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function maskEmailAddress(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) return `${local[0] ?? "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

export function validateNewPasswordInput(input: {
  newPassword: string;
  confirmPassword: string;
  currentPassword?: string;
  requireCurrentPassword?: boolean;
}): { ok: true } | { ok: false; message: string } {
  if (input.requireCurrentPassword && !(input.currentPassword ?? "").trim()) {
    return { ok: false, message: "Enter your current password." };
  }
  if (!input.newPassword || input.newPassword.length < 8) {
    return { ok: false, message: "New password must be at least 8 characters." };
  }
  if (input.newPassword.length > 128) {
    return { ok: false, message: "New password must be 128 characters or fewer." };
  }
  if (input.newPassword !== input.confirmPassword) {
    return { ok: false, message: "Passwords do not match. Check both fields and try again." };
  }
  if (input.requireCurrentPassword && input.currentPassword === input.newPassword) {
    return { ok: false, message: "Choose a new password that is different from your current one." };
  }
  return { ok: true };
}

export function buildPasswordResetUrl(baseUrl: string, rawToken: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, "") || "https://chopify.shop";
  const url = new URL("/reset-password", `${cleanBase}/`);
  url.searchParams.set("token", rawToken);
  return url.toString();
}

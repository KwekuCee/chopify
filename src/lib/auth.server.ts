import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import type { Database, Json } from "@/integrations/supabase/types";
import type {
  AccountProfile,
  AdminTotpStatus,
  AuthSessionPayload,
  CourierProfileData,
  CustomerPreferences,
  PortalRole,
  UserPortalRole,
  VendorProfileData,
  WelcomeEmailResult,
} from "./auth-types";
import { AUTH_SESSION_TTL_SECONDS } from "./auth-types";
import {
  canUseGoogleSignIn,
  canUsePasswordSignIn,
  requiresPasswordForProfileSave,
} from "./social-auth-rules";
import {
  formatSavedOfficeAddress,
  getPrimarySavedDeliverySpot,
  normalizeSavedSpotField,
} from "./delivery-office";
import type { SavedDeliverySpot } from "./growth";
import {
  formatSupabaseDbError,
  getSupabaseAdminClient,
  resolveSupabaseAdminEnv,
} from "./supabase-admin.server";
import { recordNotificationDeliveryLog } from "./notifications-log.server";
import { formatWhatsappOtpMessage, shouldAttemptWhatsappForBatch } from "./whatsapp";
import {
  resolveWasenderConfig,
  sendWasenderWhatsappBatch,
  sendWasenderWhatsappMessage,
} from "./whatsapp.server";

import {
  buildPasswordResetUrl,
  formatSessionLocation,
  maskClientIp,
  maskEmailAddress,
  parseDeviceInfoFromUserAgent,
  PASSWORD_RESET_TTL_MS,
  sortDeviceSessions,
  validateNewPasswordInput,
  type DeviceSessionRecord,
} from "./account-sync";

export type RequestDeviceMeta = {
  userAgent?: string | null;
  ip?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
};

type StoredPasswordResetToken = {
  id: string;
  accountId: string;
  email: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
};

type TrustedGoogleDeviceRecord = {
  deviceHash: string;
  sessionId?: string | null;
  verifiedAt: string;
  lastUsedAt: string;
};

type StoredAccount = AccountProfile & {
  passwordHash: string | null;
  authUserId?: string | null;
  deviceSessions?: DeviceSessionRecord[];
  passwordResets?: StoredPasswordResetToken[];
  trustedGoogleDevices?: TrustedGoogleDeviceRecord[];
};

type OtpChallenge = {
  role: UserPortalRole;
  phone: string;
  fullName: string;
  salt: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  lockedUntil: number | null;
  lastRequestedAt?: number;
  windowStartAt?: number;
  requestCount?: number;
};

type AdminAuthRecord = {
  username: "admin";
  totpSecretBase32: string;
  enrolled: boolean;
  lastUsedStep: number | null;
  failedAttempts: number;
  lockedUntil: number | null;
  recoveryPasscodeHash?: string | null;
};

type AuthDatabase = {
  sessionSecret?: string;
  accounts: StoredAccount[];
  otpChallenges: Record<string, OtpChallenge>;
  admin: AdminAuthRecord;
};

type TokenClaims = {
  sub: string;
  role: PortalRole;
  temporary: boolean;
  sid?: string;
  exp: number;
};

type PortalAccountRow = Database["public"]["Tables"]["portal_accounts"]["Row"];
type OtpChallengeRow = Database["public"]["Tables"]["otp_challenges"]["Row"];
type AdminAuthRow = Database["public"]["Tables"]["admin_auth_settings"]["Row"];

const DATA_DIR = path.resolve(process.cwd(), ".data");
const DATA_FILE = path.resolve(DATA_DIR, "chopify-auth.json");
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const globalAuthStore = globalThis as typeof globalThis & {
  __chopifySessionSecret?: string;
  __chopifyOtpRequestRateMap?: Map<
    string,
    { lastRequestedAt: number; windowStartAt: number; count: number }
  >;
  __chopifyResetRateMap?: Map<
    string,
    { lastRequestedAt: number; windowStartAt: number; count: number }
  >;
};
const otpRequestRateMap =
  globalAuthStore.__chopifyOtpRequestRateMap ??
  (globalAuthStore.__chopifyOtpRequestRateMap = new Map());
const passwordResetRateMap =
  globalAuthStore.__chopifyResetRateMap ?? (globalAuthStore.__chopifyResetRateMap = new Map());

function cleanEnvSecret(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
}

function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31] ?? "";
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31] ?? "";
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpCode(secretBase32: string, step: number): string {
  const key = decodeBase32(secretBase32);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step), 0);
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

function verifyTotpCode(secretBase32: string, code: string): { valid: boolean; step: number } {
  const clean = code.replace(/\D/g, "");
  if (clean.length !== 6) return { valid: false, step: 0 };
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  // Allow +/- 90 seconds clock drift and permit re-login within the same 30s window
  for (const delta of [0, -1, 1, -2, 2, -3, 3]) {
    const candidateStep = currentStep + delta;
    const expected = generateTotpCode(secretBase32, candidateStep);
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(clean, "utf8");
    if (a.length === b.length && timingSafeEqual(a, b)) {
      return { valid: true, step: candidateStep };
    }
  }
  return { valid: false, step: 0 };
}

function defaultDatabase(): AuthDatabase {
  return {
    sessionSecret: randomBytes(32).toString("hex"),
    accounts: [],
    otpChallenges: {},
    admin: {
      username: "admin",
      totpSecretBase32: encodeBase32(randomBytes(20)),
      enrolled: false,
      lastUsedStep: null,
      failedAttempts: 0,
      lockedUntil: null,
    },
  };
}

let memoryDb: AuthDatabase | null = null;
let memoryDbMtimeMs = -1;

function readDb(): AuthDatabase {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const stat = fs.statSync(DATA_FILE);
      if (memoryDb && memoryDbMtimeMs === stat.mtimeMs) {
        return memoryDb;
      }
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<AuthDatabase>;
      const fallback = defaultDatabase();
      memoryDb = {
        sessionSecret: parsed.sessionSecret || fallback.sessionSecret!,
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        otpChallenges:
          parsed.otpChallenges && typeof parsed.otpChallenges === "object"
            ? parsed.otpChallenges
            : {},
        admin: parsed.admin && parsed.admin.totpSecretBase32 ? parsed.admin : fallback.admin,
      };
      memoryDbMtimeMs = stat.mtimeMs;
      return memoryDb;
    }
  } catch {
    // Fall back to fresh in-memory store if disk is unreadable
  }
  if (memoryDb) return memoryDb;
  memoryDb = defaultDatabase();
  writeDb(memoryDb);
  return memoryDb;
}

function writeDb(db: AuthDatabase): void {
  memoryDb = db;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const target = path.resolve(DATA_DIR, "chopify-auth.json");
    if (!target.startsWith(DATA_DIR + path.sep)) return;
    fs.writeFileSync(target, JSON.stringify(db, null, 2), "utf8");
    memoryDbMtimeMs = fs.statSync(target).mtimeMs;
  } catch {
    // Ignore filesystem persistence failure in read-only environments
  }
}

function getSessionSigningSecret(): string {
  const envSecret = cleanEnvSecret(process.env["AUTH_SESSION_SECRET"]);
  if (envSecret) return envSecret;

  const serviceRoleKey = cleanEnvSecret(process.env["SUPABASE_SERVICE_ROLE_KEY"]);
  if (serviceRoleKey) {
    if (process.env["NODE_ENV"] === "production") {
      console.warn(
        "[Chopify Security] AUTH_SESSION_SECRET is not set; deriving session key from SUPABASE_SERVICE_ROLE_KEY. Set a dedicated AUTH_SESSION_SECRET env var.",
      );
    }
    return createHmac("sha256", serviceRoleKey)
      .update("chopify-portal-session-signing-v1")
      .digest("hex");
  }

  if (process.env["NODE_ENV"] === "production") {
    throw new Error(
      "AUTH_SESSION_SECRET must be set in production so user sessions remain valid across server instances.",
    );
  }

  const db = readDb();
  if (db.sessionSecret) return db.sessionSecret;

  if (!globalAuthStore.__chopifySessionSecret) {
    globalAuthStore.__chopifySessionSecret = randomBytes(32).toString("hex");
  }
  return globalAuthStore.__chopifySessionSecret;
}

export function normalizeGhanaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("2330") && digits.length >= 13) {
    return `+233${digits.slice(4, 13)}`;
  }
  if (digits.startsWith("233") && digits.length >= 12) {
    return `+${digits.slice(0, 12)}`;
  }
  if (digits.startsWith("0") && digits.length >= 10) {
    return `+233${digits.slice(1, 10)}`;
  }
  if (digits.length === 9) {
    return `+233${digits}`;
  }
  return digits.length >= 9 ? `+233${digits.slice(-9)}` : "";
}

export function toGhanaLocalPhone(e164OrRaw: string): string {
  const normalized = normalizeGhanaPhone(e164OrRaw);
  if (normalized.startsWith("+233") && normalized.length >= 13) {
    return `0${normalized.slice(4)}`;
  }
  return e164OrRaw.replace(/\D/g, "");
}

function asUserPortalRole(role: string): UserPortalRole {
  if (role === "vendor" || role === "courier") return role;
  return "customer";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeSavedDeliverySpots(raw: unknown): SavedDeliverySpot[] {
  if (!Array.isArray(raw)) return [];
  const spots: SavedDeliverySpot[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item["id"] === "string" ? item["id"].trim().slice(0, 64) : "";
    const label = normalizeSavedSpotField(
      typeof item["label"] === "string" ? item["label"] : "",
      40,
    );
    const dropPoint = normalizeSavedSpotField(
      typeof item["dropPoint"] === "string" ? item["dropPoint"] : "",
      120,
    );
    if (!id || !label || !dropPoint || seen.has(id)) continue;
    seen.add(id);
    const department = normalizeSavedSpotField(
      typeof item["department"] === "string" ? item["department"] : "",
      60,
    );
    const officeFloor = normalizeSavedSpotField(
      typeof item["officeFloor"] === "string" ? item["officeFloor"] : "",
      30,
    );
    const officeRoom = normalizeSavedSpotField(
      typeof item["officeRoom"] === "string" ? item["officeRoom"] : "",
      30,
    );
    const notes = normalizeSavedSpotField(
      typeof item["notes"] === "string" ? item["notes"] : "",
      120,
    );
    const createdAt =
      typeof item["createdAt"] === "string" && item["createdAt"].trim()
        ? item["createdAt"].trim()
        : new Date().toISOString();
    spots.push({
      id,
      label,
      deliveryType: item["deliveryType"] === "handover_point" ? "handover_point" : "office",
      dropPoint,
      ...(department ? { department } : {}),
      ...(officeFloor ? { officeFloor } : {}),
      ...(officeRoom ? { officeRoom } : {}),
      ...(notes ? { notes } : {}),
      createdAt,
    });
    if (spots.length >= 8) break;
  }
  return spots;
}

function mapPortalRowToStoredAccount(row: PortalAccountRow): StoredAccount {
  const prefsRaw = isRecord(row.customer_preferences) ? row.customer_preferences : null;
  const cleanPhotoUrl = prefsRaw ? sanitizeCourierPhotoUrl(prefsRaw["profilePhotoUrl"]) : undefined;
  const savedDeliverySpots = prefsRaw
    ? sanitizeSavedDeliverySpots(prefsRaw["savedDeliverySpots"])
    : [];
  const primaryDeliverySpotId =
    prefsRaw &&
    typeof prefsRaw["primaryDeliverySpotId"] === "string" &&
    prefsRaw["primaryDeliverySpotId"].trim()
      ? prefsRaw["primaryDeliverySpotId"].trim()
      : undefined;
  const customerPreferences: CustomerPreferences | undefined = prefsRaw
    ? {
        ...(prefsRaw["defaultDeliveryType"] === "handover_point" ||
        prefsRaw["defaultDeliveryType"] === "office"
          ? { defaultDeliveryType: prefsRaw["defaultDeliveryType"] }
          : {}),
        ...(typeof prefsRaw["defaultHandoverPointId"] === "string"
          ? { defaultHandoverPointId: prefsRaw["defaultHandoverPointId"] }
          : {}),
        ...(typeof prefsRaw["defaultDropPoint"] === "string"
          ? { defaultDropPoint: prefsRaw["defaultDropPoint"] }
          : row.default_drop_point
            ? { defaultDropPoint: row.default_drop_point }
            : {}),
        ...(typeof prefsRaw["savedOfficeAddress"] === "string"
          ? { savedOfficeAddress: prefsRaw["savedOfficeAddress"] }
          : row.saved_office_address
            ? { savedOfficeAddress: row.saved_office_address }
            : {}),
        ...(savedDeliverySpots.length > 0 ? { savedDeliverySpots } : {}),
        ...(primaryDeliverySpotId ? { primaryDeliverySpotId } : {}),
        ...(cleanPhotoUrl ? { profilePhotoUrl: cleanPhotoUrl } : {}),
      }
    : row.default_drop_point || row.saved_office_address
      ? {
          ...(row.default_drop_point ? { defaultDropPoint: row.default_drop_point } : {}),
          ...(row.saved_office_address ? { savedOfficeAddress: row.saved_office_address } : {}),
        }
      : undefined;

  const vendorProfile = isRecord(row.vendor_profile)
    ? (row.vendor_profile as unknown as VendorProfileData)
    : undefined;
  const courierProfile = isRecord(row.courier_profile)
    ? (row.courier_profile as unknown as CourierProfileData)
    : undefined;

  const authMetaRaw = prefsRaw && isRecord(prefsRaw["__authMeta"]) ? prefsRaw["__authMeta"] : null;
  const authProvider: "phone" | "google" | undefined =
    authMetaRaw?.["authProvider"] === "google"
      ? "google"
      : authMetaRaw?.["authProvider"] === "phone"
        ? "phone"
        : undefined;
  const socialLoginEnabled =
    typeof authMetaRaw?.["socialLoginEnabled"] === "boolean"
      ? authMetaRaw["socialLoginEnabled"]
      : undefined;
  const socialLoginDisabledAt =
    typeof authMetaRaw?.["socialLoginDisabledAt"] === "string" &&
    authMetaRaw["socialLoginDisabledAt"].trim()
      ? authMetaRaw["socialLoginDisabledAt"].trim()
      : undefined;
  const googleEmailVerified =
    typeof authMetaRaw?.["googleEmailVerified"] === "boolean"
      ? authMetaRaw["googleEmailVerified"]
      : undefined;
  const rawTrustedGoogleDevices =
    authMetaRaw && Array.isArray(authMetaRaw["trustedGoogleDevices"])
      ? (authMetaRaw["trustedGoogleDevices"] as unknown[]).filter(
          (item): item is TrustedGoogleDeviceRecord =>
            isRecord(item) &&
            typeof item["deviceHash"] === "string" &&
            item["deviceHash"].length === 64 &&
            typeof item["verifiedAt"] === "string" &&
            typeof item["lastUsedAt"] === "string",
        )
      : undefined;

  const rawDeviceSessions =
    prefsRaw && Array.isArray(prefsRaw["__deviceSessions"])
      ? (prefsRaw["__deviceSessions"] as unknown[]).filter(
          (item): item is DeviceSessionRecord =>
            isRecord(item) &&
            typeof item["id"] === "string" &&
            typeof item["accountId"] === "string",
        )
      : undefined;
  const rawPasswordResets =
    prefsRaw && Array.isArray(prefsRaw["__passwordResets"])
      ? (prefsRaw["__passwordResets"] as unknown[]).filter(
          (item): item is StoredPasswordResetToken =>
            isRecord(item) &&
            typeof item["tokenHash"] === "string" &&
            typeof item["expiresAt"] === "string",
        )
      : undefined;

  return {
    id: row.id,
    authUserId: row.auth_user_id,
    role: asUserPortalRole(row.role),
    fullName: row.full_name,
    fullNameLocked: row.full_name_locked,
    phone: row.phone,
    email: row.email,
    passwordHash: row.password_hash,
    passwordSet: row.password_set,
    profileCompleted: row.profile_completed,
    onboardingStatus: row.onboarding_status === "active" ? "active" : "temporary",
    ...(authProvider ? { authProvider } : {}),
    ...(socialLoginEnabled !== undefined ? { socialLoginEnabled } : {}),
    ...(socialLoginDisabledAt ? { socialLoginDisabledAt } : {}),
    ...(googleEmailVerified !== undefined ? { googleEmailVerified } : {}),
    ...(rawTrustedGoogleDevices && rawTrustedGoogleDevices.length > 0
      ? { trustedGoogleDevices: rawTrustedGoogleDevices }
      : {}),
    ...(row.welcome_email_sent_at ? { welcomeEmailSentAt: row.welcome_email_sent_at } : {}),
    ...(customerPreferences && Object.keys(customerPreferences).length > 0
      ? { customerPreferences }
      : {}),
    ...(vendorProfile ? { vendorProfile } : {}),
    ...(courierProfile ? { courierProfile } : {}),
    ...(rawDeviceSessions && rawDeviceSessions.length > 0
      ? { deviceSessions: rawDeviceSessions }
      : {}),
    ...(rawPasswordResets && rawPasswordResets.length > 0
      ? { passwordResets: rawPasswordResets }
      : {}),
    updatedAt: row.updated_at,
  };
}

function mapStoredAccountToRow(
  account: StoredAccount,
): Database["public"]["Tables"]["portal_accounts"]["Insert"] {
  const authMeta: Record<string, unknown> = {};
  if (account.authProvider) authMeta["authProvider"] = account.authProvider;
  if (account.socialLoginEnabled !== undefined) {
    authMeta["socialLoginEnabled"] = account.socialLoginEnabled;
  }
  if (account.socialLoginDisabledAt) {
    authMeta["socialLoginDisabledAt"] = account.socialLoginDisabledAt;
  }
  if (account.googleEmailVerified !== undefined) {
    authMeta["googleEmailVerified"] = account.googleEmailVerified;
  }
  if (account.trustedGoogleDevices && account.trustedGoogleDevices.length > 0) {
    authMeta["trustedGoogleDevices"] = account.trustedGoogleDevices.slice(0, 20);
  }
  const mergedCustomerPreferences: Record<string, unknown> = {
    ...(account.customerPreferences ?? {}),
    ...(Object.keys(authMeta).length > 0 ? { __authMeta: authMeta } : {}),
    ...(account.deviceSessions && account.deviceSessions.length > 0
      ? { __deviceSessions: account.deviceSessions.slice(0, 20) }
      : {}),
    ...(account.passwordResets && account.passwordResets.length > 0
      ? { __passwordResets: account.passwordResets.slice(0, 6) }
      : {}),
  };

  return {
    id: account.id,
    auth_user_id: account.authUserId ?? null,
    role: account.role,
    full_name: account.fullName,
    full_name_locked: account.fullNameLocked,
    phone: account.phone,
    email: account.email.toLowerCase(),
    password_hash: account.passwordHash,
    password_set: account.passwordSet,
    profile_completed: account.profileCompleted,
    onboarding_status: account.onboardingStatus,
    welcome_email_sent_at: account.welcomeEmailSentAt ?? null,
    default_drop_point:
      account.customerPreferences?.defaultDropPoint || "Parliament House · Main gate",
    saved_office_address: account.customerPreferences?.savedOfficeAddress || "",
    customer_preferences: mergedCustomerPreferences as unknown as NonNullable<Json>,
    vendor_profile: (account.vendorProfile ?? null) as unknown as Json | null,
    courier_profile: (account.courierProfile ?? null) as unknown as Json | null,
    updated_at: account.updatedAt,
  };
}

function mapOtpRow(row: OtpChallengeRow): OtpChallenge {
  const extended = row as OtpChallengeRow & {
    last_requested_at?: number | null;
    window_start_at?: number | null;
    request_count?: number | null;
  };
  return {
    role: asUserPortalRole(row.role),
    phone: row.phone,
    fullName: row.full_name,
    salt: row.salt,
    codeHash: row.code_hash,
    expiresAt: row.expires_at,
    attempts: row.attempts,
    lockedUntil: row.locked_until,
    ...(typeof extended.last_requested_at === "number"
      ? { lastRequestedAt: extended.last_requested_at }
      : {}),
    ...(typeof extended.window_start_at === "number"
      ? { windowStartAt: extended.window_start_at }
      : {}),
    ...(typeof extended.request_count === "number" ? { requestCount: extended.request_count } : {}),
  };
}

function mapAdminRow(row: AdminAuthRow): AdminAuthRecord {
  return {
    username: "admin",
    totpSecretBase32: row.totp_secret_base32,
    enrolled: row.enrolled,
    lastUsedStep: row.last_used_step,
    failedAttempts: row.failed_attempts,
    lockedUntil: row.locked_until,
    recoveryPasscodeHash: row.recovery_passcode_hash,
  };
}

async function syncPartnerTablesInSupabase(account: StoredAccount): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) return;

  if (account.role === "vendor" && account.vendorProfile) {
    const vp = account.vendorProfile;
    const { data: existingVendor } = await supabase
      .from("vendors")
      .select("id, is_open, billing_status, rating, review_count, commission_bps")
      .eq("id", account.id)
      .maybeSingle();
    const preservedOpen = existingVendor ? Boolean(existingVendor.is_open) : false;
    const preservedBillingStatus = existingVendor?.billing_status || "active";
    const preservedRating =
      typeof existingVendor?.rating === "number" && Number.isFinite(existingVendor.rating)
        ? existingVendor.rating
        : 5.0;
    const preservedReviewCount =
      typeof existingVendor?.review_count === "number" &&
      Number.isFinite(existingVendor.review_count)
        ? existingVendor.review_count
        : 0;
    const preservedCommissionBps =
      typeof existingVendor?.commission_bps === "number" &&
      Number.isFinite(existingVendor.commission_bps)
        ? existingVendor.commission_bps
        : 800;
    await supabase.from("vendors").upsert(
      {
        id: account.id,
        owner_user_id: account.authUserId ?? null,
        owner_name: account.fullName,
        name: vp.shopName.trim(),
        description:
          vp.shopDescription.trim() || `${vp.cuisine || "Ghanaian"} lunch kitchen on Chopify.`,
        cuisine: vp.cuisine.trim() || "Ghanaian local",
        phone: account.phone,
        momo_number: vp.momoNumber.trim() || account.phone,
        momo_account_name: vp.momoAccountName.trim() || account.fullName,
        shop_address: vp.shopAddress.trim(),
        shop_place_id: vp.shopPlaceId.trim(),
        shop_lat: vp.shopLat,
        shop_lng: vp.shopLng,
        menu_mode: vp.menuMode,
        daily_capacity: Math.max(1, vp.dailyCapacity || 40),
        opening_hours: vp.openingHours.trim() || "08:00 - 15:00",
        hygiene_cert_number: vp.hygieneCertNumber.trim(),
        hygiene_cert_expiry: vp.hygieneCertExpiry.trim() || null,
        is_demo: false,
        is_open: preservedOpen,
        billing_status: preservedBillingStatus,
        rating: preservedRating,
        review_count: preservedReviewCount,
        commission_bps: preservedCommissionBps,
        updated_at: account.updatedAt,
      },
      { onConflict: "id" },
    );

    const payoutMode = vp.payoutMode === "instant_momo" ? "instant_momo" : "korapay_next_day";
    const momoNetwork =
      vp.momoNetwork === "mtn" || vp.momoNetwork === "telecel" || vp.momoNetwork === "airteltigo"
        ? vp.momoNetwork
        : "";
    try {
      const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
      if (url && serviceRoleKey) {
        const headers = new Headers({
          apikey: serviceRoleKey,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        });
        if (!serviceRoleKey.startsWith("sb_secret_")) {
          headers.set("Authorization", `Bearer ${serviceRoleKey}`);
        }
        await fetch(`${url}/rest/v1/vendors?id=eq.${encodeURIComponent(account.id)}`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            payout_mode: payoutMode,
            momo_network: momoNetwork,
          }),
        });
      }
    } catch {
      // Safe no-op before v5 SQL payout columns are applied
    }
  }

  if (account.role === "courier") {
    const cp = account.courierProfile;
    const { data: existingCourier } = await supabase
      .from("couriers")
      .select("id, status")
      .eq("account_id", account.id)
      .maybeSingle();

    const preservedStatus =
      existingCourier?.status === "active" || existingCourier?.status === "suspended"
        ? existingCourier.status
        : "pending";

    const payload: Omit<Database["public"]["Tables"]["couriers"]["Insert"], "id"> = {
      account_id: account.id,
      user_id: account.authUserId ?? null,
      full_name: account.fullName || "Registered Courier",
      phone: account.phone,
      email: account.email,
      vehicle_type: cp?.vehicleType ?? "motorbike",
      plate_number: cp?.plateNumber ?? "",
      ghana_card_id: cp?.ghanaCardId ?? "",
      momo_number: cp?.momoNumber ?? account.phone,
      guarantor_name: cp?.guarantorName ?? "",
      guarantor_phone: cp?.guarantorPhone ?? "",
      preferred_zone: cp?.preferredZone ?? "Parliament House",
      profile_photo_url: sanitizeCourierPhotoUrl(cp?.profilePhotoUrl) ?? "",
      status: preservedStatus,
      updated_at: account.updatedAt,
    };

    if (existingCourier?.id) {
      await supabase.from("couriers").update(payload).eq("id", existingCourier.id);
    } else {
      await supabase.from("couriers").insert(payload);
    }

    // Best-effort sync of v12 two-tier dispatch fields when columns exist.
    const tierPayload: Record<string, unknown> = {
      courier_tier: cp?.courierTier ?? "outside_rider",
      assigned_institution_id: cp?.assignedInstitutionId ?? null,
      assigned_gate_ids: cp?.assignedGateIds ?? [],
      institution_access_note: cp?.institutionAccessNote ?? "",
      operating_zones: cp?.operatingZones ?? [],
    };
    try {
      const { error: tierErr } = await supabase
        .from("couriers")
        .update(tierPayload as never)
        .eq("account_id", account.id);
      if (tierErr && !/column .* does not exist|schema cache/i.test(tierErr.message || "")) {
        console.warn("[Chopify] Courier two-tier column sync failed:", tierErr.message);
      }
    } catch {
      // Safe no-op before v12 SQL migration is applied
    }
  }
}

async function ensureSupabaseAuthUser(
  account: StoredAccount,
  password: string,
): Promise<string | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase || !account.email || !password) return account.authUserId ?? null;
  try {
    if (account.authUserId) {
      await supabase.auth.admin.updateUserById(account.authUserId, {
        email: account.email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: account.fullName,
          phone: account.phone,
          role: account.role,
        },
      });
      return account.authUserId;
    }

    const { data, error } = await supabase.auth.admin.createUser({
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: account.fullName,
        phone: account.phone,
        role: account.role,
      },
    });
    if (!error && data.user?.id) {
      return data.user.id;
    }
  } catch {
    // Non-blocking: portal_accounts remains the source of truth for phone/email password auth
  }
  return account.authUserId ?? null;
}

async function getChallengeFromStore(key: string): Promise<OtpChallenge | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readDb().otpChallenges[key] ?? null;
  }

  const { data, error } = await supabase
    .from("otp_challenges")
    .select("*")
    .eq("challenge_key", key)
    .maybeSingle();

  if (error) {
    throw formatSupabaseDbError("otp_challenges", error);
  }
  return data ? mapOtpRow(data) : null;
}

async function saveChallengeToStore(key: string, challenge: OtpChallenge): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const db = readDb();
    db.otpChallenges[key] = challenge;
    writeDb(db);
    return;
  }

  const baseRow = {
    challenge_key: key,
    role: challenge.role,
    phone: challenge.phone,
    full_name: challenge.fullName,
    salt: challenge.salt,
    code_hash: challenge.codeHash,
    expires_at: challenge.expiresAt,
    attempts: challenge.attempts,
    locked_until: challenge.lockedUntil,
    updated_at: new Date().toISOString(),
  };
  const extendedRow = {
    ...baseRow,
    ...(typeof challenge.lastRequestedAt === "number"
      ? { last_requested_at: challenge.lastRequestedAt }
      : {}),
    ...(typeof challenge.windowStartAt === "number"
      ? { window_start_at: challenge.windowStartAt }
      : {}),
    ...(typeof challenge.requestCount === "number"
      ? { request_count: challenge.requestCount }
      : {}),
  };

  let { error } = await supabase
    .from("otp_challenges")
    .upsert(extendedRow as never, { onConflict: "challenge_key" });
  if (error && /column .* does not exist|schema cache/i.test(error.message || "")) {
    // Graceful fallback before v12 SQL migration adds OTP rate-limit columns
    ({ error } = await supabase
      .from("otp_challenges")
      .upsert(baseRow, { onConflict: "challenge_key" }));
  }
  if (error) {
    throw formatSupabaseDbError("otp_challenges", error);
  }
}

async function deleteChallengeFromStore(key: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const db = readDb();
    delete db.otpChallenges[key];
    writeDb(db);
    return;
  }

  const { error } = await supabase.from("otp_challenges").delete().eq("challenge_key", key);
  if (error) {
    throw formatSupabaseDbError("otp_challenges", error);
  }
}

async function findAccountByIdInStore(id: string): Promise<StoredAccount | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readDb().accounts.find((a) => a.id === id) ?? null;
  }

  const { data, error } = await supabase
    .from("portal_accounts")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw formatSupabaseDbError("portal_accounts", error);
  }
  return data ? mapPortalRowToStoredAccount(data) : null;
}

async function findAccountByRoleAndPhoneInStore(
  role: UserPortalRole,
  normalizedPhone: string,
): Promise<StoredAccount | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readDb().accounts.find((a) => a.role === role && a.phone === normalizedPhone) ?? null;
  }

  const { data, error } = await supabase
    .from("portal_accounts")
    .select("*")
    .eq("role", role)
    .eq("phone", normalizedPhone)
    .maybeSingle();
  if (error) {
    throw formatSupabaseDbError("portal_accounts", error);
  }
  return data ? mapPortalRowToStoredAccount(data) : null;
}

async function findAccountByRoleAndEmailInStore(
  role: UserPortalRole,
  emailLower: string,
): Promise<StoredAccount | null> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return (
      readDb().accounts.find((a) => a.role === role && a.email.toLowerCase() === emailLower) ?? null
    );
  }

  const { data, error } = await supabase
    .from("portal_accounts")
    .select("*")
    .eq("role", role)
    .ilike("email", emailLower)
    .maybeSingle();
  if (error) {
    throw formatSupabaseDbError("portal_accounts", error);
  }
  return data ? mapPortalRowToStoredAccount(data) : null;
}

async function findAccountsForLoginInStore(params: {
  role: UserPortalRole;
  isEmail: boolean;
  emailLower: string;
  normalizedPhone: string;
}): Promise<{ matchingRole: StoredAccount[]; otherRoles: StoredAccount[] }> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const db = readDb();
    const matches = db.accounts.filter((a) => {
      if (params.isEmail) {
        return Boolean(a.email) && a.email.toLowerCase() === params.emailLower;
      }
      return Boolean(params.normalizedPhone) && a.phone === params.normalizedPhone;
    });
    return {
      matchingRole: matches.filter((a) => a.role === params.role),
      otherRoles: matches.filter((a) => a.role !== params.role),
    };
  }

  const query = supabase
    .from("portal_accounts")
    .select("*")
    .in("role", ["customer", "vendor", "courier"]);

  const { data, error } = params.isEmail
    ? await query.ilike("email", params.emailLower)
    : await query.eq("phone", params.normalizedPhone);

  if (error) {
    throw formatSupabaseDbError("portal_accounts", error);
  }
  const accounts = (data ?? []).map(mapPortalRowToStoredAccount);
  return {
    matchingRole: accounts.filter((a) => a.role === params.role),
    otherRoles: accounts.filter((a) => a.role !== params.role),
  };
}

async function checkPhoneOrEmailConflict(params: {
  excludeId: string;
  role: UserPortalRole;
  phone?: string;
  emailLower?: string;
}): Promise<{ phoneConflict: boolean; emailConflict: boolean }> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const accounts = readDb().accounts;
    return {
      phoneConflict: Boolean(
        params.phone &&
        accounts.some(
          (other) =>
            other.id !== params.excludeId &&
            other.role === params.role &&
            other.phone === params.phone,
        ),
      ),
      emailConflict: Boolean(
        params.emailLower &&
        accounts.some(
          (other) =>
            other.id !== params.excludeId &&
            other.role === params.role &&
            other.email.toLowerCase() === params.emailLower,
        ),
      ),
    };
  }

  let phoneConflict = false;
  if (params.phone) {
    const { data, error } = await supabase
      .from("portal_accounts")
      .select("id")
      .eq("role", params.role)
      .eq("phone", params.phone)
      .neq("id", params.excludeId)
      .limit(1);
    if (error) throw formatSupabaseDbError("portal_accounts", error);
    phoneConflict = Boolean(data && data.length > 0);
  }

  let emailConflict = false;
  if (params.emailLower) {
    const { data, error } = await supabase
      .from("portal_accounts")
      .select("id")
      .eq("role", params.role)
      .ilike("email", params.emailLower)
      .neq("id", params.excludeId)
      .limit(1);
    if (error) throw formatSupabaseDbError("portal_accounts", error);
    emailConflict = Boolean(data && data.length > 0);
  }

  return { phoneConflict, emailConflict };
}

async function saveAccountToStore(account: StoredAccount): Promise<StoredAccount> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const db = readDb();
    const idx = db.accounts.findIndex((a) => a.id === account.id);
    if (idx >= 0) {
      db.accounts[idx] = account;
    } else {
      db.accounts.push(account);
    }
    writeDb(db);
    return account;
  }

  const rowPayload = mapStoredAccountToRow(account);
  const { data, error } = await supabase
    .from("portal_accounts")
    .upsert(rowPayload, { onConflict: "id" })
    .select("*")
    .single();
  if (error) {
    throw formatSupabaseDbError("portal_accounts", error);
  }

  const saved = mapPortalRowToStoredAccount(data);
  await syncPartnerTablesInSupabase(saved);
  return saved;
}

async function loadAdminAuthFromStore(): Promise<AdminAuthRecord> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readDb().admin;
  }

  const { data, error } = await supabase
    .from("admin_auth_settings")
    .select("*")
    .eq("id", "admin")
    .maybeSingle();

  if (error) {
    throw formatSupabaseDbError("admin_auth_settings", error);
  }

  if (data) {
    return mapAdminRow(data);
  }

  const envSecret = process.env["ADMIN_TOTP_SECRET"]?.toUpperCase().replace(/[^A-Z2-7]/g, "") || "";
  const fresh: AdminAuthRecord = {
    username: "admin",
    totpSecretBase32: envSecret.length >= 16 ? envSecret : encodeBase32(randomBytes(20)),
    enrolled: false,
    lastUsedStep: null,
    failedAttempts: 0,
    lockedUntil: null,
    recoveryPasscodeHash: null,
  };

  const { data: inserted, error: insertError } = await supabase
    .from("admin_auth_settings")
    .upsert(
      {
        id: "admin",
        username: "admin",
        totp_secret_base32: fresh.totpSecretBase32,
        enrolled: false,
        last_used_step: null,
        failed_attempts: 0,
        locked_until: null,
        recovery_passcode_hash: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    )
    .select("*")
    .single();

  if (insertError) {
    throw formatSupabaseDbError("admin_auth_settings", insertError);
  }
  return mapAdminRow(inserted);
}

async function saveAdminAuthToStore(admin: AdminAuthRecord): Promise<void> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    const db = readDb();
    db.admin = admin;
    writeDb(db);
    return;
  }

  const { error } = await supabase.from("admin_auth_settings").upsert(
    {
      id: "admin",
      username: "admin",
      totp_secret_base32: admin.totpSecretBase32,
      enrolled: admin.enrolled,
      last_used_step: admin.lastUsedStep,
      failed_attempts: admin.failedAttempts,
      locked_until: admin.lockedUntil,
      recovery_passcode_hash: admin.recoveryPasscodeHash ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );

  if (error) {
    throw formatSupabaseDbError("admin_auth_settings", error);
  }
}

function readOpsSenderIdFallback(): string {
  try {
    const opsFile = path.resolve(DATA_DIR, "chopify-ops.json");
    if (!opsFile.startsWith(DATA_DIR + path.sep)) return "";
    if (!fs.existsSync(opsFile)) return "";
    const parsed = JSON.parse(fs.readFileSync(opsFile, "utf8")) as {
      settings?: { notifySenderId?: string };
    };
    return parsed?.settings?.notifySenderId?.trim() || "";
  } catch {
    return "";
  }
}

const DEFAULT_MNOTIFY_BMS_URL = "https://api.mnotify.com/api/sms/quick";

function normalizeMnotifyEndpoint(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return DEFAULT_MNOTIFY_BMS_URL;
    }
    const host = parsed.hostname.toLowerCase();
    // Block loopback/private hosts
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host === "169.254.169.254"
    ) {
      return DEFAULT_MNOTIFY_BMS_URL;
    }

    // Redirect mNotify/BMS web portals or incomplete API paths to the official v2 Quick SMS endpoint
    const isPortalHost =
      host === "bms.africa" ||
      host === "www.bms.africa" ||
      host === "app.bms.africa" ||
      host === "bms.mnotify.com";
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    const isIncompleteApiPath =
      host === "api.mnotify.com" &&
      (normalizedPath === "" || normalizedPath === "/api" || normalizedPath === "/api/sms");

    if (isPortalHost || isIncompleteApiPath) {
      return DEFAULT_MNOTIFY_BMS_URL;
    }

    if (host === "api.mnotify.com") {
      parsed.protocol = "https:";
    }
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return DEFAULT_MNOTIFY_BMS_URL;
  }
}

function resolveMnotifyBmsConfig(senderOverride?: string) {
  const apiKey =
    cleanEnvSecret(process.env["MNOTIFY_BMS_API_KEY"]) ||
    cleanEnvSecret(process.env["MNOTIFY_API_KEY"]) ||
    cleanEnvSecret(process.env["NOTIFY_API_KEY"]);
  const rawSender =
    senderOverride?.trim() ||
    cleanEnvSecret(process.env["MNOTIFY_SENDER_ID"]) ||
    cleanEnvSecret(process.env["NOTIFY_SENDER_ID"]) ||
    readOpsSenderIdFallback() ||
    "Chopify";
  const senderId = rawSender.slice(0, 11) || "Chopify";
  const rawUrl =
    cleanEnvSecret(process.env["MNOTIFY_BMS_URL"]) ||
    cleanEnvSecret(process.env["NOTIFY_API_URL"]) ||
    DEFAULT_MNOTIFY_BMS_URL;
  const baseUrl = normalizeMnotifyEndpoint(rawUrl);
  return { apiKey, senderId, baseUrl };
}

type MnotifyRawPayload = {
  status?: string;
  code?: string | number;
  message?: string;
  error?: string;
  errors?: Record<string, unknown>;
  balance?: number | string;
  bonus?: number | string;
  summary?: {
    _id?: string;
    credit_left?: number;
    status?: string;
    sender_name?: string;
    is_otp?: boolean;
    purpose?: string;
  };
};

function extractMnotifyError(
  payload: MnotifyRawPayload | null,
  rawText: string,
  status: number,
): string {
  if (payload?.errors && typeof payload.errors === "object") {
    const flatErrors = Object.values(payload.errors)
      .flatMap((v) => (Array.isArray(v) ? v : [v]))
      .map((v) => String(v ?? "").trim())
      .filter(Boolean);
    if (flatErrors.length > 0) {
      return `mNotify BMS (${status}): ${flatErrors.join(" ")}`;
    }
  }
  const detail = payload?.error?.trim() || payload?.message?.trim();
  if (detail) {
    return `mNotify BMS (${status}): ${detail}`;
  }
  const cleanText = rawText
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  if (cleanText) {
    return `mNotify BMS (${status}): ${cleanText}`;
  }
  return `mNotify BMS (${status}) could not send SMS. Check your API key, credits, and approved Sender ID.`;
}

async function executeMnotifyPost(
  endpointUrl: string,
  apiKey: string,
  body: Record<string, unknown>,
): Promise<{
  ok: boolean;
  status: number;
  payload: MnotifyRawPayload | null;
  rawText: string;
}> {
  const url = new URL(endpointUrl);
  url.searchParams.set("key", apiKey);

  const response = await fetch(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });

  const rawText = await response.text();
  let payload: MnotifyRawPayload | null = null;
  try {
    payload = JSON.parse(rawText) as MnotifyRawPayload;
  } catch {
    payload = null;
  }

  const codeStr = payload?.code !== undefined ? String(payload.code) : "";
  const apiError =
    payload?.status === "error" ||
    Boolean(payload?.error) ||
    (Boolean(codeStr) && codeStr !== "2000");

  return {
    ok: response.ok && !apiError,
    status: response.status,
    payload,
    rawText,
  };
}

async function postMnotifyQuickSms(
  baseUrl: string,
  apiKey: string,
  body: Record<string, unknown>,
): Promise<{
  ok: boolean;
  status: number;
  payload: MnotifyRawPayload | null;
  rawText: string;
}> {
  const first = await executeMnotifyPost(baseUrl, apiKey, body);
  if (
    !first.ok &&
    (first.status === 405 || first.status === 404) &&
    baseUrl !== DEFAULT_MNOTIFY_BMS_URL
  ) {
    return executeMnotifyPost(DEFAULT_MNOTIFY_BMS_URL, apiKey, body);
  }
  return first;
}

function hashSecret(value: string, salt = randomBytes(16).toString("hex")): string {
  const derived = scryptSync(value, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifySecret(value: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const actual = scryptSync(value, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function hashOtp(code: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

function signToken(
  claims: Omit<TokenClaims, "exp">,
  ttlMs = AUTH_SESSION_TTL_SECONDS * 1000,
): string {
  const payload: TokenClaims = {
    ...claims,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSessionSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): TokenClaims | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = createHmac("sha256", getSessionSigningSecret())
    .update(encoded)
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as TokenClaims;
    if (!claims.sub || !claims.role || typeof claims.exp !== "number") return null;
    if (claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

export function refreshSessionToken(
  token: string | null | undefined,
  overrideSid?: string,
): string | null {
  const claims = verifySessionToken(token);
  if (!claims) return null;
  const sid = overrideSid || claims.sid;
  return signToken({
    sub: claims.sub,
    role: claims.role,
    temporary: claims.temporary,
    ...(sid ? { sid } : {}),
  });
}

function toPublicAccount(account: StoredAccount): AccountProfile {
  const {
    passwordHash: _ignored,
    authUserId: _ignoredAuthId,
    deviceSessions: _ignoredSessions,
    passwordResets: _ignoredResets,
    trustedGoogleDevices: _ignoredTrustedDevices,
    ...rest
  } = account;
  return rest;
}

export async function requestSmsOtp(input: {
  role: UserPortalRole;
  fullName: string;
  phone: string;
}): Promise<{
  ok: true;
  phone: string;
  delivery: "notify" | "preview";
  channel?: "whatsapp" | "sms" | "both" | "preview";
  previewCode?: string;
}> {
  const fullName = input.fullName.trim();
  if (fullName.length < 2) {
    throw new Error("Please enter your full name first.");
  }
  const normalizedPhone = normalizeGhanaPhone(input.phone);
  if (!normalizedPhone || normalizedPhone.length < 13) {
    throw new Error("Enter a valid 9-digit Ghana phone number.");
  }

  const now = Date.now();
  const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
  const OTP_WINDOW_MS = 60 * 60 * 1000;
  const OTP_MAX_REQUESTS_PER_WINDOW = 5;

  const key = `${input.role}:${normalizedPhone}`;
  const existing = await getChallengeFromStore(key);
  if (existing?.lockedUntil && existing.lockedUntil > now) {
    throw new Error("Too many failed OTP attempts. Try again in 15 minutes.");
  }

  const memRate = otpRequestRateMap.get(key);
  const lastRequestedAt = Math.max(existing?.lastRequestedAt ?? 0, memRate?.lastRequestedAt ?? 0);
  if (lastRequestedAt && now - lastRequestedAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.max(
      1,
      Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - lastRequestedAt)) / 1000),
    );
    throw new Error(
      `Please wait ${waitSeconds} seconds before requesting another verification code.`,
    );
  }
  const windowStartAt =
    memRate && now - memRate.windowStartAt < OTP_WINDOW_MS
      ? memRate.windowStartAt
      : existing?.windowStartAt && now - existing.windowStartAt < OTP_WINDOW_MS
        ? existing.windowStartAt
        : now;
  const prevCount =
    memRate && now - memRate.windowStartAt < OTP_WINDOW_MS
      ? memRate.count
      : existing?.windowStartAt && now - existing.windowStartAt < OTP_WINDOW_MS
        ? (existing.requestCount ?? 0)
        : 0;
  if (prevCount >= OTP_MAX_REQUESTS_PER_WINDOW) {
    throw new Error("Too many verification code requests for this number. Try again in an hour.");
  }
  const nextRequestCount = prevCount + 1;
  otpRequestRateMap.set(key, { lastRequestedAt: now, windowStartAt, count: nextRequestCount });

  const code = String(randomInt(100000, 1000000));
  const salt = randomBytes(16).toString("hex");
  await saveChallengeToStore(key, {
    role: input.role,
    phone: normalizedPhone,
    fullName,
    salt,
    codeHash: hashOtp(code, salt),
    expiresAt: now + 10 * 60 * 1000,
    attempts: 0,
    lockedUntil: null,
    lastRequestedAt: now,
    windowStartAt,
    requestCount: nextRequestCount,
  });

  const message = `Your Chopify ${input.role} verification code is ${code}. Valid for 10 minutes.`;
  const whatsappOtpMessage = formatWhatsappOtpMessage({
    recipientName: fullName,
    role: input.role,
    code,
    expiresMinutes: 10,
  });
  const wasender = resolveWasenderConfig();
  const mnotify = resolveMnotifyBmsConfig();

  if (wasender.configured || mnotify.apiKey) {
    const waPromise = wasender.configured
      ? sendWasenderWhatsappMessage({
          to: normalizedPhone,
          text: whatsappOtpMessage,
        })
      : Promise.resolve(null);

    const smsPromise = mnotify.apiKey
      ? (async (): Promise<{
          ok: boolean;
          status?: number;
          error?: string;
          is403?: boolean;
          unreachable?: boolean;
        }> => {
          const recipient = toGhanaLocalPhone(normalizedPhone);
          try {
            let attempt = await postMnotifyQuickSms(mnotify.baseUrl, mnotify.apiKey, {
              recipient: [recipient],
              sender: mnotify.senderId,
              message,
              is_schedule: false,
              schedule_date: "",
              sms_type: "otp",
            });

            if (!attempt.ok && attempt.status !== 401 && attempt.status !== 403) {
              const standardAttempt = await postMnotifyQuickSms(mnotify.baseUrl, mnotify.apiKey, {
                recipient: [recipient],
                sender: mnotify.senderId,
                message,
                is_schedule: false,
                schedule_date: "",
              });
              if (standardAttempt.ok) {
                attempt = standardAttempt;
              }
            }

            if (!attempt.ok) {
              const providerError = extractMnotifyError(
                attempt.payload,
                attempt.rawText,
                attempt.status,
              );
              console.error(`[Chopify] ${providerError}`);
              return {
                ok: false,
                status: attempt.status,
                error: providerError,
                is403: attempt.status === 403,
              };
            }
            return { ok: true, status: attempt.status };
          } catch {
            return {
              ok: false,
              unreachable: true,
              error: "mNotify BMS unreachable",
            };
          }
        })()
      : Promise.resolve(null);

    const [waAttempt, smsAttempt] = await Promise.all([waPromise, smsPromise]);

    const waSent = Boolean(waAttempt?.ok);
    const smsSent = Boolean(smsAttempt?.ok);

    if (waAttempt) {
      if (waAttempt.ok) {
        void recordNotificationDeliveryLog({
          eventType: "otp_sent",
          channel: "whatsapp",
          recipient: normalizedPhone,
          status: "sent",
          providerMessage: waAttempt.messageId
            ? `WasenderAPI OTP (${input.role}) · ${waAttempt.messageId}`
            : `WasenderAPI OTP (${input.role})`,
        });
      } else {
        const waError = (waAttempt.error || "WhatsApp delivery skipped or failed").slice(0, 180);
        if (!smsSent) console.error(`[Chopify] ${waError}`);
        void recordNotificationDeliveryLog({
          eventType: "otp_sent",
          channel: "whatsapp",
          recipient: normalizedPhone,
          status: "failed",
          providerMessage: waError,
        });
      }
    }

    if (smsAttempt) {
      if (smsAttempt.ok) {
        void recordNotificationDeliveryLog({
          eventType: "otp_sent",
          channel: "sms",
          recipient: normalizedPhone,
          status: "sent",
          providerMessage: `mNotify BMS OTP (${input.role})`,
        });
      } else {
        void recordNotificationDeliveryLog({
          eventType: "otp_sent",
          channel: "sms",
          recipient: normalizedPhone,
          status: "failed",
          providerMessage: (smsAttempt.error || "mNotify BMS failed").slice(0, 180),
        });
      }
    }

    if (waSent || smsSent) {
      return {
        ok: true,
        phone: normalizedPhone,
        delivery: "notify",
        channel: waSent && smsSent ? "both" : waSent ? "whatsapp" : "sms",
      };
    }

    await deleteChallengeFromStore(key);
    if (smsAttempt?.is403) {
      throw new Error(
        "SMS service could not verify this server IP with mNotify BMS. Remove IP restrictions on the mNotify API key and try again.",
      );
    }
    if (smsAttempt?.unreachable) {
      throw new Error(
        "Could not reach mNotify BMS SMS service. Check network access and try again.",
      );
    }
    if (smsAttempt?.error) {
      throw new Error(smsAttempt.error);
    }
    throw new Error(
      "Could not send WhatsApp verification code. Check your WasenderAPI session or configure mNotify SMS.",
    );
  }

  void recordNotificationDeliveryLog({
    eventType: "otp_sent",
    channel: "sms",
    recipient: normalizedPhone,
    status: "preview",
    providerMessage: `OTP preview (${input.role})`,
  });

  return {
    ok: true,
    phone: normalizedPhone,
    delivery: "preview",
    channel: "preview",
    previewCode: code,
  };
}

export async function listRegisteredAccountsInternal(): Promise<AccountProfile[]> {
  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    return readDb().accounts.map(toPublicAccount);
  }
  const { data, error } = await supabase
    .from("portal_accounts")
    .select("*")
    .in("role", ["customer", "vendor", "courier"])
    .order("updated_at", { ascending: false });

  if (error) {
    return readDb().accounts.map(toPublicAccount);
  }
  return (data ?? []).map(mapPortalRowToStoredAccount).map(toPublicAccount);
}

export function getNotifyConfigStatus(): {
  configured: boolean;
  senderId: string;
  endpoint: string;
} {
  const cfg = resolveMnotifyBmsConfig();
  return {
    configured: Boolean(cfg.apiKey),
    senderId: cfg.senderId,
    endpoint: cfg.baseUrl,
  };
}

export async function checkMnotifySenderStatus(
  token: string | null | undefined,
  senderName?: string,
): Promise<{
  configured: boolean;
  senderName: string;
  status: string;
  isOtp: boolean;
  message: string;
}> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const cfg = resolveMnotifyBmsConfig(senderName);
  const targetSender = (senderName?.trim() || cfg.senderId).slice(0, 11);
  if (!cfg.apiKey) {
    return {
      configured: false,
      senderName: targetSender,
      status: "Not configured",
      isOtp: false,
      message: "Set MNOTIFY_BMS_API_KEY (or NOTIFY_API_KEY) in Environment Secrets first.",
    };
  }

  const url = new URL("https://api.mnotify.com/api/senderid/status");
  url.searchParams.set("key", cfg.apiKey);

  const response = await fetch(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ sender_name: targetSender }),
  });

  const rawText = await response.text();
  let payload: MnotifyRawPayload | null = null;
  try {
    payload = JSON.parse(rawText) as MnotifyRawPayload;
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.status === "error" || payload?.error) {
    throw new Error(extractMnotifyError(payload, rawText, response.status));
  }

  return {
    configured: true,
    senderName: payload?.summary?.sender_name || targetSender,
    status: payload?.summary?.status || "Checked",
    isOtp: Boolean(payload?.summary?.is_otp),
    message: payload?.message || "Sender ID status retrieved from mNotify BMS.",
  };
}

export async function checkMnotifySmsBalance(token: string | null | undefined): Promise<{
  configured: boolean;
  balance: number | null;
  bonus: number | null;
  message: string;
}> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const cfg = resolveMnotifyBmsConfig();
  if (!cfg.apiKey) {
    return {
      configured: false,
      balance: null,
      bonus: null,
      message: "Set MNOTIFY_BMS_API_KEY (or NOTIFY_API_KEY) in Environment Secrets first.",
    };
  }

  const url = new URL("https://api.mnotify.com/api/balance/sms");
  url.searchParams.set("key", cfg.apiKey);

  const response = await fetch(url.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const rawText = await response.text();
  let payload: MnotifyRawPayload | null = null;
  try {
    payload = JSON.parse(rawText) as MnotifyRawPayload;
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.status === "error" || payload?.error) {
    throw new Error(extractMnotifyError(payload, rawText, response.status));
  }

  return {
    configured: true,
    balance: payload?.balance !== undefined ? Number(payload.balance) : null,
    bonus: payload?.bonus !== undefined ? Number(payload.bonus) : null,
    message: payload?.message || "mNotify SMS wallet balance retrieved.",
  };
}

export async function sendNotifySmsBatch(input: {
  recipients: string[];
  message: string;
  whatsappMessage?: string | undefined;
  whatsappImageUrl?: string | undefined;
  senderId?: string | undefined;
  contactNames?: Record<string, string>;
  preferWhatsapp?: boolean | undefined;
}): Promise<{
  channel: "notify" | "preview";
  deliveryChannel?: "whatsapp" | "sms" | "both" | "hybrid" | "preview";
  recipientCount: number;
  recipientsMasked: string[];
  campaignId?: string;
  creditLeft?: number | null;
  providerMessage?: string;
}> {
  const uniquePhones = Array.from(
    new Set(
      input.recipients
        .map((p) => normalizeGhanaPhone(p))
        .filter((p) => Boolean(p) && p.length >= 13),
    ),
  );

  const maskPhone = (phone: string) =>
    phone.length >= 8 ? `${phone.slice(0, 6)}•••${phone.slice(-3)}` : phone;

  const recipientsMasked = uniquePhones.map(maskPhone);
  const wasender = resolveWasenderConfig();
  const mnotify = resolveMnotifyBmsConfig(input.senderId);

  if (uniquePhones.length === 0) {
    return {
      channel: "preview",
      deliveryChannel: "preview",
      recipientCount: 0,
      recipientsMasked: [],
      providerMessage:
        wasender.configured || mnotify.apiKey
          ? "No valid recipient phone numbers queued"
          : "Preview queue (set WASSENDER_API_KEY or MNOTIFY_BMS_API_KEY)",
    };
  }

  const attemptWa =
    wasender.configured && shouldAttemptWhatsappForBatch(uniquePhones.length, input.preferWhatsapp);

  const waPromise = attemptWa
    ? sendWasenderWhatsappBatch({
        recipients: uniquePhones,
        text: input.whatsappMessage?.trim() || input.message,
        ...(input.whatsappImageUrl ? { imageUrl: input.whatsappImageUrl } : {}),
      })
    : Promise.resolve(null);

  const smsPromise = mnotify.apiKey
    ? (async () => {
        try {
          const res = await postMnotifyQuickSms(mnotify.baseUrl, mnotify.apiKey, {
            recipient: uniquePhones.map(toGhanaLocalPhone),
            sender: mnotify.senderId,
            message: input.message,
            is_schedule: false,
            schedule_date: "",
          });
          if (res.ok) {
            return {
              ok: true as const,
              ...(res.payload?.summary?._id ? { campaignId: res.payload.summary._id } : {}),
              ...(typeof res.payload?.summary?.credit_left === "number"
                ? { creditLeft: res.payload.summary.credit_left }
                : {}),
              message: res.payload?.message || "Sent via mNotify BMS",
            };
          }
          return {
            ok: false as const,
            error: extractMnotifyError(res.payload, res.rawText, res.status),
          };
        } catch {
          return {
            ok: false as const,
            error: "mNotify BMS endpoint unreachable",
          };
        }
      })()
    : Promise.resolve(null);

  const [waRes, smsRes] = await Promise.all([waPromise, smsPromise]);

  const waSentCount = waRes?.sentPhones.length ?? 0;
  const waFirstMessageId = waRes?.firstMessageId;
  const waLastError = waRes?.lastError;
  const smsOk = Boolean(smsRes?.ok);

  if (smsOk && waSentCount > 0) {
    const isFullBoth = waSentCount === uniquePhones.length;
    const providerMessage = isFullBoth
      ? "Sent via SMS & WhatsApp"
      : `Sent via SMS + WhatsApp (${waSentCount}/${uniquePhones.length} on WhatsApp)`;
    return {
      channel: "notify",
      deliveryChannel: "both",
      recipientCount: uniquePhones.length,
      recipientsMasked,
      ...(smsRes && smsRes.ok && smsRes.campaignId
        ? { campaignId: smsRes.campaignId }
        : waFirstMessageId
          ? { campaignId: waFirstMessageId }
          : {}),
      ...(smsRes && smsRes.ok && typeof smsRes.creditLeft === "number"
        ? { creditLeft: smsRes.creditLeft }
        : {}),
      providerMessage,
    };
  }

  if (smsOk && smsRes?.ok) {
    return {
      channel: "notify",
      deliveryChannel: "sms",
      recipientCount: uniquePhones.length,
      recipientsMasked,
      ...(smsRes.campaignId ? { campaignId: smsRes.campaignId } : {}),
      ...(typeof smsRes.creditLeft === "number" ? { creditLeft: smsRes.creditLeft } : {}),
      providerMessage: waLastError ? `${smsRes.message} (WhatsApp skipped)` : smsRes.message,
    };
  }

  if (waSentCount > 0) {
    const smsNote = smsRes && !smsRes.ok ? `; SMS failed: ${smsRes.error}` : "";
    return {
      channel: "notify",
      deliveryChannel: "whatsapp",
      recipientCount: waSentCount,
      recipientsMasked,
      ...(waFirstMessageId ? { campaignId: waFirstMessageId } : {}),
      providerMessage: `Sent ${waSentCount}/${uniquePhones.length} via WasenderAPI WhatsApp${smsNote}`,
    };
  }

  const smsError = smsRes && !smsRes.ok ? smsRes.error : undefined;
  return {
    channel: "preview",
    deliveryChannel: "preview",
    recipientCount: uniquePhones.length,
    recipientsMasked,
    providerMessage:
      waLastError && smsError
        ? `${smsError} · ${waLastError}`
        : smsError || waLastError || "Preview queue (set WASSENDER_API_KEY or MNOTIFY_BMS_API_KEY)",
  };
}

export async function verifySmsOtp(
  input: {
    role: UserPortalRole;
    fullName: string;
    phone: string;
    code: string;
    referralCode?: string | undefined;
  },
  deviceMeta?: RequestDeviceMeta,
): Promise<AuthSessionPayload> {
  const normalizedPhone = normalizeGhanaPhone(input.phone);
  const cleanCode = input.code.replace(/\D/g, "");
  if (!normalizedPhone || cleanCode.length !== 6) {
    throw new Error("Enter the 6-digit SMS code.");
  }

  const key = `${input.role}:${normalizedPhone}`;
  const challenge = await getChallengeFromStore(key);
  if (!challenge) {
    throw new Error("Request a new SMS verification code first.");
  }
  if (challenge.lockedUntil && challenge.lockedUntil > Date.now()) {
    throw new Error("Too many failed attempts. Try again in 15 minutes.");
  }
  if (challenge.expiresAt < Date.now()) {
    await deleteChallengeFromStore(key);
    throw new Error("This SMS code has expired. Request a new code.");
  }

  const candidateHash = hashOtp(cleanCode, challenge.salt);
  const match =
    candidateHash.length === challenge.codeHash.length &&
    timingSafeEqual(Buffer.from(candidateHash, "hex"), Buffer.from(challenge.codeHash, "hex"));

  if (!match) {
    const nextAttempts = challenge.attempts + 1;
    const lockedUntil = nextAttempts >= 3 ? Date.now() + 15 * 60 * 1000 : null;
    await saveChallengeToStore(key, {
      ...challenge,
      attempts: nextAttempts,
      lockedUntil,
    });
    if (lockedUntil) {
      throw new Error("Too many failed attempts. Sign-in locked for 15 minutes.");
    }
    const left = 3 - nextAttempts;
    throw new Error(`Invalid SMS code. ${left} attempt${left === 1 ? "" : "s"} remaining.`);
  }

  const existingAccount = await findAccountByRoleAndPhoneInStore(input.role, normalizedPhone);
  const rawReferralCode = (input.referralCode ?? "").trim();
  let verifiedReferral: { referrerId: string; code: string } | null = null;
  if (rawReferralCode && input.role === "customer") {
    if (existingAccount) {
      throw new Error("Referral codes can only be entered when creating a new customer account.");
    }
    const { validateSignupReferralCode } = await import("./ops.server");
    verifiedReferral = await validateSignupReferralCode(rawReferralCode);
  }

  await deleteChallengeFromStore(key);

  let account = existingAccount;
  const chosenName = input.fullName.trim() || challenge.fullName;

  if (!account) {
    account = await saveAccountToStore({
      id: randomUUID(),
      role: input.role,
      fullName: chosenName,
      fullNameLocked: Boolean(chosenName),
      phone: normalizedPhone,
      email: "",
      passwordHash: null,
      passwordSet: false,
      profileCompleted: false,
      onboardingStatus: "temporary",
      updatedAt: new Date().toISOString(),
    });
    if (verifiedReferral) {
      const { bindSignupReferral } = await import("./ops.server");
      bindSignupReferral(account.id, verifiedReferral.referrerId, verifiedReferral.code);
    }
  } else if (!account.fullName && chosenName) {
    account = await saveAccountToStore({
      ...account,
      fullName: chosenName,
      fullNameLocked: true,
      updatedAt: new Date().toISOString(),
    });
  }

  const sid = await recordDeviceSession(account, deviceMeta);
  const token = signToken({
    sub: account.id,
    role: account.role,
    temporary: !account.passwordSet || !account.profileCompleted,
    sid,
  });

  return {
    token,
    role: account.role,
    account: toPublicAccount(account),
  };
}

function formatRoleLabel(role: UserPortalRole): string {
  if (role === "vendor") return "Vendor";
  if (role === "courier") return "Courier";
  return "Customer";
}

function formatRolePortalPath(role: UserPortalRole): string {
  if (role === "vendor") return "/vendor";
  if (role === "courier") return "/courier";
  return "/account";
}

export async function signInWithPassword(
  input: {
    role: UserPortalRole;
    identifier: string;
    password: string;
  },
  deviceMeta?: RequestDeviceMeta,
): Promise<AuthSessionPayload> {
  const idClean = input.identifier.trim();
  if (!idClean || !input.password) {
    throw new Error("Enter your phone number or email and password.");
  }

  const isEmailLogin = idClean.includes("@");
  const emailLower = isEmailLogin ? idClean.toLowerCase() : "";
  const normalizedPhone = isEmailLogin ? "" : normalizeGhanaPhone(idClean);

  if (!isEmailLogin && (!normalizedPhone || normalizedPhone.length < 13)) {
    throw new Error("Enter a valid registered Ghana phone number or email address.");
  }

  const { matchingRole, otherRoles } = await findAccountsForLoginInStore({
    role: input.role,
    isEmail: isEmailLogin,
    emailLower,
    normalizedPhone,
  });

  if (matchingRole.length === 0) {
    if (otherRoles.length > 0) {
      const actualRole = otherRoles[0]!.role;
      throw new Error(
        `This account is registered as a ${formatRoleLabel(actualRole)}, not a ${formatRoleLabel(input.role)}. Please sign in on the ${formatRoleLabel(actualRole)} portal (${formatRolePortalPath(actualRole)}).`,
      );
    }
    throw new Error(
      `No ${formatRoleLabel(input.role).toLowerCase()} account found with that phone number or email. Please register first.`,
    );
  }

  if (
    matchingRole.every(
      (candidate) => candidate.phone.startsWith("DEL_") || candidate.fullName === "Deleted Account",
    )
  ) {
    throw new Error(
      "This account has been deleted. Contact support@chopify.shop if you need help.",
    );
  }

  const activeCandidates = matchingRole.filter(
    (candidate) => !candidate.phone.startsWith("DEL_") && candidate.fullName !== "Deleted Account",
  );

  if (
    activeCandidates.length > 0 &&
    activeCandidates.every((c) => Boolean(c.socialLoginEnabled) && !c.passwordSet)
  ) {
    const check = canUsePasswordSignIn(activeCandidates[0]!);
    if (!check.allowed) {
      throw new Error(check.message);
    }
  }

  const verifiedAccount = activeCandidates.find(
    (candidate) =>
      Boolean(candidate.passwordSet && candidate.passwordHash) &&
      verifySecret(input.password, candidate.passwordHash!),
  );

  if (!verifiedAccount) {
    const anySocialOnly = activeCandidates.some(
      (c) => Boolean(c.socialLoginEnabled) && !c.passwordSet,
    );
    if (anySocialOnly) {
      const check = canUsePasswordSignIn({ socialLoginEnabled: true, passwordSet: false });
      if (!check.allowed) throw new Error(check.message);
    }
    const anyWithoutPassword = activeCandidates.some((c) => !c.passwordSet || !c.passwordHash);
    if (anyWithoutPassword) {
      throw new Error(
        "Your account does not have a password yet. Sign in with SMS/Google or set a password in Account Settings.",
      );
    }
    throw new Error("Incorrect password for this account. Check your password and try again.");
  }

  const sid = await recordDeviceSession(verifiedAccount, deviceMeta);
  const token = signToken({
    sub: verifiedAccount.id,
    role: verifiedAccount.role,
    temporary: !verifiedAccount.profileCompleted,
    sid,
  });

  return {
    token,
    role: verifiedAccount.role,
    account: toPublicAccount(verifiedAccount),
  };
}

async function resolveVerifiedGoogleUser(accessToken: string): Promise<{
  authUserId: string;
  email: string;
  fullName: string;
}> {
  const cleanToken = (accessToken ?? "").trim();
  if (!cleanToken) {
    throw new Error("A verified Google OAuth access token is required.");
  }

  const supabase = getSupabaseAdminClient();
  if (!supabase) {
    throw new Error("Google sign-in requires Supabase Auth to be configured on the server.");
  }

  const { data, error } = await supabase.auth.getUser(cleanToken);
  if (error || !data?.user) {
    throw new Error("Google sign-in token is invalid or expired. Please sign in again.");
  }

  const verifiedUser = data.user;
  const cleanEmail = (verifiedUser.email ?? "").trim().toLowerCase();
  const isEmailConfirmed = Boolean(verifiedUser.email_confirmed_at || verifiedUser.confirmed_at);
  if (!cleanEmail || !isEmailConfirmed) {
    throw new Error("Your Google account must have a verified email address.");
  }

  const rawMetaName =
    typeof verifiedUser.user_metadata?.["full_name"] === "string"
      ? verifiedUser.user_metadata["full_name"]
      : typeof verifiedUser.user_metadata?.["name"] === "string"
        ? verifiedUser.user_metadata["name"]
        : "";
  const cleanName = rawMetaName.trim().slice(0, 120);

  return {
    authUserId: verifiedUser.id,
    email: cleanEmail,
    fullName: cleanName,
  };
}

export async function requestGoogleEmailOtp(input: {
  role: UserPortalRole;
  accessToken: string;
}): Promise<{
  ok: true;
  role: UserPortalRole;
  email: string;
  fullName: string;
  delivery: "resend" | "preview";
  previewCode?: string;
}> {
  const role = asUserPortalRole(input.role);
  const googleUser = await resolveVerifiedGoogleUser(input.accessToken);
  const existing = await findAccountByRoleAndEmailInStore(role, googleUser.email);

  const googleCheck = canUseGoogleSignIn(existing);
  if (!googleCheck.allowed) {
    throw new Error(googleCheck.message);
  }

  const now = Date.now();
  const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
  const OTP_WINDOW_MS = 60 * 60 * 1000;
  const OTP_MAX_REQUESTS_PER_WINDOW = 6;

  const key = `google_email:${role}:${googleUser.email}`;
  const prevChallenge = await getChallengeFromStore(key);
  if (prevChallenge?.lockedUntil && prevChallenge.lockedUntil > now) {
    throw new Error("Too many failed verification attempts. Try again in 15 minutes.");
  }

  const memRate = otpRequestRateMap.get(key);
  const lastRequestedAt = Math.max(
    prevChallenge?.lastRequestedAt ?? 0,
    memRate?.lastRequestedAt ?? 0,
  );
  if (lastRequestedAt && now - lastRequestedAt < OTP_RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.max(
      1,
      Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - lastRequestedAt)) / 1000),
    );
    throw new Error(`Please wait ${waitSeconds} seconds before requesting another email code.`);
  }

  const windowStartAt =
    memRate && now - memRate.windowStartAt < OTP_WINDOW_MS
      ? memRate.windowStartAt
      : prevChallenge?.windowStartAt && now - prevChallenge.windowStartAt < OTP_WINDOW_MS
        ? prevChallenge.windowStartAt
        : now;
  const prevCount =
    memRate && now - memRate.windowStartAt < OTP_WINDOW_MS
      ? memRate.count
      : prevChallenge?.windowStartAt && now - prevChallenge.windowStartAt < OTP_WINDOW_MS
        ? (prevChallenge.requestCount ?? 0)
        : 0;
  if (prevCount >= OTP_MAX_REQUESTS_PER_WINDOW) {
    throw new Error("Too many email code requests. Please try again in an hour.");
  }

  const nextRequestCount = prevCount + 1;
  otpRequestRateMap.set(key, { lastRequestedAt: now, windowStartAt, count: nextRequestCount });

  const code = String(randomInt(100000, 1000000));
  const salt = randomBytes(16).toString("hex");
  await saveChallengeToStore(key, {
    role,
    phone: googleUser.email,
    fullName: existing?.fullName || googleUser.fullName || "Chopify User",
    salt,
    codeHash: hashOtp(code, salt),
    expiresAt: now + 10 * 60 * 1000,
    attempts: 0,
    lockedUntil: null,
    lastRequestedAt: now,
    windowStartAt,
    requestCount: nextRequestCount,
  });

  const safeName = escapeHtml(existing?.fullName || googleUser.fullName || "there");
  const safeCode = escapeHtml(code);
  const safeRole = escapeHtml(formatRoleLabel(role));
  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#faf8f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #ece7e2;">
      <div style="background:#b4121b;padding:20px 24px;text-align:center;">
        ${buildEmailLogoHeaderHtml(`${safeRole} Google Sign-In Verification`, true)}
      </div>
      <div style="padding:24px;">
        <p style="margin:0 0 12px;font-size:15px;">Hi ${safeName},</p>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#57534e;">
          Enter this 6-digit verification code to confirm your Google email and open your Chopify ${safeRole.toLowerCase()} account:
        </p>
        <div style="text-align:center;margin:20px 0;">
          <span style="display:inline-block;padding:12px 24px;border-radius:12px;background:#fef2f2;border:1px solid #fecaca;font-size:28px;font-weight:800;letter-spacing:8px;color:#b4121b;">
            ${safeCode}
          </span>
        </div>
        <p style="margin:16px 0 0;font-size:12px;color:#78716c;">
          This code expires in 10 minutes. If you did not try to sign in with Google, you can safely ignore this email.
        </p>
      </div>
    </div>
  </body>
</html>`;
  const text = `Hi ${existing?.fullName || googleUser.fullName || "there"},\n\nYour Chopify Google verification code is ${code}. It expires in 10 minutes.`;

  const emailRes = await sendTransactionalEmail({
    to: googleUser.email,
    subject: `${code} is your Chopify verification code`,
    html,
    text,
  });

  return {
    ok: true,
    role,
    email: googleUser.email,
    fullName: existing?.fullName || googleUser.fullName,
    delivery: emailRes.channel,
    ...(emailRes.channel === "preview" ? { previewCode: code } : {}),
  };
}

const MAX_TRUSTED_GOOGLE_DEVICES = 20;

function normalizeTrustedDeviceToken(raw: string | null | undefined): string | null {
  const clean = (raw ?? "").trim();
  if (clean.length < 32 || clean.length > 128) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(clean)) return null;
  return clean;
}

function hashTrustedDeviceToken(token: string): string {
  return createHash("sha256").update(`chopify-trusted-device-v1:${token}`).digest("hex");
}

function isGoogleDeviceTrusted(
  account: StoredAccount | null | undefined,
  rawDeviceToken: string | null | undefined,
): boolean {
  if (!account || !account.googleEmailVerified) return false;
  const cleanToken = normalizeTrustedDeviceToken(rawDeviceToken);
  if (!cleanToken) return false;
  const devices = Array.isArray(account.trustedGoogleDevices) ? account.trustedGoogleDevices : [];
  if (devices.length === 0) return false;
  const candidateBuf = Buffer.from(hashTrustedDeviceToken(cleanToken), "hex");
  return devices.some((entry) => {
    if (!entry?.deviceHash || entry.deviceHash.length !== 64) return false;
    const storedBuf = Buffer.from(entry.deviceHash, "hex");
    return storedBuf.length === candidateBuf.length && timingSafeEqual(storedBuf, candidateBuf);
  });
}

async function trustGoogleDeviceForAccount(
  account: StoredAccount,
  rawDeviceToken: string | null | undefined,
  sessionId?: string | null,
): Promise<{ account: StoredAccount; trustedDeviceToken: string }> {
  const deviceToken =
    normalizeTrustedDeviceToken(rawDeviceToken) ?? randomBytes(32).toString("base64url");
  const deviceHash = hashTrustedDeviceToken(deviceToken);
  const nowIso = new Date().toISOString();
  const existing = Array.isArray(account.trustedGoogleDevices) ? account.trustedGoogleDevices : [];
  const match = existing.find((item) => item.deviceHash === deviceHash);
  const others = existing.filter((item) => item.deviceHash !== deviceHash);
  const nextEntry: TrustedGoogleDeviceRecord = {
    deviceHash,
    sessionId: sessionId ?? match?.sessionId ?? null,
    verifiedAt: match?.verifiedAt ?? nowIso,
    lastUsedAt: nowIso,
  };
  const updated = await saveAccountToStore({
    ...account,
    trustedGoogleDevices: [nextEntry, ...others].slice(0, MAX_TRUSTED_GOOGLE_DEVICES),
    updatedAt: account.updatedAt,
  });
  return { account: updated, trustedDeviceToken: deviceToken };
}

export async function ensureTrustedGoogleDeviceForSession(
  accountId: string,
  sessionId: string | undefined,
  rawDeviceToken: string | null | undefined,
): Promise<string | null> {
  const account = await findAccountByIdInStore(accountId);
  if (!account || account.authProvider !== "google" || !account.googleEmailVerified) {
    return null;
  }
  if (isGoogleDeviceTrusted(account, rawDeviceToken)) {
    return null;
  }
  const { trustedDeviceToken } = await trustGoogleDeviceForAccount(
    account,
    rawDeviceToken,
    sessionId ?? null,
  );
  return trustedDeviceToken;
}

export async function continueGoogleAuth(
  input: {
    role: UserPortalRole;
    accessToken: string;
  },
  deviceMeta?: RequestDeviceMeta,
  rawDeviceToken?: string | null,
): Promise<
  | { status: "authenticated"; session: AuthSessionPayload; trustedDeviceToken: string }
  | {
      status: "otp_required";
      role: UserPortalRole;
      email: string;
      fullName: string;
      delivery: "resend" | "preview";
      previewCode?: string;
    }
> {
  const role = asUserPortalRole(input.role);
  const googleUser = await resolveVerifiedGoogleUser(input.accessToken);
  const existing = await findAccountByRoleAndEmailInStore(role, googleUser.email);
  const googleCheck = canUseGoogleSignIn(existing);
  if (!googleCheck.allowed) {
    throw new Error(googleCheck.message);
  }

  if (existing && isGoogleDeviceTrusted(existing, rawDeviceToken)) {
    let account = existing;
    if (!account.authUserId || account.authProvider !== "google" || !account.socialLoginEnabled) {
      account = await saveAccountToStore({
        ...account,
        authUserId: account.authUserId || googleUser.authUserId,
        fullName: account.fullName || googleUser.fullName,
        authProvider: "google",
        socialLoginEnabled: true,
        googleEmailVerified: true,
        updatedAt: new Date().toISOString(),
      });
    }
    const sid = await recordDeviceSession(account, deviceMeta);
    const trusted = await trustGoogleDeviceForAccount(account, rawDeviceToken, sid);
    const token = signToken({
      sub: trusted.account.id,
      role: trusted.account.role,
      temporary: !trusted.account.profileCompleted,
      sid,
    });
    return {
      status: "authenticated",
      session: {
        token,
        role: trusted.account.role,
        account: toPublicAccount(trusted.account),
      },
      trustedDeviceToken: trusted.trustedDeviceToken,
    };
  }

  const otpChallenge = await requestGoogleEmailOtp({ role, accessToken: input.accessToken });
  return {
    status: "otp_required",
    role: otpChallenge.role,
    email: otpChallenge.email,
    fullName: otpChallenge.fullName,
    delivery: otpChallenge.delivery,
    ...(otpChallenge.previewCode ? { previewCode: otpChallenge.previewCode } : {}),
  };
}

export async function verifyGoogleEmailOtp(
  input: {
    role: UserPortalRole;
    accessToken: string;
    code: string;
  },
  deviceMeta?: RequestDeviceMeta,
  rawDeviceToken?: string | null,
): Promise<{ session: AuthSessionPayload; trustedDeviceToken: string }> {
  const role = asUserPortalRole(input.role);
  const cleanCode = (input.code ?? "").replace(/\D/g, "");
  if (cleanCode.length !== 6) {
    throw new Error("Enter the 6-digit verification code sent to your email.");
  }

  const googleUser = await resolveVerifiedGoogleUser(input.accessToken);
  const key = `google_email:${role}:${googleUser.email}`;
  const challenge = await getChallengeFromStore(key);
  const now = Date.now();

  if (!challenge) {
    throw new Error("Verification code not found or already used. Request a new code.");
  }
  if (challenge.lockedUntil && challenge.lockedUntil > now) {
    throw new Error("Too many failed attempts. Please try again in 15 minutes.");
  }
  if (challenge.expiresAt < now) {
    await deleteChallengeFromStore(key);
    throw new Error("Verification code expired. Please request a fresh code.");
  }

  const expectedBuf = Buffer.from(challenge.codeHash, "hex");
  const actualBuf = Buffer.from(hashOtp(cleanCode, challenge.salt), "hex");
  const match = expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);

  if (!match) {
    const nextAttempts = challenge.attempts + 1;
    await saveChallengeToStore(key, {
      ...challenge,
      attempts: nextAttempts,
      lockedUntil: nextAttempts >= 5 ? now + 15 * 60 * 1000 : null,
    });
    throw new Error(
      nextAttempts >= 5
        ? "Too many incorrect codes. Try again in 15 minutes."
        : "Incorrect verification code. Check your email and try again.",
    );
  }

  await deleteChallengeFromStore(key);

  let account = await findAccountByRoleAndEmailInStore(role, googleUser.email);
  const googleCheck = canUseGoogleSignIn(account);
  if (!googleCheck.allowed) {
    throw new Error(googleCheck.message);
  }

  let isNewAccount = false;
  if (!account) {
    isNewAccount = true;
    account = await saveAccountToStore({
      id: randomUUID(),
      authUserId: googleUser.authUserId,
      role,
      fullName: googleUser.fullName,
      fullNameLocked: false,
      phone: "",
      email: googleUser.email,
      passwordHash: null,
      passwordSet: false,
      authProvider: "google",
      socialLoginEnabled: true,
      googleEmailVerified: true,
      profileCompleted: role === "customer",
      onboardingStatus: role === "customer" ? "active" : "temporary",
      updatedAt: new Date().toISOString(),
    });
  } else {
    account = await saveAccountToStore({
      ...account,
      authUserId: account.authUserId || googleUser.authUserId,
      fullName: account.fullName || googleUser.fullName,
      fullNameLocked: false,
      authProvider: "google",
      socialLoginEnabled: true,
      googleEmailVerified: true,
      profileCompleted: role === "customer" ? true : account.profileCompleted,
      onboardingStatus: role === "customer" ? "active" : account.onboardingStatus,
      updatedAt: new Date().toISOString(),
    });
  }

  if (account.email && (isNewAccount || !account.welcomeEmailSentAt)) {
    try {
      const welcomeRes = await sendChopifyWelcomeEmail(account);
      if (welcomeRes.sent) {
        account = await saveAccountToStore({
          ...account,
          welcomeEmailSentAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (welcomeErr) {
      console.warn("[Chopify] Could not send Google signup welcome email:", welcomeErr);
    }
  }

  const sid = await recordDeviceSession(account, deviceMeta);
  const trusted = await trustGoogleDeviceForAccount(account, rawDeviceToken, sid);
  const token = signToken({
    sub: trusted.account.id,
    role: trusted.account.role,
    temporary: !trusted.account.profileCompleted,
    sid,
  });

  return {
    session: {
      token,
      role: trusted.account.role,
      account: toPublicAccount(trusted.account),
    },
    trustedDeviceToken: trusted.trustedDeviceToken,
  };
}

export async function bridgeGoogleAccount(
  input: {
    role: UserPortalRole;
    accessToken: string;
  },
  deviceMeta?: RequestDeviceMeta,
  rawDeviceToken?: string | null,
): Promise<{ session: AuthSessionPayload; trustedDeviceToken: string }> {
  const result = await continueGoogleAuth(input, deviceMeta, rawDeviceToken);
  if (result.status !== "authenticated") {
    throw new Error("Verify your Google email with the 6-digit code sent to your inbox.");
  }
  return { session: result.session, trustedDeviceToken: result.trustedDeviceToken };
}

export async function getAccountFromToken(
  token: string | null | undefined,
  deviceMeta?: RequestDeviceMeta,
): Promise<{
  role: PortalRole;
  account?: AccountProfile;
  adminUsername?: string;
  sessionId?: string;
} | null> {
  const claims = verifySessionToken(token);
  if (!claims) return null;
  if (claims.role === "admin") {
    return { role: "admin", adminUsername: "admin" };
  }
  const account = await findAccountByIdInStore(claims.sub);
  if (
    !account ||
    account.role !== claims.role ||
    account.phone.startsWith("DEL_") ||
    account.fullName === "Deleted Account"
  ) {
    return null;
  }
  const sessionCheck = await touchOrValidateDeviceSession(account, claims.sid, deviceMeta);
  if (!sessionCheck.valid) {
    return null;
  }
  return {
    role: account.role,
    account: toPublicAccount(account),
    ...(sessionCheck.sessionId ? { sessionId: sessionCheck.sessionId } : {}),
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const DEFAULT_RESEND_FROM_EMAIL = "Chopify <welcome@chopify.shop>";
const DEFAULT_PUBLIC_APP_URL = "https://chopify.shop";

function resolveResendConfig() {
  const apiKey = cleanEnvSecret(process.env["RESEND_API_KEY"]);
  const fromEmail = cleanEnvSecret(process.env["RESEND_FROM_EMAIL"]) || DEFAULT_RESEND_FROM_EMAIL;
  return { apiKey, fromEmail };
}

export function resolvePublicAppUrl(): string {
  const configured = process.env["PUBLIC_APP_URL"]?.trim() || DEFAULT_PUBLIC_APP_URL;
  try {
    const url = new URL(configured);
    if (url.protocol !== "https:" && url.protocol !== "http:") return DEFAULT_PUBLIC_APP_URL;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return DEFAULT_PUBLIC_APP_URL;
  }
}

export function getResendEmailStatus(token?: string | null): {
  configured: boolean;
  fromEmail: string;
} {
  if (token !== undefined) {
    const claims = verifySessionToken(token);
    if (!claims || claims.role !== "admin") {
      throw new Error("Admin authentication required.");
    }
  }
  const cfg = resolveResendConfig();
  return {
    configured: Boolean(cfg.apiKey),
    fromEmail: cfg.fromEmail,
  };
}

export function getEmailLogoUrl(): string {
  return `${resolvePublicAppUrl()}/images/chopify-logo.png`;
}

export function buildEmailLogoHeaderHtml(subtitle?: string, compact = false): string {
  const safeLogoUrl = escapeHtml(getEmailLogoUrl());
  const imgWidth = compact ? 116 : 156;
  const padding = compact ? "6px 12px" : "9px 18px";
  return `<div style="display:inline-block;background-color:#ffffff;border-radius:10px;padding:${padding};line-height:0;">
    <img src="${safeLogoUrl}" alt="Chopify" width="${imgWidth}" style="display:block;width:${imgWidth}px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;" />
  </div>${
    subtitle
      ? `<div style="margin-top:8px;font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#ffffff;opacity:0.92;">${escapeHtml(subtitle)}</div>`
      : ""
  }`;
}

export async function resolveCustomerEmailForOrder(input: {
  accountId?: string | null | undefined;
  phone?: string | null | undefined;
}): Promise<string> {
  const cleanId = input.accountId?.trim() || "";
  if (cleanId) {
    const byId = await findAccountByIdInStore(cleanId);
    if (byId?.email?.trim()) return byId.email.trim().toLowerCase();
  }
  const normalized = input.phone ? normalizeGhanaPhone(input.phone) : "";
  if (normalized) {
    const all = await listRegisteredAccountsInternal();
    const match = all.find(
      (a) =>
        a.role === "customer" &&
        Boolean(a.email?.trim()) &&
        normalizeGhanaPhone(a.phone) === normalized,
    );
    if (match?.email?.trim()) return match.email.trim().toLowerCase();
  }
  return "";
}

function buildChopifyWelcomeEmailHtml(account: StoredAccount): {
  subject: string;
  html: string;
  text: string;
} {
  const roleLabel =
    account.role === "vendor"
      ? "Vendor Kitchen Partner"
      : account.role === "courier"
        ? "Courier Dispatch Partner"
        : "Customer";
  const safeName = escapeHtml(account.fullName || "Lunch Lover");
  const safeEmail = escapeHtml(account.email);
  const safePhone = escapeHtml(account.phone || "Not set");
  const safeRole = escapeHtml(roleLabel);
  const portalPath =
    account.role === "vendor" ? "/vendor" : account.role === "courier" ? "/courier" : "/account";
  const portalUrl = `${resolvePublicAppUrl()}${portalPath}`;
  const safePortalUrl = escapeHtml(portalUrl);
  const portalCta =
    account.role === "vendor"
      ? "Open your kitchen workspace"
      : account.role === "courier"
        ? "Open your courier workspace"
        : "Start browsing lunch";

  const nextNote =
    account.role === "vendor"
      ? "Your kitchen portal is ready for daily or weekly menu management, pickup street address setup, and lunch batch prep."
      : account.role === "courier"
        ? "Your courier application has been submitted and is currently pending Admin verification. The operations coordinator has been notified via email and SMS to verify you in person before dispatch runs are unlocked."
        : "You can now sign in anytime using your Ghana phone number or email address and password, and place lunch orders before the 11:30 AM cut-off.";

  const subject = `Welcome to Chopify — your ${roleLabel} account is ready`;

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#faf7f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1614;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf7f4;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #eadfd9;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background-color:#9e2a2b;padding:26px 32px;color:#ffffff;">
                ${buildEmailLogoHeaderHtml("Your lunch, sorted · Account ready")}
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#1f1614;">
                  Welcome to Chopify, ${safeName}!
                </h1>
                <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#4f4340;">
                  Your permanent access setup is complete, and this email address is now linked to your account. ${escapeHtml(nextNote)}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fdf6f2;border:1px solid #f0ded6;border-radius:12px;margin:20px 0;">
                  <tr>
                    <td style="padding:18px 20px;">
                      <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#9e2a2b;margin-bottom:10px;">
                        Registered Account Summary
                      </div>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="4" style="font-size:13px;color:#1f1614;">
                        <tr>
                          <td style="color:#6e615d;width:130px;">Full name</td>
                          <td style="font-weight:600;">${safeName}</td>
                        </tr>
                        <tr>
                          <td style="color:#6e615d;">Portal role</td>
                          <td style="font-weight:600;">${safeRole}</td>
                        </tr>
                        <tr>
                          <td style="color:#6e615d;">Contact phone</td>
                          <td style="font-weight:600;">${safePhone}</td>
                        </tr>
                        <tr>
                          <td style="color:#6e615d;">Registered email</td>
                          <td style="font-weight:600;">${safeEmail}</td>
                        </tr>
                        <tr>
                          <td style="color:#6e615d;">Sign-in options</td>
                          <td style="font-weight:600;">Phone or Email + Password</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>

                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px auto 8px;">
                  <tr>
                    <td style="background-color:#9e2a2b;border-radius:999px;">
                      <a href="${safePortalUrl}" style="display:inline-block;padding:13px 24px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">
                        ${escapeHtml(portalCta)}
                      </a>
                    </td>
                  </tr>
                </table>

                <p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#4f4340;">
                  <strong>Daily Lunch Schedule:</strong> Place orders before <strong>11:30 AM</strong> for the <strong>12:30 PM</strong> Parliament House handover or direct office delivery.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#faf7f4;border-top:1px solid #eadfd9;padding:18px 32px;font-size:12px;color:#6e615d;">
                Chopify · Good food. Fair prices. A better lunch break.<br />
                If you did not register this email on Chopify, please ignore this message.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `Welcome to Chopify, ${account.fullName || "Lunch Lover"}!`,
    "",
    `Your permanent ${roleLabel} account is ready, and ${account.email} is now linked to it.`,
    nextNote,
    "",
    `Open your Chopify workspace: ${portalUrl}`,
    "",
    `Full name: ${account.fullName}`,
    `Phone: ${account.phone}`,
    `Email: ${account.email}`,
    "Sign in anytime using your phone number or email address and password.",
    "",
    "Daily Lunch Schedule: Cut-off 11:30 AM · Handover 12:30 PM at Parliament House.",
  ].join("\n");

  return { subject, html, text };
}

async function sendChopifyWelcomeEmail(account: StoredAccount): Promise<WelcomeEmailResult> {
  if (!account.email) {
    return {
      attempted: false,
      sent: false,
      channel: "skipped",
      to: "",
      message: "No email address on file.",
    };
  }

  const resend = resolveResendConfig();
  if (!resend.apiKey) {
    const message =
      "Account saved. Add RESEND_API_KEY to the server environment (for example Vercel) to deliver the Chopify welcome email via Resend.";
    void recordNotificationDeliveryLog({
      accountId: account.id,
      eventType: "welcome_email",
      channel: "email",
      recipient: account.email,
      status: "preview",
      providerMessage: "RESEND_API_KEY not configured",
    });
    return {
      attempted: false,
      sent: false,
      channel: "preview",
      to: account.email,
      message,
    };
  }

  const { subject, html, text } = buildChopifyWelcomeEmailHtml(account);

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resend.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: resend.fromEmail,
        to: [account.email],
        subject,
        html,
        text,
      }),
    });

    const rawText = await response.text();
    let payload: { id?: string; message?: string; error?: string; name?: string } | null = null;
    try {
      payload = JSON.parse(rawText) as {
        id?: string;
        message?: string;
        error?: string;
        name?: string;
      };
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const detail =
        payload?.message?.trim() ||
        payload?.error?.trim() ||
        rawText
          .replace(/<[^>]+>/g, " ")
          .trim()
          .slice(0, 160) ||
        "Resend API rejected the request.";
      console.error(`[Chopify] Welcome email failed (${response.status}): ${detail}`);
      void recordNotificationDeliveryLog({
        accountId: account.id,
        eventType: "welcome_email",
        channel: "email",
        recipient: account.email,
        status: "failed",
        providerMessage: `Resend (${response.status}): ${detail}`.slice(0, 200),
      });
      return {
        attempted: true,
        sent: false,
        channel: "resend",
        to: account.email,
        message: `Account saved, but Resend (${response.status}) could not send the welcome email: ${detail}`,
      };
    }

    void recordNotificationDeliveryLog({
      accountId: account.id,
      eventType: "welcome_email",
      channel: "email",
      recipient: account.email,
      status: "sent",
      providerMessage: `Sent via Resend${payload?.id ? ` (${payload.id})` : ""}`,
    });

    return {
      attempted: true,
      sent: true,
      channel: "resend",
      to: account.email,
      ...(payload?.id ? { emailId: payload.id } : {}),
      message: `Chopify welcome email sent to ${account.email} via Resend.`,
    };
  } catch (err) {
    console.error("[Chopify] Welcome email network error:", err);
    void recordNotificationDeliveryLog({
      accountId: account.id,
      eventType: "welcome_email",
      channel: "email",
      recipient: account.email,
      status: "failed",
      providerMessage: "Resend API unreachable",
    });
    return {
      attempted: true,
      sent: false,
      channel: "resend",
      to: account.email,
      message: "Account saved, but the Resend email service could not be reached right now.",
    };
  }
}

export function buildChopifiedDeliveredEmailHtml(input: {
  customerName: string;
  orderNumber: string;
  vendorName: string;
  dropPoint: string;
  items: Array<{ name: string; quantity: number; pricePesewas: number }>;
  foodTotalPesewas: number;
  deliveryFeePesewas: number;
  paymentLabel: string;
  paymentStatusLabel?: string | undefined;
  deliveredAt?: string | undefined;
  courierName?: string | null | undefined;
  proofLabel?: string | undefined;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(input.customerName || "Lunch Lover");
  const safeOrderNumber = escapeHtml(input.orderNumber);
  const safeVendor = escapeHtml(input.vendorName);
  const safeDropPoint = escapeHtml(input.dropPoint);
  const safePayment = escapeHtml(input.paymentLabel);
  const safePaymentStatus = escapeHtml(input.paymentStatusLabel || "Paid");
  const safeCourier = input.courierName ? escapeHtml(input.courierName) : "";
  const safeProof = input.proofLabel ? escapeHtml(input.proofLabel) : "";
  const deliveredDate = input.deliveredAt ? new Date(input.deliveredAt) : new Date();
  const formattedDeliveredAt = Number.isNaN(deliveredDate.getTime())
    ? new Date().toLocaleString("en-GH", {
        timeZone: "Africa/Accra",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : deliveredDate.toLocaleString("en-GH", {
        timeZone: "Africa/Accra",
        dateStyle: "medium",
        timeStyle: "short",
      });
  const safeDeliveredAt = escapeHtml(`${formattedDeliveredAt} GMT`);
  const ordersUrl = `${resolvePublicAppUrl()}/orders`;
  const safeOrdersUrl = escapeHtml(ordersUrl);
  const grandTotalPesewas = input.foodTotalPesewas + input.deliveryFeePesewas;
  const fmt = (pesewas: number) => `GH¢${(pesewas / 100).toFixed(2)}`;

  const itemRowsHtml = input.items
    .map(
      (item) => `<tr>
        <td style="padding:8px 4px 8px 0;border-bottom:1px solid #f0ded6;color:#1f1614;font-size:13px;">
          <strong>${item.quantity}x</strong> ${escapeHtml(item.name)}
        </td>
        <td align="right" style="padding:8px 8px;border-bottom:1px solid #f0ded6;color:#6e615d;font-size:12px;white-space:nowrap;">
          ${fmt(item.pricePesewas)}
        </td>
        <td align="right" style="padding:8px 0;border-bottom:1px solid #f0ded6;color:#1f1614;font-size:13px;font-weight:600;white-space:nowrap;">
          ${fmt(item.pricePesewas * item.quantity)}
        </td>
      </tr>`,
    )
    .join("");

  const itemLinesText = input.items
    .map(
      (item) =>
        `- ${item.quantity}x ${item.name} @ ${fmt(item.pricePesewas)} = ${fmt(item.pricePesewas * item.quantity)}`,
    )
    .join("\n");

  const subject = `You have been Chopified! 🎉 Receipt for order ${input.orderNumber}`;

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#faf7f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f1614;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#faf7f4;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #eadfd9;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background-color:#9e2a2b;padding:30px 32px;color:#ffffff;text-align:center;">
                ${buildEmailLogoHeaderHtml()}
                <div style="margin-top:14px;">
                  <span style="display:inline-block;background-color:#facc15;color:#1f1614;font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;padding:5px 12px;border-radius:999px;">
                    Order Delivered · Official Receipt
                  </span>
                </div>
                <h1 style="margin:14px 0 4px;font-size:24px;line-height:1.25;color:#ffffff;">
                  You have been Chopified!
                </h1>
                <p style="margin:0;font-size:13px;opacity:0.92;">
                  Your meal from ${safeVendor} has been delivered safely.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#1f1614;">
                  Hi <strong>${safeName}</strong>,
                </p>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.65;color:#4f4340;">
                  Congratulations — your lunch break just leveled up! Thank you for eating with Chopify and trusting our partner kitchens and couriers. Below is your completed order receipt for your records.
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fdf6f2;border:1px solid #f0ded6;border-radius:12px;margin:20px 0;">
                  <tr>
                    <td style="padding:20px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:12px;border-bottom:1px solid #eadfd9;padding-bottom:10px;">
                        <tr>
                          <td style="font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:#9e2a2b;">
                            Completed Order Receipt
                          </td>
                          <td align="right" style="font-size:12px;font-weight:700;color:#1f1614;">
                            ${safeOrderNumber}
                          </td>
                        </tr>
                      </table>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                        <tr>
                          <td style="padding:0 0 6px;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#6e615d;border-bottom:1px solid #eadfd9;">Item</td>
                          <td align="right" style="padding:0 8px 6px;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#6e615d;border-bottom:1px solid #eadfd9;">Unit</td>
                          <td align="right" style="padding:0 0 6px;font-size:10px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#6e615d;border-bottom:1px solid #eadfd9;">Amount</td>
                        </tr>
                        ${itemRowsHtml}
                        <tr>
                          <td colspan="2" style="padding:10px 0 4px;font-size:13px;color:#6e615d;">Food subtotal</td>
                          <td align="right" style="padding:10px 0 4px;font-size:13px;color:#1f1614;">${fmt(input.foodTotalPesewas)}</td>
                        </tr>
                        <tr>
                          <td colspan="2" style="padding:4px 0;font-size:13px;color:#6e615d;">Delivery fee</td>
                          <td align="right" style="padding:4px 0;font-size:13px;color:#1f1614;">${fmt(input.deliveryFeePesewas)}</td>
                        </tr>
                        <tr>
                          <td colspan="2" style="padding:10px 0 0;border-top:2px solid #9e2a2b;font-size:15px;font-weight:800;color:#1f1614;">Total</td>
                          <td align="right" style="padding:10px 0 0;border-top:2px solid #9e2a2b;font-size:15px;font-weight:800;color:#9e2a2b;">${fmt(grandTotalPesewas)}</td>
                        </tr>
                      </table>
                      <div style="margin-top:14px;padding-top:12px;border-top:1px dashed #d8c7be;font-size:12px;color:#4f4340;line-height:1.65;">
                        <strong>Kitchen:</strong> ${safeVendor}<br />
                        <strong>Delivered to:</strong> ${safeDropPoint}<br />
                        <strong>Delivered at:</strong> ${safeDeliveredAt}<br />
                        ${safeCourier ? `<strong>Courier:</strong> ${safeCourier}<br />` : ""}
                        ${safeProof ? `<strong>Verification:</strong> ${safeProof}<br />` : ""}
                        <strong>Payment method:</strong> ${safePayment} (${safePaymentStatus})
                      </div>
                    </td>
                  </tr>
                </table>

                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px auto 8px;">
                  <tr>
                    <td style="background-color:#9e2a2b;border-radius:999px;">
                      <a href="${safeOrdersUrl}" style="display:inline-block;padding:13px 26px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">
                        Rate your meal &amp; order again
                      </a>
                    </td>
                  </tr>
                </table>

                <p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#4f4340;text-align:center;">
                  Enjoyed your lunch? Take 10 seconds to rate <strong>${safeVendor}</strong> and your courier on Chopify — it helps Accra eat better!
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#faf7f4;border-top:1px solid #eadfd9;padding:18px 32px;font-size:12px;color:#6e615d;text-align:center;">
                <strong>You have been Chopified.</strong> · Good food. Fair prices. A better lunch break.<br />
                Chopify · Accra, Ghana
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `You have been Chopified, ${input.customerName || "Lunch Lover"}!`,
    "",
    `OFFICIAL RECEIPT — Order ${input.orderNumber}`,
    `Kitchen: ${input.vendorName}`,
    `Delivered to: ${input.dropPoint}`,
    `Delivered at: ${formattedDeliveredAt} GMT`,
    ...(input.courierName ? [`Courier: ${input.courierName}`] : []),
    ...(input.proofLabel ? [`Verification: ${input.proofLabel}`] : []),
    "",
    "Items:",
    itemLinesText,
    `Food subtotal: ${fmt(input.foodTotalPesewas)}`,
    `Delivery fee: ${fmt(input.deliveryFeePesewas)}`,
    `Total: ${fmt(grandTotalPesewas)}`,
    `Payment: ${input.paymentLabel} (${input.paymentStatusLabel || "Paid"})`,
    "",
    `Rate your meal and order again: ${ordersUrl}`,
    "",
    "You have been Chopified. — Chopify",
  ].join("\n");

  return { subject, html, text };
}

export async function sendChopifiedDeliveredEmail(input: {
  to: string;
  customerName: string;
  orderNumber: string;
  vendorName: string;
  dropPoint: string;
  items: Array<{ name: string; quantity: number; pricePesewas: number }>;
  foodTotalPesewas: number;
  deliveryFeePesewas: number;
  paymentLabel: string;
  paymentStatusLabel?: string | undefined;
  deliveredAt?: string | undefined;
  courierName?: string | null | undefined;
  proofLabel?: string | undefined;
}): Promise<{
  sent: boolean;
  channel: "resend" | "preview" | "skipped";
  emailId?: string;
  message: string;
}> {
  const cleanEmail = input.to.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      sent: false,
      channel: "skipped",
      message: "No registered email address on file for delivery receipt.",
    };
  }
  const { subject, html, text } = buildChopifiedDeliveredEmailHtml(input);
  try {
    const res = await sendTransactionalEmail({
      to: cleanEmail,
      subject,
      html,
      text,
    });
    return {
      sent: res.sent,
      channel: res.channel,
      ...(res.emailId ? { emailId: res.emailId } : {}),
      message: res.message,
    };
  } catch (err) {
    return {
      sent: false,
      channel: "resend",
      message: err instanceof Error ? err.message : "Could not send Chopified delivery email.",
    };
  }
}

export async function deidentifyAccountInStore(accountId: string): Promise<boolean> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || String(existing.role) === "admin") {
    return false;
  }
  const scrubPhone = `DEL_${accountId.replace(/-/g, "").slice(0, 10)}`;
  const nowIso = new Date().toISOString();
  await saveAccountToStore({
    ...existing,
    fullName: "Deleted Account",
    fullNameLocked: true,
    phone: scrubPhone,
    email: "",
    passwordHash: null,
    passwordSet: false,
    profileCompleted: false,
    onboardingStatus: "temporary",
    updatedAt: nowIso,
  });

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    try {
      await supabase
        .from("couriers")
        .update({
          status: "suspended",
          full_name: "Deleted Account",
          phone: scrubPhone,
          email: "",
          updated_at: nowIso,
        })
        .eq("account_id", accountId);
    } catch {
      // Optional partner table cleanup
    }
    try {
      await supabase
        .from("vendors")
        .update({
          is_open: false,
          billing_status: "paused",
          updated_at: nowIso,
        })
        .eq("id", accountId);
    } catch {
      // Optional partner table cleanup
    }
  }
  return true;
}

export async function adminUpdateAccountInStore(
  accountId: string,
  patch: {
    fullName?: string;
    phone?: string;
    email?: string;
    vendorProfile?: Partial<NonNullable<AccountProfile["vendorProfile"]>>;
    courierProfile?: Partial<NonNullable<AccountProfile["courierProfile"]>>;
    customerPreferences?: Partial<NonNullable<AccountProfile["customerPreferences"]>>;
  },
): Promise<AccountProfile | null> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || String(existing.role) === "admin") {
    return null;
  }
  const nowIso = new Date().toISOString();
  const nextFullName =
    patch.fullName !== undefined && patch.fullName.trim()
      ? patch.fullName.trim().slice(0, 120)
      : existing.fullName;
  const nextPhone = patch.phone !== undefined ? patch.phone.trim().slice(0, 32) : existing.phone;
  const nextEmail = patch.email !== undefined ? patch.email.trim().slice(0, 160) : existing.email;

  const updated: StoredAccount = {
    ...existing,
    fullName: nextFullName,
    phone: nextPhone,
    email: nextEmail,
    ...(patch.vendorProfile
      ? {
          vendorProfile: {
            ...(existing.vendorProfile ?? {}),
            ...patch.vendorProfile,
          } as NonNullable<AccountProfile["vendorProfile"]>,
        }
      : {}),
    ...(patch.courierProfile
      ? {
          courierProfile: {
            ...(existing.courierProfile ?? {}),
            ...patch.courierProfile,
          } as NonNullable<AccountProfile["courierProfile"]>,
        }
      : {}),
    ...(patch.customerPreferences
      ? {
          customerPreferences: {
            ...(existing.customerPreferences ?? {}),
            ...patch.customerPreferences,
          } as NonNullable<AccountProfile["customerPreferences"]>,
        }
      : {}),
    updatedAt: nowIso,
  };

  await saveAccountToStore(updated);

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    if (existing.role === "vendor" && patch.vendorProfile) {
      try {
        await supabase
          .from("vendors")
          .update({
            ...(patch.vendorProfile.shopName ? { name: patch.vendorProfile.shopName } : {}),
            ...(patch.vendorProfile.cuisine ? { cuisine: patch.vendorProfile.cuisine } : {}),
            updated_at: nowIso,
          })
          .eq("id", accountId);
      } catch {
        // Optional sync
      }
    }
    if (existing.role === "courier") {
      try {
        await supabase
          .from("couriers")
          .update({
            full_name: nextFullName,
            phone: nextPhone,
            email: nextEmail,
            ...(patch.courierProfile?.vehicleType
              ? { vehicle_type: patch.courierProfile.vehicleType }
              : {}),
            ...(patch.courierProfile?.plateNumber !== undefined
              ? { plate_number: patch.courierProfile.plateNumber }
              : {}),
            ...(patch.courierProfile?.preferredZone
              ? { preferred_zone: patch.courierProfile.preferredZone }
              : {}),
            updated_at: nowIso,
          })
          .eq("account_id", accountId);
      } catch {
        // Optional sync
      }
    }
  }

  return toPublicAccount(updated);
}

export async function sendTransactionalEmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  bcc?: string | string[];
  replyTo?: string;
}): Promise<{
  sent: boolean;
  channel: "resend" | "preview";
  to: string;
  emailId?: string;
  message: string;
}> {
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const rawRecipients = Array.isArray(input.to) ? input.to : [input.to];
  const recipients = rawRecipients
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => emailPattern.test(entry));
  if (recipients.length === 0) {
    throw new Error("No valid registered email address is on file for this recipient.");
  }
  const primaryRecipient = recipients[0]!;

  const bccList = (Array.isArray(input.bcc) ? input.bcc : input.bcc ? [input.bcc] : [])
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => emailPattern.test(entry) && !recipients.includes(entry));

  const replyToClean =
    input.replyTo && emailPattern.test(input.replyTo.trim().toLowerCase())
      ? input.replyTo.trim().toLowerCase()
      : undefined;

  const resend = resolveResendConfig();
  if (!resend.apiKey) {
    return {
      sent: false,
      channel: "preview",
      to: primaryRecipient,
      message: `RESEND_API_KEY is not configured yet. Email prepared for ${recipients.join(", ")} — add RESEND_API_KEY in Secrets to deliver live emails.`,
    };
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resend.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: input.from?.trim() || resend.fromEmail,
      to: recipients,
      ...(bccList.length > 0 ? { bcc: bccList } : {}),
      ...(replyToClean ? { reply_to: replyToClean } : {}),
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
  });

  const rawText = await response.text();
  let payload: { id?: string; message?: string; error?: string } | null = null;
  try {
    payload = JSON.parse(rawText) as { id?: string; message?: string; error?: string };
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail =
      payload?.message?.trim() ||
      payload?.error?.trim() ||
      rawText
        .replace(/<[^>]+>/g, " ")
        .trim()
        .slice(0, 160) ||
      "Resend API rejected the request.";
    throw new Error(`Email could not be sent (${response.status}): ${detail}`);
  }

  return {
    sent: true,
    channel: "resend",
    to: primaryRecipient,
    ...(payload?.id ? { emailId: payload.id } : {}),
    message: `Email sent to ${recipients.join(", ")} via Resend.`,
  };
}

function extractBareEmailAddress(fromHeader: string): string {
  const angleMatch = /<([^>\s]+@[^>\s]+)>/.exec(fromHeader);
  if (angleMatch?.[1]) return angleMatch[1].trim().toLowerCase();
  const bareMatch = /[^\s<]+@[^\s>]+/.exec(fromHeader);
  return bareMatch?.[0]?.trim().toLowerCase() || "welcome@chopify.shop";
}

export async function sendVendorSpotlightEmailCampaign(input: {
  emails: string[];
  vendorId: string;
  vendorName: string;
  cuisine: string;
  headline: string;
  description: string;
  subject: string;
  menuUrl: string;
}): Promise<{
  totalRecipients: number;
  sentCount: number;
  channel: "resend" | "preview";
}> {
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const uniqueEmails = Array.from(
    new Set(input.emails.map((e) => e.trim().toLowerCase()).filter((e) => emailPattern.test(e))),
  );
  if (uniqueEmails.length === 0) {
    return {
      totalRecipients: 0,
      sentCount: 0,
      channel: resolveResendConfig().apiKey ? "resend" : "preview",
    };
  }

  const safeHeadline = escapeHtml(input.headline);
  const safeVendorName = escapeHtml(input.vendorName);
  const safeCuisine = escapeHtml(input.cuisine || "Ghanaian cuisine");
  const safeDescription = escapeHtml(input.description);
  const safeMenuUrl = escapeHtml(input.menuUrl);

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(input.subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#faf6f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f1916;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width:560px;background-color:#ffffff;border-radius:16px;border:1px solid #eadfd5;overflow:hidden;">
            <tr>
              <td style="background-color:#9e2a2b;padding:22px 26px;text-align:center;">
                ${buildEmailLogoHeaderHtml("New Kitchen Spotlight")}
              </td>
            </tr>
            <tr>
              <td style="padding:26px;">
                <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#9e2a2b;">
                  ${safeCuisine}
                </p>
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;color:#1f1916;">
                  ${safeHeadline}
                </h1>
                <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#4a3f38;">
                  ${safeDescription}
                </p>
                <div style="background-color:#faf6f1;border:1px solid #eadfd5;border-radius:12px;padding:14px 16px;margin-bottom:22px;">
                  <strong style="display:block;font-size:14px;color:#1f1916;">${safeVendorName}</strong>
                  <span style="display:block;margin-top:4px;font-size:13px;color:#6b5c52;">
                    Walk-in shop prices · Pre-order before 11:30 AM for 12:30 PM delivery
                  </span>
                </div>
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="background-color:#9e2a2b;border-radius:10px;">
                      <a href="${safeMenuUrl}" style="display:inline-block;padding:13px 22px;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;">
                        Explore Menu &amp; Order
                      </a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 26px;background-color:#faf6f1;border-top:1px solid #eadfd5;font-size:12px;color:#7a6a60;">
                Sent by Chopify · Accra Lunch Delivery
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `${input.headline}\n\n${input.vendorName} (${input.cuisine})\n${input.description}\n\nExplore menu & order: ${input.menuUrl}`;

  const cfg = resolveResendConfig();
  if (!cfg.apiKey) {
    return {
      totalRecipients: uniqueEmails.length,
      sentCount: 0,
      channel: "preview",
    };
  }

  const senderEmail = extractBareEmailAddress(cfg.fromEmail);
  let sentCount = 0;
  const BATCH_SIZE = 45;
  for (let i = 0; i < uniqueEmails.length; i += BATCH_SIZE) {
    const batch = uniqueEmails.slice(i, i + BATCH_SIZE);
    const res = await sendTransactionalEmail({
      to: [senderEmail],
      bcc: batch,
      subject: input.subject,
      html,
      text,
    });
    if (res.sent) {
      sentCount += batch.length;
    }
  }
  return {
    totalRecipients: uniqueEmails.length,
    sentCount,
    channel: "resend",
  };
}

export async function sendCustomQuoteCustomerEmail(input: {
  toEmail: string;
  customerName: string;
  orderNumber: string;
  vendorName: string;
  quotePesewas: number;
  note?: string;
  breakdown?: Array<{ name: string; pricePesewas: number }>;
}): Promise<void> {
  const email = input.toEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
  const safeName = escapeHtml(input.customerName || "Lunch Lover");
  const safeOrder = escapeHtml(input.orderNumber);
  const safeVendor = escapeHtml(input.vendorName);
  const safeTotal = escapeHtml(`GH¢${(input.quotePesewas / 100).toFixed(2)}`);
  const safeNote = input.note ? escapeHtml(input.note) : "";
  const ordersUrl = `${resolvePublicAppUrl()}/orders?order=${encodeURIComponent(input.orderNumber)}`;
  const safeOrdersUrl = escapeHtml(ordersUrl);

  const breakdownRows = (input.breakdown ?? [])
    .map(
      (item) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #eadfd5;font-size:13px;">${escapeHtml(item.name)}</td><td align="right" style="padding:6px 0;border-bottom:1px solid #eadfd5;font-size:13px;font-weight:700;">GH¢${(item.pricePesewas / 100).toFixed(2)}</td></tr>`,
    )
    .join("");

  const subject = `Price ready for custom order ${input.orderNumber}: GH¢${(input.quotePesewas / 100).toFixed(2)}`;
  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px 16px;background-color:#faf6f1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1f1916;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width:520px;background-color:#ffffff;border-radius:16px;border:1px solid #eadfd5;overflow:hidden;">
            <tr>
              <td style="background-color:#9e2a2b;padding:20px 24px;text-align:center;">
                ${buildEmailLogoHeaderHtml("Custom Order Price Ready", true)}
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <p style="margin:0 0 10px;font-size:15px;">Hi ${safeName},</p>
                <p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#4a3f38;">
                  <strong>${safeVendor}</strong> has priced your custom order <strong>${safeOrder}</strong> at <strong>${safeTotal}</strong>. Pay or approve in your Orders page so the kitchen can start cooking right away.
                </p>
                ${
                  breakdownRows
                    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:14px;">${breakdownRows}</table>`
                    : ""
                }
                ${safeNote ? `<p style="margin:0 0 16px;font-size:13px;color:#6b5c52;">Kitchen note: ${safeNote}</p>` : ""}
                <a href="${safeOrdersUrl}" style="display:inline-block;padding:12px 20px;background-color:#9e2a2b;color:#ffffff;border-radius:10px;text-decoration:none;font-weight:700;font-size:14px;">
                  View Price &amp; Pay Now
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = `Hi ${input.customerName || "there"}, ${input.vendorName} priced custom order ${input.orderNumber} at GH¢${(input.quotePesewas / 100).toFixed(2)}. View price & pay: ${ordersUrl}`;
  await sendTransactionalEmail({ to: email, subject, html, text }).catch(() => undefined);
}

export async function setVendorAccountMenuMode(
  accountId: string,
  menuMode: "daily" | "weekly",
): Promise<AccountProfile | null> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || existing.role !== "vendor") return null;

  const currentProfile: VendorProfileData = existing.vendorProfile ?? {
    shopName: existing.fullName || "Partner Kitchen",
    shopDescription: "",
    cuisine: "Ghanaian local",
    momoNumber: existing.phone,
    momoAccountName: existing.fullName || "",
    menuMode,
    dailyCapacity: 40,
    openingHours: "08:00 – 15:00",
    ghanaCardId: "",
    hygieneCertNumber: "",
    hygieneCertExpiry: "",
    shopAddress: "",
    shopPlaceId: "",
    shopLat: null,
    shopLng: null,
    priceParityDeclared: false,
  };

  const saved = await saveAccountToStore({
    ...existing,
    vendorProfile: {
      ...currentProfile,
      menuMode,
    },
    updatedAt: new Date().toISOString(),
  });
  return toPublicAccount(saved);
}

export async function setVendorAccountPayoutMode(
  accountId: string,
  payoutMode: "instant_momo" | "korapay_next_day",
  momoNetwork?: "" | "mtn" | "telecel" | "airteltigo",
): Promise<AccountProfile | null> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || existing.role !== "vendor") return null;

  const normalizedMode = payoutMode === "instant_momo" ? "instant_momo" : "korapay_next_day";
  const currentProfile: VendorProfileData = existing.vendorProfile ?? {
    shopName: existing.fullName || "Partner Kitchen",
    shopDescription: "",
    cuisine: "Ghanaian local",
    momoNumber: existing.phone,
    momoAccountName: existing.fullName || "",
    menuMode: "daily",
    dailyCapacity: 40,
    openingHours: "08:00 – 15:00",
    ghanaCardId: "",
    hygieneCertNumber: "",
    hygieneCertExpiry: "",
    shopAddress: "",
    shopPlaceId: "",
    shopLat: null,
    shopLng: null,
    priceParityDeclared: false,
    payoutMode: normalizedMode,
    momoNetwork: "",
  };
  const nextNetwork =
    momoNetwork !== undefined
      ? momoNetwork === "mtn" || momoNetwork === "telecel" || momoNetwork === "airteltigo"
        ? momoNetwork
        : ""
      : (currentProfile.momoNetwork ?? "");

  const saved = await saveAccountToStore({
    ...existing,
    vendorProfile: {
      ...currentProfile,
      payoutMode: normalizedMode,
      momoNetwork: nextNetwork,
    },
    updatedAt: new Date().toISOString(),
  });
  return toPublicAccount(saved);
}

export async function setVendorAccountTechSurvey(
  accountId: string,
  score: number,
  dashboardMode: "simple" | "full",
): Promise<AccountProfile | null> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || existing.role !== "vendor") return null;
  const clampedScore = Math.max(1, Math.min(10, Math.round(score)));
  const currentProfile: VendorProfileData = existing.vendorProfile ?? {
    shopName: existing.fullName || "Partner Kitchen",
    shopDescription: "",
    cuisine: "Ghanaian local",
    momoNumber: existing.phone,
    momoAccountName: existing.fullName || "",
    menuMode: "daily",
    dailyCapacity: 40,
    openingHours: "08:00 – 15:00",
    ghanaCardId: "",
    hygieneCertNumber: "",
    hygieneCertExpiry: "",
    shopAddress: "",
    shopPlaceId: "",
    shopLat: null,
    shopLng: null,
    priceParityDeclared: false,
  };
  const nowIso = new Date().toISOString();
  const saved = await saveAccountToStore({
    ...existing,
    vendorProfile: {
      ...currentProfile,
      techExperienceScore: clampedScore,
      dashboardMode,
      techSurveyCompletedAt: nowIso,
    },
    updatedAt: nowIso,
  });
  return toPublicAccount(saved);
}

export async function setVendorAccountDashboardMode(
  accountId: string,
  dashboardMode: "simple" | "full",
): Promise<AccountProfile | null> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || existing.role !== "vendor") return null;
  const currentProfile: VendorProfileData = existing.vendorProfile ?? {
    shopName: existing.fullName || "Partner Kitchen",
    shopDescription: "",
    cuisine: "Ghanaian local",
    momoNumber: existing.phone,
    momoAccountName: existing.fullName || "",
    menuMode: "daily",
    dailyCapacity: 40,
    openingHours: "08:00 – 15:00",
    ghanaCardId: "",
    hygieneCertNumber: "",
    hygieneCertExpiry: "",
    shopAddress: "",
    shopPlaceId: "",
    shopLat: null,
    shopLng: null,
    priceParityDeclared: false,
  };
  const saved = await saveAccountToStore({
    ...existing,
    vendorProfile: {
      ...currentProfile,
      dashboardMode,
      techSurveyCompletedAt: currentProfile.techSurveyCompletedAt ?? new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  });
  return toPublicAccount(saved);
}

export function sanitizeCourierPhotoUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 7_500_000) return undefined;
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" ||
      (parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"))
    ) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function setCourierAccountProfilePhoto(
  accountId: string,
  photoUrl: string,
): Promise<AccountProfile | null> {
  const cleanPhotoUrl = sanitizeCourierPhotoUrl(photoUrl);
  if (!cleanPhotoUrl) {
    throw new Error("Invalid courier profile photo format.");
  }
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || existing.role !== "courier") return null;

  const currentProfile: CourierProfileData = existing.courierProfile ?? {
    vehicleType: "motorbike",
    plateNumber: "",
    ghanaCardId: "",
    momoNumber: existing.phone,
    guarantorName: "",
    guarantorPhone: "",
    preferredZone: "Parliament House · Osu / Ridge",
    orientationAccepted: false,
  };

  const saved = await saveAccountToStore({
    ...existing,
    courierProfile: {
      ...currentProfile,
      profilePhotoUrl: cleanPhotoUrl,
    },
    updatedAt: new Date().toISOString(),
  });
  return toPublicAccount(saved);
}

export async function setCustomerAccountProfilePhoto(
  accountId: string,
  photoUrl: string,
): Promise<AccountProfile | null> {
  const cleanPhotoUrl = sanitizeCourierPhotoUrl(photoUrl);
  if (!cleanPhotoUrl) {
    throw new Error("Invalid customer profile photo format.");
  }
  const existing = await findAccountByIdInStore(accountId);
  if (!existing || existing.role !== "customer") return null;

  const saved = await saveAccountToStore({
    ...existing,
    customerPreferences: {
      ...(existing.customerPreferences ?? {}),
      profilePhotoUrl: cleanPhotoUrl,
    },
    updatedAt: new Date().toISOString(),
  });
  return toPublicAccount(saved);
}

export async function setCustomerSavedDeliverySpots(
  accountId: string,
  spots: SavedDeliverySpot[],
  primarySpotId?: string | null,
): Promise<AccountProfile | null> {
  const existing = await findAccountByIdInStore(accountId);
  if (!existing) return null;

  const cleanSpots = sanitizeSavedDeliverySpots(spots);
  const primary = getPrimarySavedDeliverySpot(cleanSpots, primarySpotId);
  const nextPrefs: CustomerPreferences = {
    ...(existing.customerPreferences ?? {}),
    savedDeliverySpots: cleanSpots,
    savedOfficeAddress: primary?.deliveryType === "office" ? formatSavedOfficeAddress(primary) : "",
    ...(primary
      ? {
          primaryDeliverySpotId: primary.id,
          defaultDeliveryType: primary.deliveryType,
          defaultDropPoint:
            primary.deliveryType === "office"
              ? `Office · ${formatSavedOfficeAddress(primary)}`
              : primary.dropPoint,
        }
      : {}),
  };
  if (!primary) {
    delete nextPrefs.primaryDeliverySpotId;
  }

  const saved = await saveAccountToStore({
    ...existing,
    customerPreferences: nextPrefs,
    updatedAt: new Date().toISOString(),
  });
  return toPublicAccount(saved);
}

export async function saveAccountOnboarding(
  token: string | null | undefined,
  input: {
    fullName?: string | undefined;
    phone?: string | undefined;
    email?: string | undefined;
    newPassword?: string | undefined;
    customerPreferences?: CustomerPreferences | undefined;
    vendorProfile?: VendorProfileData | undefined;
    courierProfile?: CourierProfileData | undefined;
  },
): Promise<AuthSessionPayload> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to save your profile.");
  }

  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found. Please sign in again.");
  }

  let nextName = account.fullName;
  const nextNameLocked = account.fullNameLocked;
  if (typeof input.fullName === "string") {
    const trimmedName = input.fullName.trim().replace(/\s+/g, " ").slice(0, 80);
    if (trimmedName.length < 2) {
      throw new Error("Please provide your full name.");
    }
    nextName = trimmedName;
  } else if (!nextName || nextName.trim().length < 2) {
    throw new Error("Please provide your full name.");
  }

  let nextPhone = account.phone;
  if (typeof input.phone === "string" && input.phone.trim()) {
    const normalized = normalizeGhanaPhone(input.phone);
    if (!normalized || normalized.length < 13) {
      throw new Error("Enter a valid Ghana phone number.");
    }
    nextPhone = normalized;
  } else if (!nextPhone && !account.socialLoginEnabled) {
    throw new Error("A contact phone number is required.");
  }

  let nextEmail = account.email;
  if (typeof input.email === "string") {
    const trimmedEmail = input.email.trim().toLowerCase();
    if (!trimmedEmail) {
      throw new Error("Enter your email address to complete permanent account setup.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      throw new Error("Enter a valid email address.");
    }
    nextEmail = trimmedEmail;
  } else if (!nextEmail) {
    throw new Error("Enter your email address to complete permanent account setup.");
  }

  const { phoneConflict, emailConflict } = await checkPhoneOrEmailConflict({
    excludeId: account.id,
    role: account.role,
    ...(nextPhone ? { phone: nextPhone } : {}),
    emailLower: nextEmail.toLowerCase(),
  });
  if (phoneConflict) {
    throw new Error("That phone number is already linked to another account.");
  }
  if (emailConflict) {
    throw new Error("That email address is already registered to another account.");
  }

  let nextPasswordHash = account.passwordHash;
  let nextPasswordSet = account.passwordSet;
  if (input.newPassword && input.newPassword.length > 0) {
    if (input.newPassword.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }
    nextPasswordHash = hashSecret(input.newPassword);
    nextPasswordSet = true;
  } else if (requiresPasswordForProfileSave(account)) {
    throw new Error("Set a password (at least 8 characters) to finish temporary access setup.");
  }

  let nextVendorProfile = account.vendorProfile;
  if (account.role === "vendor" && input.vendorProfile) {
    if (!input.vendorProfile.shopName.trim()) {
      throw new Error("Enter your shop or kitchen name.");
    }
    if (!input.vendorProfile.shopAddress.trim()) {
      throw new Error("Select or enter your shop location.");
    }
    const rawMode = input.vendorProfile.payoutMode ?? account.vendorProfile?.payoutMode;
    const normalizedPayoutMode: "instant_momo" | "korapay_next_day" =
      rawMode === "instant_momo" ? "instant_momo" : "korapay_next_day";
    const rawNetwork = input.vendorProfile.momoNetwork ?? account.vendorProfile?.momoNetwork ?? "";
    const normalizedNetwork: "" | "mtn" | "telecel" | "airteltigo" =
      rawNetwork === "mtn" || rawNetwork === "telecel" || rawNetwork === "airteltigo"
        ? rawNetwork
        : "";
    nextVendorProfile = {
      ...input.vendorProfile,
      payoutMode: normalizedPayoutMode,
      momoNetwork: normalizedNetwork,
    };
  }

  let nextCourierProfile = account.courierProfile;
  if (account.role === "courier" && input.courierProfile) {
    const cleanedCard = input.courierProfile.ghanaCardId.trim().toUpperCase();
    if (!/^GHA-\d{9}-\d$/.test(cleanedCard)) {
      throw new Error("Enter a valid Ghana Card ID in format GHA-XXXXXXXXX-X.");
    }
    const resolvedPhotoUrl =
      input.courierProfile.profilePhotoUrl !== undefined
        ? sanitizeCourierPhotoUrl(input.courierProfile.profilePhotoUrl)
        : sanitizeCourierPhotoUrl(account.courierProfile?.profilePhotoUrl);
    const incomingVehicle = input.courierProfile.vehicleType;
    const resolvedTier: "outside_rider" | "institutional_foot" =
      incomingVehicle === "motorbike" || incomingVehicle === "bicycle"
        ? "outside_rider"
        : input.courierProfile.courierTier === "institutional_foot" || incomingVehicle === "foot"
          ? "institutional_foot"
          : "outside_rider";
    const resolvedVehicle: "bicycle" | "motorbike" | "foot" =
      resolvedTier === "institutional_foot"
        ? "foot"
        : incomingVehicle === "bicycle"
          ? "bicycle"
          : "motorbike";
    const cleanedGateIds = Array.isArray(input.courierProfile.assignedGateIds)
      ? input.courierProfile.assignedGateIds.map((g) => String(g).trim()).filter(Boolean)
      : account.courierProfile?.assignedGateIds;
    const cleanedZones = Array.isArray(input.courierProfile.operatingZones)
      ? input.courierProfile.operatingZones.map((z) => String(z).trim()).filter(Boolean)
      : account.courierProfile?.operatingZones;
    nextCourierProfile = {
      ...account.courierProfile,
      ...input.courierProfile,
      courierTier: resolvedTier,
      vehicleType: resolvedVehicle,
      ghanaCardId: cleanedCard,
      ...(resolvedTier === "institutional_foot"
        ? {
            assignedInstitutionId:
              input.courierProfile.assignedInstitutionId?.trim() ||
              account.courierProfile?.assignedInstitutionId ||
              "parliament",
            assignedInstitutionName:
              input.courierProfile.assignedInstitutionName?.trim() ||
              account.courierProfile?.assignedInstitutionName ||
              "Parliament House",
            assignedGateIds: cleanedGateIds ?? [],
            institutionAccessNote: (input.courierProfile.institutionAccessNote ?? "")
              .trim()
              .slice(0, 180),
          }
        : {
            operatingZones: cleanedZones ?? [],
          }),
      ...(resolvedPhotoUrl ? { profilePhotoUrl: resolvedPhotoUrl } : {}),
    };
    if (!resolvedPhotoUrl) {
      delete nextCourierProfile.profilePhotoUrl;
    }
  }

  let nextCustomerPreferences = account.customerPreferences;
  if (input.customerPreferences) {
    // Strip any reserved internal keys (e.g. __authMeta, __deviceSessions, __passwordResets)
    const sanitizedIncomingPrefs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input.customerPreferences as Record<string, unknown>)) {
      if (!k.startsWith("__")) {
        sanitizedIncomingPrefs[k] = v;
      }
    }
    const resolvedCustomerPhoto =
      sanitizedIncomingPrefs["profilePhotoUrl"] !== undefined
        ? sanitizeCourierPhotoUrl(String(sanitizedIncomingPrefs["profilePhotoUrl"] ?? ""))
        : sanitizeCourierPhotoUrl(account.customerPreferences?.profilePhotoUrl);
    nextCustomerPreferences = {
      ...(account.customerPreferences ?? {}),
      ...(sanitizedIncomingPrefs as Partial<CustomerPreferences>),
      ...(resolvedCustomerPhoto ? { profilePhotoUrl: resolvedCustomerPhoto } : {}),
    } as CustomerPreferences;
    if (!resolvedCustomerPhoto) {
      delete nextCustomerPreferences.profilePhotoUrl;
    }
  }

  const wasCompleted = account.profileCompleted;
  let updatedAccount: StoredAccount = {
    ...account,
    fullName: nextName,
    fullNameLocked: nextNameLocked,
    phone: nextPhone,
    email: nextEmail,
    passwordHash: nextPasswordHash,
    passwordSet: nextPasswordSet,
    profileCompleted: true,
    onboardingStatus: "active",
    ...(nextCustomerPreferences ? { customerPreferences: nextCustomerPreferences } : {}),
    ...(nextVendorProfile ? { vendorProfile: nextVendorProfile } : {}),
    ...(nextCourierProfile ? { courierProfile: nextCourierProfile } : {}),
    updatedAt: new Date().toISOString(),
  };

  if (input.newPassword && input.newPassword.length >= 8 && updatedAccount.email) {
    const authUserId = await ensureSupabaseAuthUser(updatedAccount, input.newPassword);
    if (authUserId) {
      updatedAccount = { ...updatedAccount, authUserId };
    }
  }

  updatedAccount = await saveAccountToStore(updatedAccount);

  if (updatedAccount.role === "courier") {
    try {
      const { notifyAdminOfPendingCourier } = await import("./ops.server");
      await notifyAdminOfPendingCourier(toPublicAccount(updatedAccount));
    } catch (error) {
      console.warn("[Chopify] Could not dispatch pending courier admin notification:", error);
    }
  } else if (updatedAccount.role === "vendor") {
    try {
      const { ensureNewVendorPendingAndNotify } = await import("./ops.server");
      await ensureNewVendorPendingAndNotify(toPublicAccount(updatedAccount));
    } catch (error) {
      console.warn("[Chopify] Could not dispatch pending vendor admin notification:", error);
    }
  }

  let welcomeEmail: WelcomeEmailResult | undefined;
  if (
    updatedAccount.role !== "customer" &&
    !wasCompleted &&
    updatedAccount.email &&
    !updatedAccount.welcomeEmailSentAt
  ) {
    welcomeEmail = await sendChopifyWelcomeEmail(updatedAccount);
    if (welcomeEmail.sent) {
      updatedAccount = await saveAccountToStore({
        ...updatedAccount,
        welcomeEmailSentAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const nextToken = signToken({
    sub: updatedAccount.id,
    role: updatedAccount.role,
    temporary: false,
    ...(claims.sid ? { sid: claims.sid } : {}),
  });

  return {
    token: nextToken,
    role: updatedAccount.role,
    account: toPublicAccount(updatedAccount),
    ...(welcomeEmail ? { welcomeEmail } : {}),
  };
}

export async function disableSocialLogin(
  token: string | null | undefined,
  input: {
    newPassword: string;
    phone?: string | undefined;
  },
): Promise<AuthSessionPayload> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to update your login settings.");
  }

  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found. Please sign in again.");
  }

  const cleanPassword = input.newPassword ?? "";
  if (cleanPassword.length < 8) {
    throw new Error("Choose a password of at least 8 characters to disable Google sign-in.");
  }

  let nextPhone = account.phone;
  if (typeof input.phone === "string" && input.phone.trim()) {
    const normalized = normalizeGhanaPhone(input.phone);
    if (!normalized || normalized.length < 13) {
      throw new Error("Enter a valid Ghana phone number.");
    }
    const { phoneConflict } = await checkPhoneOrEmailConflict({
      excludeId: account.id,
      role: account.role,
      phone: normalized,
    });
    if (phoneConflict) {
      throw new Error("That phone number is already linked to another account.");
    }
    nextPhone = normalized;
  }

  let updatedAccount: StoredAccount = {
    ...account,
    phone: nextPhone,
    passwordHash: hashSecret(cleanPassword),
    passwordSet: true,
    authProvider: "phone",
    socialLoginEnabled: false,
    socialLoginDisabledAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (updatedAccount.email) {
    const authUserId = await ensureSupabaseAuthUser(updatedAccount, cleanPassword);
    if (authUserId) {
      updatedAccount = { ...updatedAccount, authUserId };
    }
  }

  updatedAccount = await saveAccountToStore(updatedAccount);

  const nextToken = signToken({
    sub: updatedAccount.id,
    role: updatedAccount.role,
    temporary: !updatedAccount.profileCompleted,
    ...(claims.sid ? { sid: claims.sid } : {}),
  });

  return {
    token: nextToken,
    role: updatedAccount.role,
    account: toPublicAccount(updatedAccount),
  };
}

export async function resendWelcomeEmail(token: string | null | undefined): Promise<{
  account: AccountProfile;
  welcomeEmail: WelcomeEmailResult;
}> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to send a confirmation email.");
  }
  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found.");
  }
  if (!account.email) {
    throw new Error("Add and save an email address on your account first.");
  }
  const welcomeEmail = await sendChopifyWelcomeEmail(account);
  let latestAccount = account;
  if (welcomeEmail.sent) {
    latestAccount = await saveAccountToStore({
      ...account,
      welcomeEmailSentAt: new Date().toISOString(),
    });
  }
  return {
    account: toPublicAccount(latestAccount),
    welcomeEmail,
  };
}

function resolveAdminTotpSecret(admin: AdminAuthRecord): {
  secretBase32: string;
  envSecretConfigured: boolean;
} {
  const envRaw = process.env["ADMIN_TOTP_SECRET"]?.toUpperCase().replace(/[^A-Z2-7]/g, "") || "";
  if (envRaw.length >= 16) {
    return { secretBase32: envRaw, envSecretConfigured: true };
  }
  return { secretBase32: admin.totpSecretBase32, envSecretConfigured: false };
}

async function buildAdminQrSetup(secretBase32: string) {
  const otpauthUri = `otpauth://totp/${encodeURIComponent("Chopify:admin")}?secret=${secretBase32}&issuer=Chopify&algorithm=SHA1&digits=6&period=30`;
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#111827",
      light: "#FFFFFF",
    },
  });
  return {
    qrDataUrl,
    manualKey: secretBase32,
    issuer: "Chopify",
    accountName: "admin",
  };
}

function hasAdminRecoveryPasscode(admin: AdminAuthRecord): boolean {
  return Boolean(process.env["ADMIN_PASSCODE"]?.trim() || admin.recoveryPasscodeHash);
}

function verifyConstantTimeText(candidate: string, expected: string): boolean {
  const a = createHash("sha256").update(candidate, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

export async function getAdminTotpStatus(): Promise<AdminTotpStatus> {
  const admin = await loadAdminAuthFromStore();
  const { secretBase32, envSecretConfigured } = resolveAdminTotpSecret(admin);
  const serverTimeUtc = new Date().toISOString();
  const hasRecoveryPasscode = hasAdminRecoveryPasscode(admin);

  if (admin.enrolled) {
    return {
      enrolled: true,
      serverTimeUtc,
      hasRecoveryPasscode,
      envSecretConfigured,
    };
  }

  return {
    enrolled: false,
    serverTimeUtc,
    hasRecoveryPasscode,
    envSecretConfigured,
    setup: await buildAdminQrSetup(secretBase32),
  };
}

export async function verifyAdminTotpLogin(input: {
  username: string;
  code: string;
}): Promise<AuthSessionPayload> {
  const admin = await loadAdminAuthFromStore();
  const cleanUser = input.username.trim().toLowerCase();
  if (cleanUser !== "admin") {
    throw new Error("Invalid admin username. Use username: admin.");
  }

  if (admin.lockedUntil && admin.lockedUntil > Date.now()) {
    const minutesLeft = Math.max(1, Math.ceil((admin.lockedUntil - Date.now()) / 60_000));
    throw new Error(
      `Too many invalid authenticator codes. Try again in ${minutesLeft} minute${minutesLeft === 1 ? "" : "s"}.`,
    );
  }

  const { secretBase32 } = resolveAdminTotpSecret(admin);
  const check = verifyTotpCode(secretBase32, input.code);
  if (!check.valid) {
    const nextFailed = admin.failedAttempts + 1;
    const lockedUntil = nextFailed >= 5 ? Date.now() + 5 * 60 * 1000 : null;
    await saveAdminAuthToStore({
      ...admin,
      failedAttempts: nextFailed,
      lockedUntil,
    });
    if (lockedUntil) {
      throw new Error("Too many invalid codes. Admin login locked for 5 minutes.");
    }
    throw new Error(
      "Invalid 6-digit authenticator code. Verify your device clock is automatic and check the latest 6-digit code in your Authenticator app.",
    );
  }

  // Reject replayed TOTP codes from the same or an earlier 30s time step.
  if (typeof admin.lastUsedStep === "number" && check.step <= admin.lastUsedStep) {
    throw new Error(
      "This 6-digit code was already used. Wait for the next code in your Authenticator app.",
    );
  }

  await saveAdminAuthToStore({
    ...admin,
    enrolled: true,
    lastUsedStep: check.step,
    failedAttempts: 0,
    lockedUntil: null,
  });

  const token = signToken({
    sub: "admin",
    role: "admin",
    temporary: false,
  });

  return {
    token,
    role: "admin",
    adminUsername: "admin",
  };
}

export async function resetAdminTotpWithPasscode(input: {
  username: string;
  passcode: string;
}): Promise<AdminTotpStatus> {
  const admin = await loadAdminAuthFromStore();
  const cleanUser = input.username.trim().toLowerCase();
  if (cleanUser !== "admin") {
    throw new Error("Invalid admin username. Use username: admin.");
  }
  if (admin.lockedUntil && admin.lockedUntil > Date.now()) {
    throw new Error("Too many failed attempts. Try again in 5 minutes.");
  }

  const envPasscode = process.env["ADMIN_PASSCODE"]?.trim() || "";
  const candidate = input.passcode.trim();
  if (!candidate) {
    throw new Error("Enter your admin recovery passcode.");
  }
  if (!envPasscode && !admin.recoveryPasscodeHash) {
    throw new Error(
      "No recovery passcode is configured. Add ADMIN_PASSCODE in Environment Secrets to reset QR setup.",
    );
  }

  const matchesEnv = envPasscode ? verifyConstantTimeText(candidate, envPasscode) : false;
  const matchesStored = admin.recoveryPasscodeHash
    ? verifySecret(candidate, admin.recoveryPasscodeHash)
    : false;

  if (!matchesEnv && !matchesStored) {
    const nextFailed = admin.failedAttempts + 1;
    const lockedUntil = nextFailed >= 5 ? Date.now() + 5 * 60 * 1000 : null;
    await saveAdminAuthToStore({
      ...admin,
      failedAttempts: nextFailed,
      lockedUntil,
    });
    if (lockedUntil) {
      throw new Error("Too many invalid attempts. Locked for 5 minutes.");
    }
    throw new Error("Invalid admin recovery passcode.");
  }

  await saveAdminAuthToStore({
    ...admin,
    enrolled: false,
    lastUsedStep: null,
    failedAttempts: 0,
    lockedUntil: null,
  });

  return getAdminTotpStatus();
}

export async function getAuthenticatedAdminQrSetup(
  token: string | null | undefined,
): Promise<AdminTotpStatus> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const admin = await loadAdminAuthFromStore();
  const { secretBase32, envSecretConfigured } = resolveAdminTotpSecret(admin);
  return {
    enrolled: admin.enrolled,
    serverTimeUtc: new Date().toISOString(),
    hasRecoveryPasscode: hasAdminRecoveryPasscode(admin),
    envSecretConfigured,
    setup: await buildAdminQrSetup(secretBase32),
  };
}

export async function rotateAuthenticatedAdminTotp(
  token: string | null | undefined,
): Promise<AdminTotpStatus> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const admin = await loadAdminAuthFromStore();
  const { envSecretConfigured } = resolveAdminTotpSecret(admin);
  if (envSecretConfigured) {
    throw new Error(
      "ADMIN_TOTP_SECRET is set in Environment Secrets. Update or remove it there to rotate the secret.",
    );
  }
  await saveAdminAuthToStore({
    ...admin,
    totpSecretBase32: encodeBase32(randomBytes(20)),
    enrolled: false,
    lastUsedStep: null,
    failedAttempts: 0,
    lockedUntil: null,
  });
  return getAuthenticatedAdminQrSetup(token);
}

export async function setAdminRecoveryPasscode(
  token: string | null | undefined,
  passcode: string,
): Promise<{ ok: true }> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const clean = passcode.trim();
  if (clean.length < 8) {
    throw new Error("Recovery passcode must be at least 8 characters.");
  }
  const admin = await loadAdminAuthFromStore();
  await saveAdminAuthToStore({
    ...admin,
    recoveryPasscodeHash: hashSecret(clean),
  });
  return { ok: true };
}

// ============================================================================
// Signed-in Device Sessions (Supabase portal_device_sessions + graceful fallback)
// ============================================================================

const DEVICE_SESSION_TOUCH_INTERVAL_MS = 60_000;
const MAX_STORED_DEVICE_SESSIONS = 20;

type PortalDeviceSessionRow = {
  id: string;
  account_id: string;
  role: string;
  device_name: string;
  device_type: string;
  browser: string;
  os: string;
  location_label: string;
  ip_hint: string;
  signed_in_at: string;
  last_active_at: string;
  revoked_at: string | null;
};

function isMissingSupabaseRelationError(
  error: { code?: string; message?: string } | null,
): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function mapSessionRowToRecord(row: PortalDeviceSessionRow): DeviceSessionRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    role: asUserPortalRole(row.role),
    deviceName: row.device_name || "Web browser",
    deviceType:
      row.device_type === "mobile" || row.device_type === "tablet" ? row.device_type : "desktop",
    browser: row.browser || "Browser",
    os: row.os || "Web",
    locationLabel: row.location_label || "Web session",
    ipHint: row.ip_hint || "",
    signedInAt: row.signed_in_at,
    lastActiveAt: row.last_active_at,
    revokedAt: row.revoked_at ?? null,
  };
}

function buildDeviceSessionRecord(
  account: Pick<StoredAccount, "id" | "role">,
  meta?: RequestDeviceMeta,
  sessionId: string = randomUUID(),
): DeviceSessionRecord {
  const now = new Date().toISOString();
  const parsed = parseDeviceInfoFromUserAgent(meta?.userAgent);
  const locationLabel = formatSessionLocation({
    city: meta?.city ?? null,
    region: meta?.region ?? null,
    country: meta?.country ?? null,
  });
  const ipHint = maskClientIp(meta?.ip);
  return {
    id: sessionId,
    accountId: account.id,
    role: account.role,
    deviceName: parsed.deviceName,
    deviceType: parsed.deviceType,
    browser: parsed.browser,
    os: parsed.os,
    locationLabel,
    ipHint,
    signedInAt: now,
    lastActiveAt: now,
    revokedAt: null,
  };
}

async function loadRawDeviceSessionsForAccount(
  account: StoredAccount,
): Promise<{ source: "table" | "fallback"; sessions: DeviceSessionRecord[] }> {
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from("portal_device_sessions")
      .select("*")
      .eq("account_id", account.id)
      .order("last_active_at", { ascending: false })
      .limit(MAX_STORED_DEVICE_SESSIONS);
    if (!error && Array.isArray(data)) {
      return {
        source: "table",
        sessions: (data as PortalDeviceSessionRow[]).map(mapSessionRowToRecord),
      };
    }
    if (error && !isMissingSupabaseRelationError(error)) {
      console.warn("[Chopify] Could not read portal_device_sessions:", error.message);
    }
  }
  return {
    source: "fallback",
    sessions: Array.isArray(account.deviceSessions) ? account.deviceSessions : [],
  };
}

async function saveFallbackDeviceSessions(
  account: StoredAccount,
  sessions: DeviceSessionRecord[],
): Promise<void> {
  const trimmed = [...sessions]
    .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
    .slice(0, MAX_STORED_DEVICE_SESSIONS);
  await saveAccountToStore({
    ...account,
    deviceSessions: trimmed,
  });
}

async function recordDeviceSession(
  account: StoredAccount,
  meta?: RequestDeviceMeta,
): Promise<string> {
  const record = buildDeviceSessionRecord(account, meta);
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from("portal_device_sessions").insert({
      id: record.id,
      account_id: record.accountId,
      role: record.role,
      device_name: record.deviceName,
      device_type: record.deviceType,
      browser: record.browser,
      os: record.os,
      location_label: record.locationLabel,
      ip_hint: record.ipHint,
      signed_in_at: record.signedInAt,
      last_active_at: record.lastActiveAt,
      revoked_at: null,
    });
    if (!error) {
      return record.id;
    }
    if (!isMissingSupabaseRelationError(error)) {
      console.warn("[Chopify] Could not insert portal_device_sessions:", error.message);
    }
  }

  const latest = (await findAccountByIdInStore(account.id)) ?? account;
  const existing = Array.isArray(latest.deviceSessions) ? latest.deviceSessions : [];
  await saveFallbackDeviceSessions(latest, [record, ...existing]);
  return record.id;
}

async function touchOrValidateDeviceSession(
  account: StoredAccount,
  sid: string | undefined,
  meta?: RequestDeviceMeta,
): Promise<{ valid: boolean; sessionId?: string }> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Legacy token without sid -> adopt a session ID silently so the current device shows up
  if (!sid) {
    if (!meta) return { valid: true };
    try {
      const adoptedSid = await recordDeviceSession(account, meta);
      return { valid: true, sessionId: adoptedSid };
    } catch {
      return { valid: true };
    }
  }

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from("portal_device_sessions")
      .select("id, last_active_at, revoked_at")
      .eq("id", sid)
      .eq("account_id", account.id)
      .maybeSingle();

    if (!error) {
      const row = data as {
        id: string;
        last_active_at: string;
        revoked_at: string | null;
      } | null;
      if (row) {
        if (row.revoked_at) return { valid: false };
        const lastMs = Date.parse(row.last_active_at);
        if (!Number.isFinite(lastMs) || nowMs - lastMs >= DEVICE_SESSION_TOUCH_INTERVAL_MS) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          await (supabase as any)
            .from("portal_device_sessions")
            .update({ last_active_at: nowIso })
            .eq("id", sid)
            .eq("account_id", account.id);
        }
        return { valid: true, sessionId: sid };
      }
      // Session row not in table yet (e.g. token existed before SQL migration ran) -> adopt it
      if (meta) {
        const adopted = buildDeviceSessionRecord(account, meta, sid);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (supabase as any).from("portal_device_sessions").upsert({
          id: adopted.id,
          account_id: adopted.accountId,
          role: adopted.role,
          device_name: adopted.deviceName,
          device_type: adopted.deviceType,
          browser: adopted.browser,
          os: adopted.os,
          location_label: adopted.locationLabel,
          ip_hint: adopted.ipHint,
          signed_in_at: adopted.signedInAt,
          last_active_at: adopted.lastActiveAt,
          revoked_at: null,
        });
      }
      return { valid: true, sessionId: sid };
    }

    if (!isMissingSupabaseRelationError(error)) {
      console.warn("[Chopify] Could not verify portal_device_sessions:", error.message);
      return { valid: true, sessionId: sid };
    }
  }

  // Fallback inside portal_accounts.customer_preferences.__deviceSessions / local DB
  const sessions = Array.isArray(account.deviceSessions) ? account.deviceSessions : [];
  const found = sessions.find((s) => s.id === sid);
  if (found) {
    if (found.revokedAt) return { valid: false };
    const lastMs = Date.parse(found.lastActiveAt);
    if (!Number.isFinite(lastMs) || nowMs - lastMs >= DEVICE_SESSION_TOUCH_INTERVAL_MS) {
      const next = sessions.map((s) => (s.id === sid ? { ...s, lastActiveAt: nowIso } : s));
      await saveFallbackDeviceSessions(account, next);
    }
    return { valid: true, sessionId: sid };
  }

  if (meta) {
    const adopted = buildDeviceSessionRecord(account, meta, sid);
    await saveFallbackDeviceSessions(account, [adopted, ...sessions]);
  }
  return { valid: true, sessionId: sid };
}

export async function revokeCurrentSessionOnSignOut(
  token: string | null | undefined,
): Promise<void> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin" || !claims.sid) return;
  const nowIso = new Date().toISOString();
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("portal_device_sessions")
      .update({ revoked_at: nowIso })
      .eq("id", claims.sid)
      .eq("account_id", claims.sub);
    if (!error) return;
    if (!isMissingSupabaseRelationError(error)) return;
  }
  const account = await findAccountByIdInStore(claims.sub);
  if (!account || !account.deviceSessions) return;
  const next = account.deviceSessions.map((s) =>
    s.id === claims.sid ? { ...s, revokedAt: nowIso } : s,
  );
  await saveFallbackDeviceSessions(account, next);
}

export async function listAccountDeviceSessions(
  token: string | null | undefined,
  meta?: RequestDeviceMeta,
): Promise<{ currentSessionId: string | null; sessions: DeviceSessionRecord[] }> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to view your signed-in devices.");
  }
  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found. Please sign in again.");
  }
  const check = await touchOrValidateDeviceSession(account, claims.sid, meta);
  if (!check.valid) {
    throw new Error("This device session has been signed out. Please sign in again.");
  }
  const refreshedAccount = (await findAccountByIdInStore(claims.sub)) ?? account;
  const { sessions } = await loadRawDeviceSessionsForAccount(refreshedAccount);
  const activeSid = check.sessionId ?? claims.sid ?? null;
  return {
    currentSessionId: activeSid,
    sessions: sortDeviceSessions(sessions, activeSid),
  };
}

export async function revokeAccountDeviceSession(
  token: string | null | undefined,
  sessionId: string,
): Promise<{ ok: true; revokedSelf: boolean; sessions: DeviceSessionRecord[] }> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to manage your devices.");
  }
  const targetId = sessionId.trim();
  if (!targetId) {
    throw new Error("Choose a device session to sign out.");
  }
  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found.");
  }

  const nowIso = new Date().toISOString();
  const supabase = getSupabaseAdminClient();
  let handledByTable = false;
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any)
      .from("portal_device_sessions")
      .update({ revoked_at: nowIso })
      .eq("id", targetId)
      .eq("account_id", account.id);
    if (!error) {
      handledByTable = true;
    } else if (!isMissingSupabaseRelationError(error)) {
      throw new Error("Could not sign out that device right now. Please try again.");
    }
  }

  if (!handledByTable) {
    const existing = Array.isArray(account.deviceSessions) ? account.deviceSessions : [];
    const next = existing.map((s) => (s.id === targetId ? { ...s, revokedAt: nowIso } : s));
    await saveFallbackDeviceSessions(account, next);
  }

  if (Array.isArray(account.trustedGoogleDevices) && account.trustedGoogleDevices.length > 0) {
    const filteredTrusted = account.trustedGoogleDevices.filter((d) => d.sessionId !== targetId);
    if (filteredTrusted.length !== account.trustedGoogleDevices.length) {
      const fresh = (await findAccountByIdInStore(account.id)) ?? account;
      await saveAccountToStore({
        ...fresh,
        trustedGoogleDevices: filteredTrusted,
      });
    }
  }

  const latest = (await findAccountByIdInStore(account.id)) ?? account;
  const { sessions } = await loadRawDeviceSessionsForAccount(latest);
  return {
    ok: true,
    revokedSelf: Boolean(claims.sid && claims.sid === targetId),
    sessions: sortDeviceSessions(sessions, claims.sid ?? null),
  };
}

async function revokeAllDeviceSessionsForAccount(
  account: StoredAccount,
  exceptSessionId?: string | null,
): Promise<number> {
  const nowIso = new Date().toISOString();
  const pruneTrustedDevices = async (base: StoredAccount) => {
    if (!Array.isArray(base.trustedGoogleDevices) || base.trustedGoogleDevices.length === 0) {
      return;
    }
    const nextTrusted = exceptSessionId
      ? base.trustedGoogleDevices.filter((d) => d.sessionId === exceptSessionId)
      : [];
    if (nextTrusted.length !== base.trustedGoogleDevices.length) {
      await saveAccountToStore({
        ...base,
        trustedGoogleDevices: nextTrusted,
      });
    }
  };

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query = (supabase as any)
      .from("portal_device_sessions")
      .update({ revoked_at: nowIso })
      .eq("account_id", account.id)
      .is("revoked_at", null);
    if (exceptSessionId) {
      query = query.neq("id", exceptSessionId);
    }
    const { data, error } = await query.select("id");
    if (!error) {
      const latest = (await findAccountByIdInStore(account.id)) ?? account;
      await pruneTrustedDevices(latest);
      return Array.isArray(data) ? data.length : 0;
    }
    if (!isMissingSupabaseRelationError(error)) {
      console.warn("[Chopify] Could not bulk-revoke portal_device_sessions:", error.message);
    }
  }

  const existing = Array.isArray(account.deviceSessions) ? account.deviceSessions : [];
  let revokedCount = 0;
  const next = existing.map((s) => {
    if (s.revokedAt) return s;
    if (exceptSessionId && s.id === exceptSessionId) return s;
    revokedCount += 1;
    return { ...s, revokedAt: nowIso };
  });
  const nextTrusted = Array.isArray(account.trustedGoogleDevices)
    ? exceptSessionId
      ? account.trustedGoogleDevices.filter((d) => d.sessionId === exceptSessionId)
      : []
    : undefined;
  const trustedChanged =
    Array.isArray(account.trustedGoogleDevices) &&
    nextTrusted !== undefined &&
    nextTrusted.length !== account.trustedGoogleDevices.length;
  if (revokedCount > 0 || trustedChanged) {
    await saveAccountToStore({
      ...account,
      deviceSessions: next
        .slice()
        .sort((a, b) => Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt))
        .slice(0, MAX_STORED_DEVICE_SESSIONS),
      ...(nextTrusted !== undefined ? { trustedGoogleDevices: nextTrusted } : {}),
    });
  }
  return revokedCount;
}

export async function revokeOtherAccountDeviceSessions(
  token: string | null | undefined,
): Promise<{ ok: true; revokedCount: number; sessions: DeviceSessionRecord[] }> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to manage your devices.");
  }
  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found.");
  }
  const revokedCount = await revokeAllDeviceSessionsForAccount(account, claims.sid ?? null);
  const latest = (await findAccountByIdInStore(account.id)) ?? account;
  const { sessions } = await loadRawDeviceSessionsForAccount(latest);
  return {
    ok: true,
    revokedCount,
    sessions: sortDeviceSessions(sessions, claims.sid ?? null),
  };
}

// ============================================================================
// Password Change & Email Password Reset (chopify.shop)
// ============================================================================

function hashResetToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function resolvePasswordResetBaseUrl(requestOrigin?: string | null): string {
  const configured = process.env["PUBLIC_APP_URL"]?.trim();
  if (configured) {
    return resolvePublicAppUrl();
  }
  if (process.env["NODE_ENV"] !== "production" && requestOrigin) {
    try {
      const parsed = new URL(requestOrigin);
      const host = parsed.hostname.toLowerCase();
      if (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "chopify.shop" ||
        host === "www.chopify.shop" ||
        host.endsWith(".run.app")
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall through to default production URL
    }
  }
  return resolvePublicAppUrl();
}

function buildPasswordResetEmailHtml(input: {
  fullName: string;
  resetUrl: string;
  role: UserPortalRole;
}): { subject: string; html: string; text: string } {
  const firstName = input.fullName.trim().split(/\s+/)[0] || "there";
  const subject = "Reset your Chopify password";
  const safeName = escapeHtml(firstName);
  const safeUrl = escapeHtml(input.resetUrl);
  const roleLabel = formatRoleLabel(input.role);

  const html = `
<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f8f5f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1b1715;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:18px;border:1px solid #ebe4de;overflow:hidden;">
            <tr>
              <td style="padding:26px 28px 12px 28px;text-align:center;">
                ${buildEmailLogoHeaderHtml("Password reset", true)}
              </td>
            </tr>
            <tr>
              <td style="padding:8px 28px 26px 28px;">
                <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;color:#1b1715;">Reset your password</h1>
                <p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#4a433e;">
                  Hi ${safeName}, we received a request to set a new password for your Chopify ${escapeHtml(roleLabel)} account.
                </p>
                <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#4a433e;">
                  Tap the button below to choose a new password. Once saved, your old password is automatically replaced and other devices will be signed out.
                </p>
                <div style="text-align:center;margin:24px 0;">
                  <a href="${safeUrl}" style="display:inline-block;background:#9e2a2b;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:13px 26px;border-radius:12px;">
                    Reset my password
                  </a>
                </div>
                <p style="margin:0 0 10px 0;font-size:12px;line-height:1.6;color:#736a64;">
                  This link expires in 30 minutes and can only be used once. If you did not request a password reset, you can safely ignore this email.
                </p>
                <p style="margin:12px 0 0 0;font-size:11px;line-height:1.5;color:#8c827b;word-break:break-all;">
                  Or copy this link into your browser:<br />
                  <a href="${safeUrl}" style="color:#9e2a2b;">${safeUrl}</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();

  const text = `Hi ${firstName},\n\nWe received a request to reset the password for your Chopify ${roleLabel} account.\n\nOpen this link within 30 minutes to choose a new password:\n${input.resetUrl}\n\nOnce you set a new password, your old password is automatically replaced.\nIf you did not request this, you can safely ignore this email.`;

  return { subject, html, text };
}

async function storePasswordResetToken(
  account: StoredAccount,
  tokenHash: string,
  expiresAtIso: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const record: StoredPasswordResetToken = {
    id: randomUUID(),
    accountId: account.id,
    email: account.email.toLowerCase(),
    tokenHash,
    expiresAt: expiresAtIso,
    usedAt: null,
    createdAt: nowIso,
  };

  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // Invalidate older unused tokens for this account
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any)
      .from("password_reset_tokens")
      .update({ used_at: nowIso })
      .eq("account_id", account.id)
      .is("used_at", null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from("password_reset_tokens").insert({
      id: record.id,
      account_id: record.accountId,
      email: record.email,
      token_hash: record.tokenHash,
      expires_at: record.expiresAt,
      used_at: null,
      created_at: record.createdAt,
    });
    if (!error) return;
    if (!isMissingSupabaseRelationError(error)) {
      console.warn("[Chopify] Could not insert password_reset_tokens:", error.message);
    }
  }

  // Graceful fallback on portal_accounts.customer_preferences.__passwordResets
  const latest = (await findAccountByIdInStore(account.id)) ?? account;
  const invalidatedExisting = (latest.passwordResets ?? []).map((item) =>
    item.usedAt ? item : { ...item, usedAt: nowIso },
  );
  await saveAccountToStore({
    ...latest,
    passwordResets: [record, ...invalidatedExisting].slice(0, 6),
  });
}

async function findPasswordResetTokenByHash(tokenHash: string): Promise<{
  source: "table" | "fallback";
  tokenRecord: StoredPasswordResetToken;
  account: StoredAccount;
} | null> {
  const supabase = getSupabaseAdminClient();
  if (supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any)
      .from("password_reset_tokens")
      .select("*")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (!error && data) {
      const row = data as {
        id: string;
        account_id: string;
        email: string;
        token_hash: string;
        expires_at: string;
        used_at: string | null;
        created_at: string;
      };
      const account = await findAccountByIdInStore(row.account_id);
      if (!account) return null;
      return {
        source: "table",
        tokenRecord: {
          id: row.id,
          accountId: row.account_id,
          email: row.email,
          tokenHash: row.token_hash,
          expiresAt: row.expires_at,
          usedAt: row.used_at ?? null,
          createdAt: row.created_at,
        },
        account,
      };
    }

    if (error && !isMissingSupabaseRelationError(error)) {
      console.warn("[Chopify] Could not query password_reset_tokens:", error.message);
    }

    // Fallback scan of portal_accounts when migration table doesn't exist yet
    if (isMissingSupabaseRelationError(error) || !data) {
      const { data: rows } = await supabase
        .from("portal_accounts")
        .select("*")
        .not("customer_preferences", "is", null)
        .limit(500);
      for (const rawRow of rows ?? []) {
        const mapped = mapPortalRowToStoredAccount(rawRow);
        const match = (mapped.passwordResets ?? []).find((t) => t.tokenHash === tokenHash);
        if (match) {
          return { source: "fallback", tokenRecord: match, account: mapped };
        }
      }
    }
    return null;
  }

  // Local dev file store
  const db = readDb();
  for (const acc of db.accounts) {
    const match = (acc.passwordResets ?? []).find((t) => t.tokenHash === tokenHash);
    if (match) {
      return { source: "fallback", tokenRecord: match, account: acc };
    }
  }
  return null;
}

async function markPasswordResetTokenUsed(
  source: "table" | "fallback",
  account: StoredAccount,
  tokenHash: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const supabase = getSupabaseAdminClient();
  if (source === "table" && supabase) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (supabase as any)
      .from("password_reset_tokens")
      .update({ used_at: nowIso })
      .eq("token_hash", tokenHash);
    return;
  }

  const latest = (await findAccountByIdInStore(account.id)) ?? account;
  const nextResets = (latest.passwordResets ?? []).map((item) =>
    item.tokenHash === tokenHash || !item.usedAt ? { ...item, usedAt: nowIso } : item,
  );
  await saveAccountToStore({
    ...latest,
    passwordResets: nextResets,
  });
}

export async function changeAccountPassword(
  token: string | null | undefined,
  input: {
    currentPassword?: string | undefined;
    newPassword: string;
    confirmPassword: string;
    signOutOtherDevices?: boolean | undefined;
  },
  deviceMeta?: RequestDeviceMeta,
): Promise<AuthSessionPayload & { revokedOtherSessions: number }> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role === "admin") {
    throw new Error("Sign in first to update your password.");
  }

  const account = await findAccountByIdInStore(claims.sub);
  if (!account) {
    throw new Error("Account session not found. Please sign in again.");
  }

  const hasExistingPassword = Boolean(account.passwordSet && account.passwordHash);
  const validation = validateNewPasswordInput({
    ...(input.currentPassword !== undefined ? { currentPassword: input.currentPassword } : {}),
    newPassword: input.newPassword,
    confirmPassword: input.confirmPassword,
    requireCurrentPassword: hasExistingPassword,
  });
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  if (hasExistingPassword) {
    const matchesCurrent = verifySecret(input.currentPassword ?? "", account.passwordHash!);
    if (!matchesCurrent) {
      throw new Error(
        "Your current password is incorrect. You can also send a password reset link to your email.",
      );
    }
  }

  let updatedAccount: StoredAccount = {
    ...account,
    passwordHash: hashSecret(input.newPassword),
    passwordSet: true,
    updatedAt: new Date().toISOString(),
  };

  if (updatedAccount.email) {
    const authUserId = await ensureSupabaseAuthUser(updatedAccount, input.newPassword);
    if (authUserId) {
      updatedAccount = { ...updatedAccount, authUserId };
    }
  }

  updatedAccount = await saveAccountToStore(updatedAccount);

  const currentSid = claims.sid || (await recordDeviceSession(updatedAccount, deviceMeta));
  let revokedOtherSessions = 0;
  if (input.signOutOtherDevices !== false) {
    revokedOtherSessions = await revokeAllDeviceSessionsForAccount(updatedAccount, currentSid);
  }

  const nextToken = signToken({
    sub: updatedAccount.id,
    role: updatedAccount.role,
    temporary: !updatedAccount.profileCompleted,
    sid: currentSid,
  });

  return {
    token: nextToken,
    role: updatedAccount.role,
    account: toPublicAccount(updatedAccount),
    revokedOtherSessions,
  };
}

export async function requestPasswordResetEmail(input: {
  token?: string | null | undefined;
  identifier?: string | undefined;
  role?: UserPortalRole | undefined;
  requestOrigin?: string | null | undefined;
}): Promise<{
  ok: true;
  sent: boolean;
  channel: "resend" | "preview" | "neutral";
  maskedEmail?: string;
  message: string;
  previewResetUrl?: string;
}> {
  let targetAccount: StoredAccount | null = null;
  let isAuthenticatedRequest = false;

  if (input.token) {
    const claims = verifySessionToken(input.token);
    if (claims && claims.role !== "admin") {
      targetAccount = await findAccountByIdInStore(claims.sub);
      isAuthenticatedRequest = Boolean(targetAccount);
    }
  }

  if (!targetAccount) {
    const rawId = (input.identifier ?? "").trim();
    if (!rawId) {
      throw new Error("Enter your registered email address or phone number.");
    }
    const isEmail = rawId.includes("@");
    const emailLower = isEmail ? rawId.toLowerCase() : "";
    const normalizedPhone = isEmail ? "" : normalizeGhanaPhone(rawId);
    const role: UserPortalRole = input.role ?? "customer";

    if (!isEmail && (!normalizedPhone || normalizedPhone.length < 13)) {
      throw new Error("Enter a valid email address or Ghana phone number.");
    }

    const { matchingRole, otherRoles } = await findAccountsForLoginInStore({
      role,
      isEmail,
      emailLower,
      normalizedPhone,
    });
    const candidates = [...matchingRole, ...otherRoles].filter(
      (a) => !a.phone.startsWith("DEL_") && a.fullName !== "Deleted Account" && Boolean(a.email),
    );
    targetAccount = candidates[0] ?? null;
  }

  if (!targetAccount) {
    return {
      ok: true,
      sent: false,
      channel: "neutral",
      message:
        "If an account with a registered email matches those details, a password reset link has been sent.",
    };
  }

  if (!targetAccount.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetAccount.email)) {
    if (isAuthenticatedRequest) {
      throw new Error(
        "Add and save a valid email address in Account Settings first so we can send your reset link.",
      );
    }
    return {
      ok: true,
      sent: false,
      channel: "neutral",
      message:
        "If an account with a registered email matches those details, a password reset link has been sent.",
    };
  }

  const rateKey = targetAccount.id;
  const nowMs = Date.now();
  const prevRate = passwordResetRateMap.get(rateKey);
  if (prevRate) {
    const sinceLast = nowMs - prevRate.lastRequestedAt;
    if (sinceLast < 60_000) {
      if (isAuthenticatedRequest) {
        const waitSec = Math.ceil((60_000 - sinceLast) / 1000);
        throw new Error(`Please wait ${waitSec}s before requesting another password reset link.`);
      }
      // Return neutral response for unauthenticated requests to prevent account enumeration
      return {
        ok: true,
        sent: false,
        channel: "neutral",
        message:
          "If an account with a registered email matches those details, a password reset link has been sent.",
      };
    }
    if (nowMs - prevRate.windowStartAt < 3_600_000 && prevRate.count >= 5) {
      if (isAuthenticatedRequest) {
        throw new Error("Too many password reset requests. Please try again in an hour.");
      }
      return {
        ok: true,
        sent: false,
        channel: "neutral",
        message:
          "If an account with a registered email matches those details, a password reset link has been sent.",
      };
    }
  }
  const nextCount = prevRate && nowMs - prevRate.windowStartAt < 3_600_000 ? prevRate.count + 1 : 1;
  passwordResetRateMap.set(rateKey, {
    lastRequestedAt: nowMs,
    windowStartAt:
      prevRate && nowMs - prevRate.windowStartAt < 3_600_000 ? prevRate.windowStartAt : nowMs,
    count: nextCount,
  });

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashResetToken(rawToken);
  const expiresAtIso = new Date(nowMs + PASSWORD_RESET_TTL_MS).toISOString();
  await storePasswordResetToken(targetAccount, tokenHash, expiresAtIso);

  const baseUrl = resolvePasswordResetBaseUrl(input.requestOrigin);
  const resetUrl = buildPasswordResetUrl(baseUrl, rawToken);
  const emailContent = buildPasswordResetEmailHtml({
    fullName: targetAccount.fullName,
    resetUrl,
    role: targetAccount.role,
  });

  const emailRes = await sendTransactionalEmail({
    to: targetAccount.email,
    subject: emailContent.subject,
    html: emailContent.html,
    text: emailContent.text,
  });

  const masked = maskEmailAddress(targetAccount.email);
  if (emailRes.channel === "preview") {
    return {
      ok: true,
      sent: true,
      channel: "preview",
      maskedEmail: masked,
      message: `Password reset link prepared for ${masked}.`,
      ...(process.env["NODE_ENV"] !== "production" ? { previewResetUrl: resetUrl } : {}),
    };
  }

  return {
    ok: true,
    sent: true,
    channel: "resend",
    maskedEmail: masked,
    message: `Password reset link sent to ${masked}. Check your inbox and spam folder.`,
  };
}

export async function verifyPasswordResetToken(rawToken: string): Promise<
  | {
      valid: true;
      maskedEmail: string;
      fullName: string;
      role: UserPortalRole;
      expiresAt: string;
    }
  | {
      valid: false;
      reason: "missing" | "invalid" | "used" | "expired";
      message: string;
    }
> {
  const clean = (rawToken ?? "").trim();
  if (!clean || clean.length < 20) {
    return {
      valid: false,
      reason: "missing",
      message: "This password reset link is incomplete or invalid. Request a fresh link below.",
    };
  }
  const found = await findPasswordResetTokenByHash(hashResetToken(clean));
  if (!found) {
    return {
      valid: false,
      reason: "invalid",
      message: "This password reset link is invalid or has already been replaced.",
    };
  }
  if (found.tokenRecord.usedAt) {
    return {
      valid: false,
      reason: "used",
      message: "This password reset link has already been used. Request a new one if needed.",
    };
  }
  if (Date.parse(found.tokenRecord.expiresAt) < Date.now()) {
    return {
      valid: false,
      reason: "expired",
      message:
        "This password reset link has expired (links last 30 minutes). Request a new one below.",
    };
  }
  return {
    valid: true,
    maskedEmail: maskEmailAddress(found.account.email),
    fullName: found.account.fullName,
    role: found.account.role,
    expiresAt: found.tokenRecord.expiresAt,
  };
}

export async function completePasswordReset(
  input: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  },
  deviceMeta?: RequestDeviceMeta,
): Promise<AuthSessionPayload> {
  const cleanToken = (input.token ?? "").trim();
  if (!cleanToken || cleanToken.length < 20) {
    throw new Error("This password reset link is invalid. Please request a new reset email.");
  }

  const validation = validateNewPasswordInput({
    newPassword: input.newPassword,
    confirmPassword: input.confirmPassword,
    requireCurrentPassword: false,
  });
  if (!validation.ok) {
    throw new Error(validation.message);
  }

  const tokenHash = hashResetToken(cleanToken);
  const found = await findPasswordResetTokenByHash(tokenHash);
  if (!found) {
    throw new Error("This password reset link is invalid or expired. Request a new one.");
  }
  if (found.tokenRecord.usedAt) {
    throw new Error("This password reset link was already used. Request a new one if needed.");
  }
  if (Date.parse(found.tokenRecord.expiresAt) < Date.now()) {
    throw new Error("This password reset link has expired. Request a fresh link below.");
  }

  let updatedAccount: StoredAccount = {
    ...found.account,
    passwordHash: hashSecret(input.newPassword),
    passwordSet: true,
    updatedAt: new Date().toISOString(),
  };

  if (updatedAccount.email) {
    const authUserId = await ensureSupabaseAuthUser(updatedAccount, input.newPassword);
    if (authUserId) {
      updatedAccount = { ...updatedAccount, authUserId };
    }
  }

  updatedAccount = await saveAccountToStore(updatedAccount);
  await markPasswordResetTokenUsed(found.source, updatedAccount, tokenHash);

  // Revoke all previous sessions on other devices, then issue a fresh session for this device
  await revokeAllDeviceSessionsForAccount(updatedAccount, null);
  const sid = await recordDeviceSession(updatedAccount, deviceMeta);

  const sessionToken = signToken({
    sub: updatedAccount.id,
    role: updatedAccount.role,
    temporary: !updatedAccount.profileCompleted,
    sid,
  });

  return {
    token: sessionToken,
    role: updatedAccount.role,
    account: toPublicAccount(updatedAccount),
  };
}

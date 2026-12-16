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

type StoredAccount = AccountProfile & {
  passwordHash: string | null;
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
  accounts: StoredAccount[];
  otpChallenges: Record<string, OtpChallenge>;
  admin: AdminAuthRecord;
};

type TokenClaims = {
  sub: string;
  role: PortalRole;
  temporary: boolean;
  exp: number;
};

const DATA_DIR = path.resolve(process.cwd(), ".data");
const DATA_FILE = path.resolve(DATA_DIR, "chopify-auth.json");
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const globalAuthStore = globalThis as typeof globalThis & {
  __chopifySessionSecret?: string;
};

const SESSION_SIGNING_SECRET =
  process.env["AUTH_SESSION_SECRET"]?.trim() ||
  (globalAuthStore.__chopifySessionSecret ??= randomBytes(32).toString("hex"));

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

function verifyTotpCode(
  secretBase32: string,
  code: string,
  lastUsedStep: number | null,
): { valid: boolean; step: number } {
  const clean = code.replace(/\D/g, "");
  if (clean.length !== 6) return { valid: false, step: 0 };
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  // Allow +/- 90 seconds clock drift across mobile authenticator devices
  for (const delta of [0, -1, 1, -2, 2, -3, 3]) {
    const candidateStep = currentStep + delta;
    if (lastUsedStep !== null && candidateStep === lastUsedStep) continue;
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

function readDb(): AuthDatabase {
  if (memoryDb) return memoryDb;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<AuthDatabase>;
      memoryDb = {
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        otpChallenges:
          parsed.otpChallenges && typeof parsed.otpChallenges === "object"
            ? parsed.otpChallenges
            : {},
        admin:
          parsed.admin && parsed.admin.totpSecretBase32 ? parsed.admin : defaultDatabase().admin,
      };
      return memoryDb;
    }
  } catch {
    // Fall back to fresh in-memory store if disk is unreadable
  }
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
  } catch {
    // Ignore filesystem persistence failure in read-only environments
  }
}

export function normalizeGhanaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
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

function cleanEnvSecret(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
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

function signToken(claims: Omit<TokenClaims, "exp">, ttlMs = 12 * 60 * 60 * 1000): string {
  const payload: TokenClaims = {
    ...claims,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", SESSION_SIGNING_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): TokenClaims | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = createHmac("sha256", SESSION_SIGNING_SECRET)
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

function toPublicAccount(account: StoredAccount): AccountProfile {
  const { passwordHash: _ignored, ...rest } = account;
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

  const db = readDb();
  const key = `${input.role}:${normalizedPhone}`;
  const existing = db.otpChallenges[key];
  if (existing?.lockedUntil && existing.lockedUntil > Date.now()) {
    throw new Error("Too many failed OTP attempts. Try again in 15 minutes.");
  }

  const code = String(randomInt(100000, 1000000));
  const salt = randomBytes(16).toString("hex");
  db.otpChallenges[key] = {
    role: input.role,
    phone: normalizedPhone,
    fullName,
    salt,
    codeHash: hashOtp(code, salt),
    expiresAt: Date.now() + 10 * 60 * 1000,
    attempts: 0,
    lockedUntil: null,
  };
  writeDb(db);

  const mnotify = resolveMnotifyBmsConfig();
  if (mnotify.apiKey) {
    const recipient = toGhanaLocalPhone(normalizedPhone);
    const message = `Your Chopify ${input.role} verification code is ${code}. Valid for 10 minutes.`;

    let attempt: Awaited<ReturnType<typeof postMnotifyQuickSms>>;
    try {
      // Try OTP channel first; if the approved Sender ID is standard (not OTP-flagged), retry standard Quick SMS
      attempt = await postMnotifyQuickSms(mnotify.baseUrl, mnotify.apiKey, {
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
    } catch {
      delete db.otpChallenges[key];
      writeDb(db);
      throw new Error(
        "Could not reach mNotify BMS SMS service. Check network access and try again.",
      );
    }

    if (!attempt.ok) {
      delete db.otpChallenges[key];
      writeDb(db);
      throw new Error(extractMnotifyError(attempt.payload, attempt.rawText, attempt.status));
    }

    return { ok: true, phone: normalizedPhone, delivery: "notify" };
  }

  return {
    ok: true,
    phone: normalizedPhone,
    delivery: "preview",
    previewCode: code,
  };
}

export function listRegisteredAccountsInternal(): AccountProfile[] {
  const db = readDb();
  return db.accounts.map(toPublicAccount);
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
  senderId?: string | undefined;
}): Promise<{
  channel: "notify" | "preview";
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
  const mnotify = resolveMnotifyBmsConfig(input.senderId);

  if (mnotify.apiKey && uniquePhones.length > 0) {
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
          channel: "notify",
          recipientCount: uniquePhones.length,
          recipientsMasked,
          ...(res.payload?.summary?._id ? { campaignId: res.payload.summary._id } : {}),
          creditLeft:
            typeof res.payload?.summary?.credit_left === "number"
              ? res.payload.summary.credit_left
              : null,
          providerMessage: res.payload?.message || "Sent via mNotify BMS",
        };
      }
      return {
        channel: "preview",
        recipientCount: uniquePhones.length,
        recipientsMasked,
        providerMessage: extractMnotifyError(res.payload, res.rawText, res.status),
      };
    } catch {
      return {
        channel: "preview",
        recipientCount: uniquePhones.length,
        recipientsMasked,
        providerMessage: "mNotify BMS endpoint unreachable — saved in dispatch queue",
      };
    }
  }

  return {
    channel: "preview",
    recipientCount: uniquePhones.length,
    recipientsMasked,
    providerMessage: mnotify.apiKey
      ? "No valid recipient phone numbers queued"
      : "Preview queue (set MNOTIFY_BMS_API_KEY or NOTIFY_API_KEY for live SMS)",
  };
}

export function verifySmsOtp(input: {
  role: UserPortalRole;
  fullName: string;
  phone: string;
  code: string;
}): AuthSessionPayload {
  const normalizedPhone = normalizeGhanaPhone(input.phone);
  const cleanCode = input.code.replace(/\D/g, "");
  if (!normalizedPhone || cleanCode.length !== 6) {
    throw new Error("Enter the 6-digit SMS code.");
  }

  const db = readDb();
  const key = `${input.role}:${normalizedPhone}`;
  const challenge = db.otpChallenges[key];
  if (!challenge) {
    throw new Error("Request a new SMS verification code first.");
  }
  if (challenge.lockedUntil && challenge.lockedUntil > Date.now()) {
    throw new Error("Too many failed attempts. Try again in 15 minutes.");
  }
  if (challenge.expiresAt < Date.now()) {
    delete db.otpChallenges[key];
    writeDb(db);
    throw new Error("This SMS code has expired. Request a new code.");
  }

  const candidateHash = hashOtp(cleanCode, challenge.salt);
  const match =
    candidateHash.length === challenge.codeHash.length &&
    timingSafeEqual(Buffer.from(candidateHash, "hex"), Buffer.from(challenge.codeHash, "hex"));

  if (!match) {
    const nextAttempts = challenge.attempts + 1;
    challenge.attempts = nextAttempts;
    if (nextAttempts >= 3) {
      challenge.lockedUntil = Date.now() + 15 * 60 * 1000;
      writeDb(db);
      throw new Error("Too many failed attempts. Sign-in locked for 15 minutes.");
    }
    writeDb(db);
    const left = 3 - nextAttempts;
    throw new Error(`Invalid SMS code. ${left} attempt${left === 1 ? "" : "s"} remaining.`);
  }

  delete db.otpChallenges[key];

  let account = db.accounts.find((a) => a.role === input.role && a.phone === normalizedPhone);
  if (!account) {
    const chosenName = input.fullName.trim() || challenge.fullName;
    account = {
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
    };
    db.accounts.push(account);
  } else if (!account.fullName && (input.fullName.trim() || challenge.fullName)) {
    account.fullName = input.fullName.trim() || challenge.fullName;
    account.fullNameLocked = true;
    account.updatedAt = new Date().toISOString();
  }
  writeDb(db);

  const token = signToken({
    sub: account.id,
    role: account.role,
    temporary: !account.passwordSet || !account.profileCompleted,
  });

  return {
    token,
    role: account.role,
    account: toPublicAccount(account),
  };
}

export function signInWithPassword(input: {
  role: UserPortalRole;
  identifier: string;
  password: string;
}): AuthSessionPayload {
  const idClean = input.identifier.trim();
  const isEmailLogin = idClean.includes("@");
  const normalizedPhone = isEmailLogin ? "" : normalizeGhanaPhone(idClean);
  const db = readDb();

  const account = db.accounts.find(
    (a) =>
      a.role === input.role &&
      ((!isEmailLogin && normalizedPhone && a.phone === normalizedPhone) ||
        (a.email && a.email.toLowerCase() === idClean.toLowerCase())),
  );

  if (!account || !account.passwordHash || !verifySecret(input.password, account.passwordHash)) {
    throw new Error("Invalid phone/email or password for this account role.");
  }

  const token = signToken({
    sub: account.id,
    role: account.role,
    temporary: !account.profileCompleted,
  });

  return {
    token,
    role: account.role,
    account: toPublicAccount(account),
  };
}

export function bridgeGoogleAccount(input: {
  role: UserPortalRole;
  email?: string | undefined;
  fullName?: string | undefined;
}): AuthSessionPayload {
  const cleanEmail = (input.email ?? "").trim().toLowerCase();
  const cleanName = (input.fullName ?? "").trim();
  const db = readDb();

  let account = cleanEmail
    ? db.accounts.find((a) => a.role === input.role && a.email.toLowerCase() === cleanEmail)
    : undefined;

  if (!account) {
    account = {
      id: randomUUID(),
      role: input.role,
      fullName: cleanName,
      fullNameLocked: Boolean(cleanName),
      phone: "",
      email: cleanEmail,
      passwordHash: null,
      passwordSet: false,
      profileCompleted: false,
      onboardingStatus: "temporary",
      updatedAt: new Date().toISOString(),
    };
    db.accounts.push(account);
    writeDb(db);
  }

  const token = signToken({
    sub: account.id,
    role: account.role,
    temporary: !account.passwordSet || !account.profileCompleted,
  });

  return {
    token,
    role: account.role,
    account: toPublicAccount(account),
  };
}

export function getAccountFromToken(token: string | null | undefined): {
  role: PortalRole;
  account?: AccountProfile;
  adminUsername?: string;
} | null {
  const claims = verifySessionToken(token);
  if (!claims) return null;
  if (claims.role === "admin") {
    return { role: "admin", adminUsername: "admin" };
  }
  const db = readDb();
  const account = db.accounts.find((a) => a.id === claims.sub);
  if (!account) return null;
  return { role: account.role, account: toPublicAccount(account) };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function resolveResendConfig() {
  const apiKey = cleanEnvSecret(process.env["RESEND_API_KEY"]);
  const fromEmail =
    cleanEnvSecret(process.env["RESEND_FROM_EMAIL"]) || "Chopify <onboarding@resend.dev>";
  return { apiKey, fromEmail };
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

  const nextNote =
    account.role === "vendor"
      ? "Your kitchen portal is ready for daily or weekly menu management, Google Maps pickup coordinates, and lunch batch prep."
      : account.role === "courier"
        ? "Your courier dispatch profile is active. Ensure at least GH¢20.00 Courier Credit to go online and claim Parliament House runs."
        : "You can now sign in anytime using your Ghana phone number or email address and password, and place lunch orders before the 11:30 AM cut-off.";

  const subject = `Welcome to Chopify — Your ${roleLabel} account is confirmed`;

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
              <td style="background-color:#9e2a2b;padding:28px 32px;color:#ffffff;">
                <div style="font-size:26px;font-weight:800;letter-spacing:-0.8px;">
                  Chop<span style="color:#facc15;">ify</span><span style="color:#facc15;">.</span>
                </div>
                <div style="margin-top:6px;font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:0.9;">
                  Your lunch, sorted · Account Confirmed
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#1f1614;">
                  Welcome to Chopify, ${safeName}!
                </h1>
                <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#4f4340;">
                  Your permanent access setup is complete and your registration email has been confirmed. ${escapeHtml(nextNote)}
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
    `Your permanent ${roleLabel} account is now active and your email (${account.email}) is confirmed.`,
    nextNote,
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
    return {
      attempted: false,
      sent: false,
      channel: "preview",
      to: account.email,
      message:
        "Permanent account saved. Add RESEND_API_KEY in Environment Secrets to deliver branded Chopify welcome emails via Resend.",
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
      return {
        attempted: true,
        sent: false,
        channel: "resend",
        to: account.email,
        message: `Account activated, but Resend (${response.status}) could not send the welcome email: ${detail}`,
      };
    }

    return {
      attempted: true,
      sent: true,
      channel: "resend",
      to: account.email,
      ...(payload?.id ? { emailId: payload.id } : {}),
      message: `Branded Chopify confirmation email sent to ${account.email} via Resend.`,
    };
  } catch {
    return {
      attempted: true,
      sent: false,
      channel: "resend",
      to: account.email,
      message: "Account activated, but the Resend email service could not be reached right now.",
    };
  }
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

  const db = readDb();
  const account = db.accounts.find((a) => a.id === claims.sub);
  if (!account) {
    throw new Error("Account session not found. Please sign in again.");
  }

  const wasCompleted = account.profileCompleted;
  const previousEmail = account.email.toLowerCase();

  if (!account.fullNameLocked) {
    const nextName = (input.fullName ?? "").trim();
    if (nextName.length < 2) {
      throw new Error("Please provide your full name.");
    }
    account.fullName = nextName;
    account.fullNameLocked = true;
  }

  if (typeof input.phone === "string" && input.phone.trim()) {
    const normalized = normalizeGhanaPhone(input.phone);
    if (!normalized || normalized.length < 13) {
      throw new Error("Enter a valid Ghana phone number.");
    }
    const phoneConflict = db.accounts.some(
      (other) =>
        other.id !== account.id && other.role === account.role && other.phone === normalized,
    );
    if (phoneConflict) {
      throw new Error("That phone number is already linked to another account.");
    }
    account.phone = normalized;
  } else if (!account.phone) {
    throw new Error("A contact phone number is required.");
  }

  if (typeof input.email === "string") {
    const trimmedEmail = input.email.trim().toLowerCase();
    if (!trimmedEmail) {
      throw new Error("Enter your email address to complete permanent account setup.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      throw new Error("Enter a valid email address.");
    }
    const emailConflict = db.accounts.some(
      (other) =>
        other.id !== account.id &&
        other.role === account.role &&
        other.email.toLowerCase() === trimmedEmail,
    );
    if (emailConflict) {
      throw new Error("That email address is already registered to another account.");
    }
    account.email = trimmedEmail;
  } else if (!account.email) {
    throw new Error("Enter your email address to complete permanent account setup.");
  }

  if (input.newPassword && input.newPassword.length > 0) {
    if (input.newPassword.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }
    account.passwordHash = hashSecret(input.newPassword);
    account.passwordSet = true;
  } else if (!account.passwordSet) {
    throw new Error("Set a password (at least 8 characters) to finish temporary access setup.");
  }

  if (account.role === "vendor" && input.vendorProfile) {
    if (!input.vendorProfile.shopName.trim()) {
      throw new Error("Enter your shop or kitchen name.");
    }
    if (input.vendorProfile.shopLat === null || input.vendorProfile.shopLng === null) {
      throw new Error("Pick your shop location on Google Maps.");
    }
    account.vendorProfile = input.vendorProfile;
  }

  if (account.role === "courier" && input.courierProfile) {
    if (!input.courierProfile.ghanaCardId.trim()) {
      throw new Error("Enter your Ghana Card / national ID.");
    }
    account.courierProfile = input.courierProfile;
  }

  if (input.customerPreferences) {
    account.customerPreferences = {
      ...(account.customerPreferences ?? {}),
      ...input.customerPreferences,
    };
  }

  account.profileCompleted = true;
  account.onboardingStatus = "active";
  account.updatedAt = new Date().toISOString();
  writeDb(db);

  const emailChanged = Boolean(account.email) && account.email.toLowerCase() !== previousEmail;
  const shouldSendWelcomeEmail =
    Boolean(account.email) && (!wasCompleted || emailChanged || !account.welcomeEmailSentAt);

  let welcomeEmail: WelcomeEmailResult | undefined;
  if (shouldSendWelcomeEmail) {
    welcomeEmail = await sendChopifyWelcomeEmail(account);
    if (welcomeEmail.sent) {
      account.welcomeEmailSentAt = new Date().toISOString();
      writeDb(db);
    }
  }

  const nextToken = signToken({
    sub: account.id,
    role: account.role,
    temporary: false,
  });

  return {
    token: nextToken,
    role: account.role,
    account: toPublicAccount(account),
    ...(welcomeEmail ? { welcomeEmail } : {}),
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
  const db = readDb();
  const account = db.accounts.find((a) => a.id === claims.sub);
  if (!account) {
    throw new Error("Account session not found.");
  }
  if (!account.email) {
    throw new Error("Add and save an email address on your account first.");
  }
  const welcomeEmail = await sendChopifyWelcomeEmail(account);
  if (welcomeEmail.sent) {
    account.welcomeEmailSentAt = new Date().toISOString();
    writeDb(db);
  }
  return {
    account: toPublicAccount(account),
    welcomeEmail,
  };
}

function resolveAdminTotpSecret(db: AuthDatabase): {
  secretBase32: string;
  envSecretConfigured: boolean;
} {
  const envRaw = process.env["ADMIN_TOTP_SECRET"]?.toUpperCase().replace(/[^A-Z2-7]/g, "") || "";
  if (envRaw.length >= 16) {
    return { secretBase32: envRaw, envSecretConfigured: true };
  }
  return { secretBase32: db.admin.totpSecretBase32, envSecretConfigured: false };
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

function hasAdminRecoveryPasscode(db: AuthDatabase): boolean {
  return Boolean(process.env["ADMIN_PASSCODE"]?.trim() || db.admin.recoveryPasscodeHash);
}

function verifyConstantTimeText(candidate: string, expected: string): boolean {
  const a = createHash("sha256").update(candidate, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

export async function getAdminTotpStatus(): Promise<AdminTotpStatus> {
  const db = readDb();
  const { secretBase32, envSecretConfigured } = resolveAdminTotpSecret(db);
  const serverTimeUtc = new Date().toISOString();
  const hasRecoveryPasscode = hasAdminRecoveryPasscode(db);

  if (db.admin.enrolled) {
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

export function verifyAdminTotpLogin(input: {
  username: string;
  code: string;
}): AuthSessionPayload {
  const db = readDb();
  const cleanUser = input.username.trim().toLowerCase();
  if (cleanUser !== "admin") {
    throw new Error("Invalid admin username. Use username: admin.");
  }

  if (db.admin.lockedUntil && db.admin.lockedUntil > Date.now()) {
    throw new Error("Too many invalid authenticator codes. Try again in 5 minutes.");
  }

  const { secretBase32 } = resolveAdminTotpSecret(db);
  const check = verifyTotpCode(secretBase32, input.code, db.admin.lastUsedStep);
  if (!check.valid) {
    db.admin.failedAttempts += 1;
    if (db.admin.failedAttempts >= 5) {
      db.admin.lockedUntil = Date.now() + 5 * 60 * 1000;
      writeDb(db);
      throw new Error("Too many invalid codes. Admin login locked for 5 minutes.");
    }
    writeDb(db);
    throw new Error(
      "Invalid 6-digit authenticator code. Verify your device clock is automatic and scan the current QR code.",
    );
  }

  db.admin.enrolled = true;
  db.admin.lastUsedStep = check.step;
  db.admin.failedAttempts = 0;
  db.admin.lockedUntil = null;
  writeDb(db);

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
  const db = readDb();
  const cleanUser = input.username.trim().toLowerCase();
  if (cleanUser !== "admin") {
    throw new Error("Invalid admin username. Use username: admin.");
  }
  if (db.admin.lockedUntil && db.admin.lockedUntil > Date.now()) {
    throw new Error("Too many failed attempts. Try again in 5 minutes.");
  }

  const envPasscode = process.env["ADMIN_PASSCODE"]?.trim() || "";
  const candidate = input.passcode.trim();
  if (!candidate) {
    throw new Error("Enter your admin recovery passcode.");
  }
  if (!envPasscode && !db.admin.recoveryPasscodeHash) {
    throw new Error(
      "No recovery passcode is configured. Add ADMIN_PASSCODE in Environment Secrets to reset QR setup.",
    );
  }

  const matchesEnv = envPasscode ? verifyConstantTimeText(candidate, envPasscode) : false;
  const matchesStored = db.admin.recoveryPasscodeHash
    ? verifySecret(candidate, db.admin.recoveryPasscodeHash)
    : false;

  if (!matchesEnv && !matchesStored) {
    db.admin.failedAttempts += 1;
    if (db.admin.failedAttempts >= 5) {
      db.admin.lockedUntil = Date.now() + 5 * 60 * 1000;
      writeDb(db);
      throw new Error("Too many invalid attempts. Locked for 5 minutes.");
    }
    writeDb(db);
    throw new Error("Invalid admin recovery passcode.");
  }

  db.admin.enrolled = false;
  db.admin.lastUsedStep = null;
  db.admin.failedAttempts = 0;
  db.admin.lockedUntil = null;
  writeDb(db);

  return getAdminTotpStatus();
}

export async function getAuthenticatedAdminQrSetup(
  token: string | null | undefined,
): Promise<AdminTotpStatus> {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const db = readDb();
  const { secretBase32, envSecretConfigured } = resolveAdminTotpSecret(db);
  return {
    enrolled: db.admin.enrolled,
    serverTimeUtc: new Date().toISOString(),
    hasRecoveryPasscode: hasAdminRecoveryPasscode(db),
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
  const db = readDb();
  const { envSecretConfigured } = resolveAdminTotpSecret(db);
  if (envSecretConfigured) {
    throw new Error(
      "ADMIN_TOTP_SECRET is set in Environment Secrets. Update or remove it there to rotate the secret.",
    );
  }
  db.admin.totpSecretBase32 = encodeBase32(randomBytes(20));
  db.admin.enrolled = false;
  db.admin.lastUsedStep = null;
  db.admin.failedAttempts = 0;
  db.admin.lockedUntil = null;
  writeDb(db);
  return getAuthenticatedAdminQrSetup(token);
}

export function setAdminRecoveryPasscode(
  token: string | null | undefined,
  passcode: string,
): { ok: true } {
  const claims = verifySessionToken(token);
  if (!claims || claims.role !== "admin") {
    throw new Error("Admin authentication required.");
  }
  const clean = passcode.trim();
  if (clean.length < 8) {
    throw new Error("Recovery passcode must be at least 8 characters.");
  }
  const db = readDb();
  db.admin.recoveryPasscodeHash = hashSecret(clean);
  writeDb(db);
  return { ok: true };
}

export async function reverseGeocodeCoordinates(input: { lat: number; lng: number }): Promise<{
  formattedAddress: string;
  placeId: string;
  quotaExceeded: boolean;
}> {
  const apiKey =
    process.env["GOOGLE_MAPS_API_KEY"]?.trim() || process.env["VITE_GOOGLE_MAPS_API_KEY"]?.trim();
  const fallbackLabel = `Accra (${input.lat.toFixed(5)}, ${input.lng.toFixed(5)})`;

  if (!apiKey) {
    return { formattedAddress: fallbackLabel, placeId: "", quotaExceeded: false };
  }

  try {
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.searchParams.set("latlng", `${input.lat},${input.lng}`);
    url.searchParams.set("key", apiKey);

    const res = await fetch(url.toString());
    if (res.status === 429) {
      return { formattedAddress: fallbackLabel, placeId: "", quotaExceeded: true };
    }

    const payload = (await res.json()) as {
      status?: string;
      results?: Array<{ formatted_address?: string; place_id?: string }>;
    };

    if (payload.status === "OVER_QUERY_LIMIT" || payload.status === "RESOURCE_EXHAUSTED") {
      return { formattedAddress: fallbackLabel, placeId: "", quotaExceeded: true };
    }

    const first = payload.results?.[0];
    if (payload.status === "OK" && first?.formatted_address) {
      return {
        formattedAddress: first.formatted_address,
        placeId: first.place_id ?? "",
        quotaExceeded: false,
      };
    }
  } catch {
    // Fall back to coordinate label when reverse geocoding service is unreachable
  }

  return { formattedAddress: fallbackLabel, placeId: "", quotaExceeded: false };
}

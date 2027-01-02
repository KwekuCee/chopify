import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  mapNetworkToMoolreChannel,
  normalizeGhanaMomoForMoolre,
  parseMoolreSignatureHeader,
  validateMoolreApiUrl,
  validateMoolreCheckoutUrl,
  type MoolreChannel,
  type ParsedMoolreWebhookEvent,
} from "./moolre";
import { hasSupabaseAdminConfig, resolveSupabaseAdminEnv } from "./supabase-admin.server";

export type MoolrePaymentPurpose =
  | "vendor_commission"
  | "courier_bond"
  | "courier_credit_topup"
  | "customer_order"
  | "courier_tip"
  | "blue_gate_fee"
  | "customer_wallet";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function readCleanMoolreEnv(name: string): string {
  const raw = process.env[name]?.trim() || "";
  if (
    raw.length >= 2 &&
    ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
  ) {
    return raw.slice(1, -1).trim();
  }
  return raw;
}

function getMoolrePrivateKeyOrEmpty(): string {
  return readCleanMoolreEnv("MOOLRE_API_KEY");
}

function getMoolreRawPublicKeyOrEmpty(): string {
  return readCleanMoolreEnv("MOOLRE_API_PUBKEY");
}

function getMoolrePublicKeyOrEmpty(): string {
  return getMoolreRawPublicKeyOrEmpty() || getMoolrePrivateKeyOrEmpty();
}

function getMoolreApiUserOrEmpty(): string {
  return readCleanMoolreEnv("MOOLRE_API_USER");
}

function getMoolreAccountNumberOrEmpty(): string {
  return readCleanMoolreEnv("MOOLRE_ACCOUNT_NUMBER");
}

function getMoolreWebhookSecretOrEmpty(): string {
  return readCleanMoolreEnv("MOOLRE_WEBHOOK_SECRET") || readCleanMoolreEnv("MOOLRE_SIGNING_SECRET");
}

export function isMoolreConfigured(): boolean {
  return Boolean(getMoolrePublicKeyOrEmpty()) && hasSupabaseAdminConfig();
}

export function isMoolreAutoPayoutsEnabled(): boolean {
  const explicit = readCleanMoolreEnv("MOOLRE_PAYOUTS_ENABLED").toLowerCase();
  if (explicit === "false" || explicit === "0" || explicit === "off") return false;
  return isMoolreConfigured() && Boolean(getMoolrePrivateKeyOrEmpty());
}

export function getMoolreApiBaseUrl(): string {
  return validateMoolreApiUrl(process.env["MOOLRE_API_URL"]);
}

export type MoolrePayoutHealth = {
  configured: boolean;
  autoPayoutsEnabled: boolean;
  hasApiKey: boolean;
  hasApiUser: boolean;
  hasAccountNumber: boolean;
  keyMatchesPubkey: boolean;
  apiUrl: string;
  issues: string[];
};

/**
 * Non-secret static diagnostic check for Moolre transfer/payout configuration.
 * Never returns credential values; safe to show strictly in the Admin console.
 */
export function getMoolrePayoutHealth(): MoolrePayoutHealth {
  const privateKey = getMoolrePrivateKeyOrEmpty();
  const rawPubKey = getMoolreRawPublicKeyOrEmpty();
  const apiUser = getMoolreApiUserOrEmpty();
  const accountNumber = getMoolreAccountNumberOrEmpty();
  const autoPayoutsEnabled = isMoolreAutoPayoutsEnabled();
  const explicitOff = ["false", "0", "off"].includes(
    readCleanMoolreEnv("MOOLRE_PAYOUTS_ENABLED").toLowerCase(),
  );
  const keyMatchesPubkey = Boolean(privateKey && rawPubKey && privateKey === rawPubKey);

  let apiUrl = "https://api.moolre.com";
  const issues: string[] = [];
  try {
    apiUrl = getMoolreApiBaseUrl();
  } catch (err) {
    issues.push(err instanceof Error ? err.message : "MOOLRE_API_URL is invalid.");
  }

  if (!privateKey) {
    issues.push(
      "MOOLRE_API_KEY is missing. Set it to your Moolre Private API Key (not your Public Key).",
    );
  }
  if (keyMatchesPubkey) {
    issues.push(
      "MOOLRE_API_KEY is identical to MOOLRE_API_PUBKEY. Moolre transfers require your separate Private API Key — pasting the Public Key causes 'Failed authentication' (AIN01).",
    );
  }
  if (!apiUser) {
    issues.push(
      "MOOLRE_API_USER is missing. Moolre requires your exact Moolre username in the X-API-USER header for transfers.",
    );
  }
  if (!accountNumber) {
    issues.push(
      "MOOLRE_ACCOUNT_NUMBER is missing. Set the Moolre wallet account number linked to your Private API Key.",
    );
  }
  if (explicitOff) {
    issues.push(
      "MOOLRE_PAYOUTS_ENABLED is set to false. Set it to true to enable instant automatic MoMo transfers.",
    );
  }

  return {
    configured: isMoolreConfigured(),
    autoPayoutsEnabled,
    hasApiKey: Boolean(privateKey),
    hasApiUser: Boolean(apiUser),
    hasAccountNumber: Boolean(accountNumber),
    keyMatchesPubkey,
    apiUrl,
    issues,
  };
}

export function formatMoolreTransferError(
  code: string,
  rawMessage: string,
  httpStatus: number,
): string {
  const upperCode = code.trim().toUpperCase();
  const cleanMessage = rawMessage.trim();
  const looksAuthError =
    upperCode === "AIN01" ||
    upperCode === "AIN02" ||
    upperCode === "AIN03" ||
    upperCode === "AIN04" ||
    upperCode === "AIN05" ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    /failed\s*auth|auth(?:entication)?\s*fail|invalid\s*(?:api\s*)?key|unauthori[sz]ed|api\s*access\s*not\s*activated/i.test(
      cleanMessage,
    );

  if (!looksAuthError) {
    return cleanMessage || `Moolre disbursement failed with status ${httpStatus}.`;
  }

  const health = getMoolrePayoutHealth();
  if (upperCode === "AIN04" || /api\s*access\s*not\s*activated/i.test(cleanMessage)) {
    return "Moolre API access is not activated for this wallet (AIN04). Open your Moolre dashboard and enable API Access & Transfers on that wallet.";
  }
  if (upperCode === "AIN02") {
    return "Moolre wallet account number is missing (AIN02). Set MOOLRE_ACCOUNT_NUMBER to the exact wallet linked to your Private API Key.";
  }
  if (upperCode === "AIN03" || upperCode === "AIN05") {
    return `Moolre rejected these credentials for the configured wallet (${upperCode}). Verify MOOLRE_API_KEY (Private Key), MOOLRE_API_USER, and MOOLRE_ACCOUNT_NUMBER all come from the same live Moolre API Service.`;
  }
  const extraHint = health.keyMatchesPubkey
    ? " MOOLRE_API_KEY currently matches MOOLRE_API_PUBKEY — replace it with your separate Private API Key."
    : !health.hasApiUser
      ? " MOOLRE_API_USER is missing."
      : !health.hasAccountNumber
        ? " MOOLRE_ACCOUNT_NUMBER is missing."
        : " Confirm MOOLRE_API_KEY is your Private API Key (not Public/VAS key), MOOLRE_API_USER matches your exact Moolre username, and both match the live wallet and API Access setting.";
  return `Moolre authentication failed${upperCode ? ` (${upperCode})` : ""}${cleanMessage ? `: ${cleanMessage}.` : "."}${extraHint}`;
}

function requireSupabaseConfig() {
  const config = resolveSupabaseAdminEnv();
  if (!config.url || !config.serviceRoleKey) {
    throw new Error(
      "Moolre payments require SUPABASE_URL and the server-only SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  return config;
}

async function callPaymentRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { url, serviceRoleKey } = requireSupabaseConfig();
  const headers = new Headers({
    apikey: serviceRoleKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  });
  if (!serviceRoleKey.startsWith("sb_secret_")) {
    headers.set("Authorization", `Bearer ${serviceRoleKey}`);
  }

  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(args),
  });
  const responseText = await response.text();
  let responseBody: unknown = null;
  if (responseText) {
    try {
      responseBody = JSON.parse(responseText) as unknown;
    } catch {
      throw new Error(`Supabase RPC ${name} returned invalid JSON.`);
    }
  }
  if (!response.ok) {
    const message =
      isRecord(responseBody) && typeof responseBody["message"] === "string"
        ? responseBody["message"]
        : `Supabase RPC ${name} failed with status ${response.status}.`;
    const lowerMessage = message.toLowerCase();
    if (
      (isRecord(responseBody) && responseBody["code"] === "PGRST202") ||
      lowerMessage.includes("could not find the function") ||
      (lowerMessage.includes("function public.") && lowerMessage.includes("does not exist"))
    ) {
      throw new Error(
        "Payment ledger procedures are missing in Supabase. Run the payment SQL migrations in the Supabase SQL Editor.",
      );
    }
    if (
      lowerMessage.includes("unsupported payment purpose") ||
      lowerMessage.includes("korapay_payment_intents_purpose_check") ||
      lowerMessage.includes("korapay_payment_intents_scope_check")
    ) {
      throw new Error(
        "Database payment rules need an update for courier tips, Blue Gate fees, and promo discounts. Run supabase/upgrades-v8-tips-momo-stk-vendors.sql in the Supabase SQL Editor.",
      );
    }
    throw new Error(message);
  }
  return responseBody as T;
}

function getPublicAppUrl(): string {
  const configured = process.env["PUBLIC_APP_URL"]?.trim();
  const vercelHost = process.env["VERCEL_URL"]?.trim();
  const value = configured || (vercelHost ? `https://${vercelHost}` : "");
  if (!value) {
    throw new Error("Set PUBLIC_APP_URL or VERCEL_URL before starting Moolre checkout.");
  }
  const url = new URL(value);
  if (url.protocol !== "https:") {
    throw new Error("PUBLIC_APP_URL must use HTTPS for Moolre checkout and webhook delivery.");
  }
  return url.origin;
}

export function getMoolreWebhookUrl(): string {
  const explicit = process.env["MOOLRE_WEBHOOK_URL"]?.trim();
  if (explicit) {
    const parsed = new URL(explicit);
    if (parsed.protocol !== "https:") {
      throw new Error("MOOLRE_WEBHOOK_URL must use HTTPS.");
    }
    return parsed.toString();
  }
  return `${getPublicAppUrl()}/api/moolre/webhook`;
}

function buildMoolreHeaders(
  kind: "public" | "private",
  idempotencyKey?: string,
): Record<string, string> {
  const apiKey = kind === "private" ? getMoolrePrivateKeyOrEmpty() : getMoolrePublicKeyOrEmpty();
  if (!apiKey) {
    throw new Error(
      kind === "private"
        ? "Moolre payouts require the server-only MOOLRE_API_KEY."
        : "Moolre is not configured. Set MOOLRE_API_KEY (or MOOLRE_API_PUBKEY) on the server.",
    );
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const apiUser = getMoolreApiUserOrEmpty();
  if (apiUser) {
    headers["X-API-USER"] = apiUser;
  }
  if (kind === "private") {
    headers["X-API-KEY"] = apiKey;
  } else {
    headers["X-API-PUBKEY"] = apiKey;
    // Also send X-API-KEY when only a single key is configured and pubkey is not distinct.
    if (!process.env["MOOLRE_API_PUBKEY"]?.trim()) {
      headers["X-API-KEY"] = apiKey;
    }
  }
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey.slice(0, 128);
  }
  return headers;
}

function isMoolreSuccessFlag(value: unknown): boolean {
  return value === 1 || value === "1" || value === true || value === "true";
}

async function markPaymentInitializationFailed(reference: string): Promise<void> {
  await callPaymentRpc("chopgate_process_korapay_webhook", {
    p_reference: reference,
    p_provider_reference: "",
    p_event: "charge.failed",
    p_data_status: "failed",
    p_amount_pesewas: 0,
    p_currency: "GHS",
  });
}

export type MoolreCheckoutInput = {
  accountId: string;
  amountPesewas: number;
  customerEmail: string;
  customerName: string;
  purpose: MoolrePaymentPurpose;
  returnPath: string;
  vendorId?: string;
  periodStart?: string;
  orderId?: string;
  narration?: string;
  channels?: Array<"mobile_money" | "card">;
};

export async function createMoolreCheckout(input: MoolreCheckoutInput): Promise<{
  reference: string;
  checkoutUrl: string;
}> {
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    throw new Error("Enter a valid payment amount.");
  }
  const customerEmail = input.customerEmail.trim().toLowerCase();
  if (!customerEmail) {
    throw new Error("Add an email address to your account before making an online payment.");
  }

  const baseUrl = getMoolreApiBaseUrl();
  const headers = buildMoolreHeaders("public");
  const appUrl = getPublicAppUrl();
  const webhookUrl = getMoolreWebhookUrl();
  const returnPath = input.returnPath.trim();
  if (!returnPath.startsWith("/") || returnPath.startsWith("//")) {
    throw new Error("Invalid payment return path.");
  }

  const reference =
    input.purpose === "customer_wallet"
      ? `CWALLET${randomUUID().replace(/-/g, "").toUpperCase().slice(0, 24)}`
      : `CHOP${randomUUID().replace(/-/g, "").toUpperCase()}`;
  const intentArgs: Record<string, unknown> = {
    p_reference: reference,
    p_account_id: input.accountId,
    p_purpose: input.purpose,
    p_amount_pesewas: amountPesewas,
    p_vendor_id: input.vendorId ?? null,
    p_period_start: input.periodStart ?? null,
  };
  if (
    input.purpose === "customer_order" ||
    input.purpose === "courier_tip" ||
    input.purpose === "blue_gate_fee"
  ) {
    intentArgs["p_order_id"] = input.orderId ?? null;
  }
  if (input.purpose === "customer_wallet") {
    try {
      await callPaymentRpc("chopgate_create_korapay_payment_intent", intentArgs);
    } catch {
      // Allow Chopify Wallet deposits even before the optional DB purpose constraint update is applied
    }
  } else {
    await callPaymentRpc("chopgate_create_korapay_payment_intent", intentArgs);
  }

  const defaultNarration =
    input.purpose === "vendor_commission"
      ? "Weekly Chopify vendor commission"
      : input.purpose === "courier_bond"
        ? "Refundable Chopify courier security bond"
        : input.purpose === "customer_order"
          ? "Chopify customer lunch order"
          : input.purpose === "courier_tip"
            ? "Chopify courier tip"
            : input.purpose === "blue_gate_fee"
              ? "Chopify Blue Gate pickup fee"
              : input.purpose === "customer_wallet"
                ? "Chopify Wallet deposit"
                : "Chopify courier credit top-up";

  const accountNumber = getMoolreAccountNumberOrEmpty();
  const redirectUrl =
    input.purpose === "customer_wallet"
      ? `${appUrl}${returnPath}${returnPath.includes("?") ? "&" : "?"}walletRef=${encodeURIComponent(reference)}`
      : `${appUrl}${returnPath}`;
  const payload: Record<string, unknown> = {
    type: 1,
    amount: (amountPesewas / 100).toFixed(2),
    email: customerEmail,
    externalref: reference,
    currency: "GHS",
    reusable: 0,
    callback: webhookUrl,
    redirect: redirectUrl,
    metadata: {
      purpose: input.purpose,
      customerName: input.customerName.trim() || customerEmail,
      narration: (input.narration?.trim() || defaultNarration).slice(0, 120),
    },
  };
  if (accountNumber) {
    payload["accountnumber"] = accountNumber;
  }

  const response = await fetch(`${baseUrl}/embed/link`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const responseText = await response.text();
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("Moolre returned an invalid response; the payment intent remains pending.");
  }
  const responseRecord = isRecord(responseBody) ? responseBody : null;
  const accepted = responseRecord !== null && isMoolreSuccessFlag(responseRecord["status"]);
  if (!response.ok || !accepted) {
    const message =
      responseRecord && typeof responseRecord["message"] === "string"
        ? responseRecord["message"]
        : `Moolre checkout initialization failed with status ${response.status}.`;
    if (response.status < 500 && responseRecord && !isMoolreSuccessFlag(responseRecord["status"])) {
      await markPaymentInitializationFailed(reference);
    }
    throw new Error(message);
  }
  const data = isRecord(responseRecord["data"]) ? responseRecord["data"] : null;
  const rawUrl =
    data?.["authorization_url"] ?? data?.["url"] ?? data?.["link"] ?? data?.["checkout_url"];
  const checkoutUrl = validateMoolreCheckoutUrl(rawUrl);
  await callPaymentRpc("chopgate_set_korapay_checkout_url", {
    p_reference: reference,
    p_checkout_url: checkoutUrl,
  });
  return { reference, checkoutUrl };
}

export async function chargeMoolreMobileMoneyStk(input: {
  accountId: string;
  amountPesewas: number;
  customerEmail: string;
  customerName: string;
  mobileNumberLocal: string;
  channel: MoolreChannel;
  purpose: MoolrePaymentPurpose;
  returnPath: string;
  vendorId?: string;
  orderId?: string;
  narration?: string;
  otpCode?: string;
  existingReference?: string;
  sessionId?: string;
}): Promise<{
  reference: string;
  providerReference: string;
  status: "otp_required" | "processing" | "success";
  requiresOtp: boolean;
  sessionId?: string;
  message: string;
}> {
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    throw new Error("Enter a valid payment amount.");
  }
  const payer = normalizeGhanaMomoForMoolre(input.mobileNumberLocal);
  if (!payer) {
    throw new Error("Enter a valid 10-digit Ghana Mobile Money number (e.g. 024 000 0000).");
  }

  const baseUrl = getMoolreApiBaseUrl();
  const returnPath = input.returnPath.trim();
  if (!returnPath.startsWith("/") || returnPath.startsWith("//")) {
    throw new Error("Invalid Moolre return path.");
  }

  const cleanOtp = (input.otpCode ?? "").replace(/\D/g, "").slice(0, 10);
  const cleanExistingRef = (input.existingReference ?? "").trim();
  const isOtpContinuation = Boolean(cleanOtp && /^CHOP[A-Z0-9]{10,64}$/.test(cleanExistingRef));
  const reference = isOtpContinuation
    ? cleanExistingRef
    : `CHOP${randomUUID().replace(/-/g, "").toUpperCase()}`;

  if (!isOtpContinuation) {
    const intentArgs: Record<string, unknown> = {
      p_reference: reference,
      p_account_id: input.accountId,
      p_purpose: input.purpose,
      p_amount_pesewas: amountPesewas,
      p_vendor_id: input.vendorId ?? null,
      p_period_start: null,
      p_order_id: input.orderId ?? null,
    };
    await callPaymentRpc("chopgate_create_korapay_payment_intent", intentArgs);
  }

  const accountNumber = getMoolreAccountNumberOrEmpty();
  const basePayload: Record<string, unknown> = {
    type: 1,
    channel: input.channel,
    currency: "GHS",
    payer,
    amount: (amountPesewas / 100).toFixed(2),
    externalref: reference,
    reference: (input.narration?.trim() || "Chopify Mobile Money payment").slice(0, 120),
  };
  if (accountNumber) {
    basePayload["accountnumber"] = accountNumber;
  }
  try {
    basePayload["callback"] = getMoolreWebhookUrl();
  } catch {
    // Allow STK push when PUBLIC_APP_URL is not set in local dev/tests; dashboard webhook still applies
  }

  const sendPaymentRequest = async (opts: {
    idempotencyKey: string;
    otpCode?: string;
    sessionId?: string;
  }) => {
    const reqHeaders = buildMoolreHeaders("public", opts.idempotencyKey);
    const reqPayload: Record<string, unknown> = { ...basePayload };
    if (opts.otpCode) {
      reqPayload["otpcode"] = opts.otpCode;
    }
    if (opts.sessionId?.trim()) {
      reqPayload["sessionid"] = opts.sessionId.trim();
    }
    const res = await fetch(`${baseUrl}/open/transact/payment`, {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify(reqPayload),
    });
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      throw new Error(
        "Payment gateway returned an invalid response while sending your MoMo PIN prompt.",
      );
    }
    const rec = isRecord(parsed) ? parsed : null;
    const recCode = typeof rec?.["code"] === "string" ? rec["code"].trim().toUpperCase() : "";
    const recMessage = typeof rec?.["message"] === "string" ? rec["message"].trim() : "";
    const recDataObj = isRecord(rec?.["data"]) ? rec["data"] : null;
    const recDataStr =
      typeof rec?.["data"] === "string" && rec["data"].trim() ? rec["data"].trim() : "";
    return { res, rec, recCode, recMessage, recDataObj, recDataStr };
  };

  let step = await sendPaymentRequest({
    idempotencyKey: isOtpContinuation ? `${reference}-otp` : `${reference}-init`,
    ...(cleanOtp ? { otpCode: cleanOtp } : {}),
    ...(input.sessionId?.trim() ? { sessionId: input.sessionId.trim() } : {}),
  });

  // Moolre returns code TP14 / 200_OTP_REQ when first-time MoMo numbers need an SMS OTP verification.
  const requiresOtp =
    step.recCode === "TP14" ||
    step.recCode === "200_OTP_REQ" ||
    (isMoolreSuccessFlag(step.rec?.["status"]) && /otp/i.test(step.recMessage));

  if (requiresOtp) {
    const providerReference =
      typeof step.recDataObj?.["transactionid"] === "string"
        ? step.recDataObj["transactionid"]
        : typeof step.recDataObj?.["reference"] === "string"
          ? step.recDataObj["reference"]
          : step.recDataStr || reference;
    const sessionId =
      typeof step.recDataObj?.["sessionid"] === "string" && step.recDataObj["sessionid"].trim()
        ? step.recDataObj["sessionid"].trim()
        : undefined;
    return {
      reference,
      providerReference,
      status: "otp_required",
      requiresOtp: true,
      ...(sessionId ? { sessionId } : {}),
      message:
        step.recMessage ||
        "A verification OTP SMS has been sent to your phone. Enter the code below to trigger your MoMo PIN prompt.",
    };
  }

  let accepted = step.rec !== null && isMoolreSuccessFlag(step.rec["status"]);
  if (!step.res.ok || !accepted) {
    const message = step.recMessage || `MoMo prompt could not start (status ${step.res.status}).`;
    if (
      !isOtpContinuation &&
      step.res.status < 500 &&
      step.rec &&
      !isMoolreSuccessFlag(step.rec["status"])
    ) {
      await markPaymentInitializationFailed(reference);
    }
    throw new Error(message);
  }

  // CRITICAL MOOLRE 3-STEP FLOW:
  // Submitting `otpcode` ONLY verifies the payer's phone number and returns TP17
  // ("Phone no. Verification Successful."). It does NOT dispatch the USSD PIN prompt yet.
  // We must immediately re-send the payment request WITHOUT `otpcode` to trigger TR099 (USSD prompt).
  const isPhoneVerificationOnly =
    step.recCode === "TP17" ||
    /phone\s*no\.?\s*verification\s*successful/i.test(step.recMessage) ||
    (isOtpContinuation &&
      step.recCode !== "TR099" &&
      step.recCode !== "P01" &&
      step.recCode !== "SS01" &&
      Number(step.recDataObj?.["txstatus"]) !== 1 &&
      /verif/i.test(step.recMessage));

  if (isPhoneVerificationOnly) {
    const verifiedSessionId =
      (typeof step.recDataObj?.["sessionid"] === "string" && step.recDataObj["sessionid"].trim()) ||
      input.sessionId?.trim() ||
      undefined;
    step = await sendPaymentRequest({
      idempotencyKey: reference,
      ...(verifiedSessionId ? { sessionId: verifiedSessionId } : {}),
    });
    accepted = step.rec !== null && isMoolreSuccessFlag(step.rec["status"]);
    if (!step.res.ok || !accepted) {
      const message =
        step.recMessage ||
        `Phone verified, but MoMo USSD prompt could not be triggered (status ${step.res.status}).`;
      throw new Error(message);
    }
  }

  const rawTxId = step.recDataObj?.["transactionid"];
  const providerReference =
    typeof rawTxId === "string" && rawTxId.trim()
      ? rawTxId.trim()
      : typeof rawTxId === "number" && Number.isFinite(rawTxId)
        ? String(rawTxId)
        : typeof step.recDataObj?.["reference"] === "string" && step.recDataObj["reference"].trim()
          ? step.recDataObj["reference"].trim()
          : step.recDataStr || reference;
  const txStatus = Number(step.recDataObj?.["txstatus"]);
  const chargeStatus: "processing" | "success" =
    txStatus === 1 || step.recCode === "P01" || step.recCode === "SS01" ? "success" : "processing";
  const providerMessage =
    (typeof step.recDataObj?.["message"] === "string" && step.recDataObj["message"].trim()) ||
    step.recMessage ||
    `MoMo USSD PIN prompt sent to ${payer}. Approve it on your phone — confirmation updates automatically.`;

  return {
    reference,
    providerReference,
    status: chargeStatus,
    requiresOtp: false,
    message: providerMessage,
  };
}

export async function verifyMoolreTransaction(reference: string): Promise<{
  status: "success" | "failed" | "pending" | "not_found";
  amountPesewas: number;
  currency: string;
  providerReference: string;
  rawData: Record<string, unknown> | null;
}> {
  const cleanRef = reference.trim();
  if (!cleanRef) {
    throw new Error("Missing Moolre payment reference to verify.");
  }
  const baseUrl = getMoolreApiBaseUrl();
  const privateKey = getMoolrePrivateKeyOrEmpty();
  const publicKey = getMoolrePublicKeyOrEmpty();
  const apiKey = privateKey || publicKey;
  if (!apiKey) {
    throw new Error("Moolre is not configured on the server.");
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-API-KEY": apiKey,
    ...(publicKey ? { "X-API-PUBKEY": publicKey } : {}),
  };
  const apiUser = getMoolreApiUserOrEmpty();
  if (apiUser) headers["X-API-USER"] = apiUser;

  const accountNumber = getMoolreAccountNumberOrEmpty();
  const queryStatus = async (idtype: 1 | 2) => {
    const body: Record<string, unknown> = {
      type: 1,
      idtype,
      id: cleanRef,
    };
    if (accountNumber) body["accountnumber"] = accountNumber;

    const response = await fetch(`${baseUrl}/open/transact/status`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const responseText = await response.text();
    let responseBody: unknown = null;
    try {
      responseBody = responseText ? (JSON.parse(responseText) as unknown) : null;
    } catch {
      throw new Error("Could not parse Moolre verification response.");
    }
    const record = isRecord(responseBody) ? responseBody : null;
    return { response, record };
  };

  let { response, record } = await queryStatus(1);
  // If externalref lookup returns not found and ID looks like a numeric Moolre transaction ID, retry with idtype=2.
  const firstCode = typeof record?.["code"] === "string" ? record["code"].trim().toUpperCase() : "";
  const firstData = isRecord(record?.["data"]) ? record["data"] : null;
  const firstNotFound =
    Number(firstData?.["txstatus"]) === 3 ||
    firstCode === "SS02" ||
    (!isMoolreSuccessFlag(record?.["status"]) &&
      typeof record?.["message"] === "string" &&
      /not\s*found/i.test(record["message"]));

  if (firstNotFound && /^\d{5,20}$/.test(cleanRef)) {
    ({ response, record } = await queryStatus(2));
  }

  const accepted = record !== null && isMoolreSuccessFlag(record["status"]);
  const recordCode =
    typeof record?.["code"] === "string" ? record["code"].trim().toUpperCase() : "";
  const recordMessage = typeof record?.["message"] === "string" ? record["message"].trim() : "";

  if (!response.ok || !accepted) {
    if (
      response.status === 404 ||
      recordCode === "SS02" ||
      /not\s*found|no\s+transaction/i.test(recordMessage)
    ) {
      return {
        status: "not_found",
        amountPesewas: 0,
        currency: "GHS",
        providerReference: cleanRef,
        rawData: isRecord(record?.["data"]) ? record["data"] : null,
      };
    }
    const message =
      recordMessage || `Could not verify payment status with Moolre (${response.status}).`;
    throw new Error(message);
  }
  const data = isRecord(record?.["data"]) ? record["data"] : null;
  const txStatusRaw = data?.["txstatus"];
  const txStatusNum = Number(txStatusRaw);
  let status: "success" | "failed" | "pending" | "not_found" = "pending";
  if (
    txStatusRaw !== undefined &&
    txStatusRaw !== null &&
    txStatusRaw !== "" &&
    Number.isFinite(txStatusNum)
  ) {
    if (txStatusNum === 1) status = "success";
    else if (txStatusNum === 2) status = "failed";
    else if (txStatusNum === 3) status = "not_found";
    else status = "pending";
  } else if (typeof data?.["status"] === "string") {
    const s = data["status"].toLowerCase();
    if (s === "success" || s === "succeeded" || s === "completed") status = "success";
    else if (s === "failed" || s === "declined" || s === "reversed") status = "failed";
  } else if (recordCode === "SS01" || recordCode === "P01") {
    status = "success";
  }
  const currency =
    typeof data?.["currency"] === "string" && data["currency"].trim()
      ? data["currency"].trim().toUpperCase()
      : "GHS";
  const parsedAmount = Number(data?.["amount"]);
  const parsedValue = Number(data?.["value"]);
  const effectiveAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? parsedAmount
      : Number.isFinite(parsedValue) && parsedValue > 0
        ? parsedValue
        : 0;
  const amountPesewas = effectiveAmount > 0 ? Math.round(effectiveAmount * 100) : 0;
  const rawTxId = data?.["transactionid"];
  const providerReference =
    typeof rawTxId === "string" && rawTxId.trim()
      ? rawTxId.trim()
      : typeof rawTxId === "number" && Number.isFinite(rawTxId)
        ? String(rawTxId)
        : typeof data?.["thirdpartyref"] === "string" && data["thirdpartyref"].trim()
          ? data["thirdpartyref"].trim()
          : typeof data?.["externalref"] === "string" && data["externalref"].trim()
            ? data["externalref"].trim()
            : cleanRef;
  return { status, amountPesewas, currency, providerReference, rawData: data };
}

/**
 * Verifies Moolre's `X-Moolre-Signature` header (`t=<unix>,v1=<hex>`) using HMAC-SHA256
 * over `<t>.<rawBody>` and enforces a 5-minute replay window with constant-time equality.
 */
export function isValidMoolreSignature(
  rawBody: string,
  signatureHeader: string | null,
  options?: {
    secretOverride?: string;
    nowSeconds?: number;
    maxSkewSeconds?: number;
  },
): boolean {
  const secret = (options?.secretOverride ?? getMoolreWebhookSecretOrEmpty()).trim();
  if (!secret || !signatureHeader) return false;
  const parsed = parseMoolreSignatureHeader(signatureHeader);
  if (!parsed) return false;
  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxSkewSeconds = options?.maxSkewSeconds ?? 300;
  if (Math.abs(nowSeconds - parsed.timestamp) > maxSkewSeconds) {
    return false;
  }
  const expectedHex = createHmac("sha256", secret)
    .update(`${parsed.timestamp}.${rawBody}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const providedBuf = Buffer.from(parsed.v1, "hex");
  return expectedBuf.length === providedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Constant-time check for Moolre payment callbacks that include `data.secret`
 * instead of the `X-Moolre-Signature` header.
 */
export function isValidMoolreCallbackSecret(parsedBody: unknown, secretOverride?: string): boolean {
  const secret = (secretOverride ?? getMoolreWebhookSecretOrEmpty()).trim();
  if (!secret || !isRecord(parsedBody)) return false;
  const dataObj = isRecord(parsedBody["data"]) ? parsedBody["data"] : null;
  const provided = dataObj?.["secret"] ?? parsedBody["secret"];
  if (typeof provided !== "string" || !provided.trim()) return false;
  const expectedBuf = Buffer.from(secret, "utf8");
  const providedBuf = Buffer.from(provided.trim(), "utf8");
  return expectedBuf.length === providedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Authenticates an incoming Moolre webhook or callback request.
 * - If `X-Moolre-Signature` is present, strict HMAC-SHA256 verification is required.
 * - If `X-Moolre-Signature` is absent, falls back strictly to constant-time `data.secret` check.
 * - Unsigned requests are always rejected.
 */
export function verifyMoolreWebhookRequest(
  rawBody: string,
  signatureHeader: string | null,
  parsedBody: unknown,
  options?: { secretOverride?: string; nowSeconds?: number },
): boolean {
  if (signatureHeader && signatureHeader.trim()) {
    return isValidMoolreSignature(rawBody, signatureHeader, options);
  }
  if (process.env["MOOLRE_REQUIRE_HMAC"] === "true") {
    console.warn(
      "[Moolre] Rejected unsigned webhook because MOOLRE_REQUIRE_HMAC=true (missing X-Moolre-Signature).",
    );
    return false;
  }
  const ok = isValidMoolreCallbackSecret(parsedBody, options?.secretOverride);
  if (ok && process.env["NODE_ENV"] === "production") {
    console.warn(
      "[Moolre] Accepted callback using legacy data.secret fallback without X-Moolre-Signature. Enable HMAC signatures and set MOOLRE_REQUIRE_HMAC=true once configured.",
    );
  }
  return ok;
}

export async function applyMoolrePaymentEvent(event: ParsedMoolreWebhookEvent): Promise<unknown> {
  if (!event.reference) {
    throw new Error("Moolre payment webhook is missing an external reference.");
  }
  const isFailureEvent = event.status === "failed";
  if (!isFailureEvent && event.amountPesewas <= 0) {
    throw new Error("Moolre payment webhook is missing a valid amount.");
  }
  return callPaymentRpc("chopgate_process_korapay_webhook", {
    p_reference: event.reference,
    p_provider_reference: event.providerReference || event.reference,
    p_event: isFailureEvent ? "charge.failed" : "charge.success",
    p_data_status: isFailureEvent ? "failed" : "success",
    p_amount_pesewas: event.amountPesewas,
    p_currency: (event.currency || "GHS").toUpperCase(),
  });
}

export async function applyMoolreTransferEvent(event: ParsedMoolreWebhookEvent): Promise<unknown> {
  if (!event.reference) {
    throw new Error("Moolre payout webhook is missing an external reference.");
  }
  const isFailureEvent = event.status === "failed";
  return callPaymentRpc("chopgate_process_korapay_transfer_webhook", {
    p_reference: event.reference,
    p_provider_reference: event.providerReference || event.reference,
    p_event: isFailureEvent ? "transfer.failed" : "transfer.success",
    p_data_status: isFailureEvent ? "failed" : "success",
    p_fee_pesewas: Math.max(0, Math.round(event.feePesewas)),
    p_reason: event.message || "",
  });
}

export async function disburseMoolreMobileMoney(input: {
  reference: string;
  amountPesewas: number;
  mobileNumber: string;
  network: "mtn" | "telecel" | "airteltigo";
  customerName: string;
  customerEmail: string;
  narration: string;
}): Promise<
  | {
      ok: true;
      providerReference: string;
      status: string;
    }
  | {
      ok: false;
      permanentFailure: boolean;
      message: string;
    }
> {
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    return { ok: false, permanentFailure: true, message: "Invalid payout amount." };
  }
  const channel = mapNetworkToMoolreChannel(input.network);
  if (!channel) {
    return { ok: false, permanentFailure: true, message: "Unsupported Mobile Money network." };
  }
  const receiver = normalizeGhanaMomoForMoolre(input.mobileNumber);
  if (!receiver) {
    return {
      ok: false,
      permanentFailure: true,
      message: "Recipient phone number must be a valid 10-digit Ghana Mobile Money number.",
    };
  }

  let baseUrl: string;
  let headers: Record<string, string>;
  try {
    baseUrl = getMoolreApiBaseUrl();
    const baseHeaders = buildMoolreHeaders("private");
    headers = {
      "Content-Type": "application/json",
      ...(baseHeaders["X-API-USER"] ? { "X-API-USER": baseHeaders["X-API-USER"] } : {}),
      ...(baseHeaders["X-API-KEY"] ? { "X-API-KEY": baseHeaders["X-API-KEY"] } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      permanentFailure: true,
      message: err instanceof Error ? err.message : "Moolre payout credentials are not configured.",
    };
  }
  const accountNumber = getMoolreAccountNumberOrEmpty();
  if (!accountNumber) {
    return {
      ok: false,
      permanentFailure: true,
      message:
        "MOOLRE_ACCOUNT_NUMBER is missing on the server. Set your Moolre wallet account number before sending payouts.",
    };
  }
  const cleanReference = (input.narration || "")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);
  const payload: Record<string, unknown> = {
    type: 1,
    channel,
    currency: "GHS",
    amount: (amountPesewas / 100).toFixed(2),
    receiver,
    externalref: input.reference,
    reference: cleanReference,
    accountnumber: accountNumber,
  };

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/open/transact/transfer`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const msg =
      err instanceof Error && err.message
        ? err.message
        : "Network error reaching Moolre disbursement endpoint.";
    console.error(`[Moolre] Transfer network error for ${input.reference}: ${msg}`);
    return {
      ok: false,
      permanentFailure: false,
      message: `Could not confirm transfer with Moolre (${msg}); payout left pending check.`,
    };
  }
  const responseText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = responseText ? (JSON.parse(responseText) as unknown) : null;
  } catch {
    console.error(
      `[Moolre] Unreadable transfer response for ${input.reference} (HTTP ${response.status}).`,
    );
    return {
      ok: false,
      permanentFailure: false,
      message: "Moolre returned an unreadable disbursement response; payout left pending review.",
    };
  }
  const record = isRecord(parsed) ? parsed : null;
  const recordCode =
    typeof record?.["code"] === "string" ? record["code"].trim().toUpperCase() : "";
  const recordMessage =
    record && typeof record["message"] === "string" ? record["message"].trim() : "";
  const data = isRecord(record?.["data"]) ? record["data"] : null;
  const rawTxStatus = data?.["txstatus"];
  const hasNumericTxStatus =
    rawTxStatus !== undefined &&
    rawTxStatus !== null &&
    rawTxStatus !== "" &&
    Number.isFinite(Number(rawTxStatus));
  const txStatus = hasNumericTxStatus ? Number(rawTxStatus) : NaN;
  const accepted = record !== null && isMoolreSuccessFlag(record["status"]);
  const pendingCodes = new Set(["PY01", "PY02", "TR01", "TR02", "TP11", "TP18"]);
  const finalSuccessCodes = new Set(["OBGH01", "OTGH01", "OBNG01", "TR08", "GHQ03", "OM03"]);
  const looksPending =
    pendingCodes.has(recordCode) ||
    /pending|processing|queued|in progress|timed?\s*out/i.test(recordMessage);

  console.info(
    `[Moolre] Transfer response for ${input.reference}: HTTP ${response.status}, status=${String(record?.["status"])}, code=${recordCode || "none"}, txstatus=${hasNumericTxStatus ? txStatus : "none"}, amount=${payload["amount"]}, channel=${channel}`,
  );

  // Moolre can return HTTP 200 with { status: 0, message: "..." } on definitive rejections
  // (e.g. AIN01 failed auth, insufficient balance, invalid receiver), or { status: 1, data: { txstatus: 2 } }.
  if (!response.ok || !accepted) {
    const message = formatMoolreTransferError(recordCode, recordMessage, response.status);
    const explicitFailureFlag = record !== null && !isMoolreSuccessFlag(record["status"]);
    const isServerError = response.status >= 500;
    const permanentFailure =
      !isServerError &&
      !looksPending &&
      ((response.status >= 400 && response.status < 500) || explicitFailureFlag);
    console.error(
      `[Moolre] Transfer rejected for ${input.reference} (HTTP ${response.status}, code=${recordCode || "none"}, permanent=${permanentFailure}): ${message}`,
    );
    return {
      ok: false,
      permanentFailure,
      message,
    };
  }
  if (hasNumericTxStatus && txStatus === 2) {
    const message = recordMessage || "Moolre marked this transfer as failed.";
    console.error(
      `[Moolre] Transfer returned txstatus=2 for ${input.reference} (code=${recordCode || "none"}): ${message}`,
    );
    return {
      ok: false,
      permanentFailure: true,
      message,
    };
  }
  const providerReference =
    typeof data?.["transactionid"] === "string"
      ? data["transactionid"]
      : typeof data?.["transactionid"] === "number" && Number.isFinite(data["transactionid"])
        ? String(data["transactionid"])
        : typeof data?.["externalref"] === "string"
          ? data["externalref"]
          : input.reference;
  const status =
    txStatus === 1 || (!hasNumericTxStatus && finalSuccessCodes.has(recordCode))
      ? "success"
      : "processing";
  return { ok: true, providerReference, status };
}

// ============================================================================
// Shared Supabase Ledger & Settlement RPCs (backward-compatible DB procedures)
// ============================================================================

export async function upsertVendorCommissionStatement(input: {
  vendorId: string;
  periodStart: string;
  periodEnd: string;
  orderCount: number;
  foodSubtotalPesewas: number;
  amountDuePesewas: number;
  issuedAt: string;
  dueAt: string;
  graceUntil: string;
}): Promise<unknown> {
  return callPaymentRpc("chopgate_upsert_vendor_commission_statement", {
    p_vendor_id: input.vendorId,
    p_period_start: input.periodStart,
    p_period_end: input.periodEnd,
    p_order_count: input.orderCount,
    p_food_subtotal_pesewas: input.foodSubtotalPesewas,
    p_amount_due_pesewas: input.amountDuePesewas,
    p_issued_at: input.issuedAt,
    p_due_at: input.dueAt,
    p_grace_until: input.graceUntil,
  });
}

export async function getVendorCommissionStatement(
  vendorId: string,
  periodStart: string,
): Promise<unknown> {
  return callPaymentRpc("chopgate_get_vendor_commission_statement", {
    p_vendor_id: vendorId,
    p_period_start: periodStart,
  });
}

export async function getVendorOpenCommissionStatement(vendorId: string): Promise<unknown> {
  return callPaymentRpc("chopgate_get_vendor_open_commission_statement", {
    p_vendor_id: vendorId,
  });
}

export async function setVendorSettlementStatus(input: {
  vendorId: string;
  status: "accruing" | "issued" | "paid" | "grace" | "paused";
  note: string;
}): Promise<unknown> {
  return callPaymentRpc("chopgate_set_vendor_settlement_status", {
    p_vendor_id: input.vendorId,
    p_status: input.status,
    p_note: input.note,
  });
}

export async function getCourierCreditWallet(accountId: string): Promise<unknown> {
  return callPaymentRpc("chopgate_get_courier_credit_wallet", {
    p_account_id: accountId,
  });
}

export async function getCourierBondLedger(accountId: string): Promise<unknown> {
  return callPaymentRpc("chopgate_get_courier_bond_ledger", {
    p_account_id: accountId,
  });
}

export async function settleCourierDeliveryCharge(input: {
  orderId: string;
  expectedUpdatedAt: string;
  orderData: Record<string, unknown>;
  courierAccountId: string;
  chargePesewas: number;
}): Promise<unknown> {
  return callPaymentRpc("chopgate_settle_courier_delivery_charge", {
    p_order_id: input.orderId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_order_data: input.orderData,
    p_courier_account_id: input.courierAccountId,
    p_charge_pesewas: input.chargePesewas,
  });
}

export async function deductCourierBondCommission(input: {
  courierAccountId: string;
  chargePesewas: number;
  reference: string;
  note: string;
}): Promise<unknown> {
  return callPaymentRpc("chopgate_deduct_courier_bond_commission", {
    p_courier_account_id: input.courierAccountId,
    p_charge_pesewas: input.chargePesewas,
    p_reference: input.reference,
    p_note: input.note,
  });
}

export async function getMoolrePaymentStatus(
  accountId: string,
  reference: string,
): Promise<unknown> {
  return callPaymentRpc("chopgate_get_korapay_payment_status", {
    p_account_id: accountId,
    p_reference: reference,
  });
}

export async function requestVendorPayoutRpc(input: {
  payoutId: string;
  vendorId: string;
  reference: string;
  amountPesewas: number;
  momoNumber: string;
  momoName: string;
  network: "" | "mtn" | "telecel" | "airteltigo";
}): Promise<unknown> {
  return callPaymentRpc("chopgate_request_vendor_payout", {
    p_payout_id: input.payoutId,
    p_vendor_id: input.vendorId,
    p_reference: input.reference,
    p_amount_pesewas: input.amountPesewas,
    p_momo_number: input.momoNumber,
    p_momo_name: input.momoName,
    p_network: input.network,
  });
}

export async function resolveVendorPayoutRpc(input: {
  payoutId: string;
  nextStatus: "processing" | "paid" | "failed" | "cancelled";
  providerReference?: string;
  transferFeePesewas?: number;
  reason?: string;
}): Promise<unknown> {
  return callPaymentRpc("chopgate_resolve_vendor_payout", {
    p_payout_id: input.payoutId,
    p_next_status: input.nextStatus,
    p_provider_reference: input.providerReference ?? "",
    p_transfer_fee_pesewas: Math.max(0, Math.round(input.transferFeePesewas ?? 0)),
    p_reason: input.reason ?? "",
  });
}

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { hasSupabaseAdminConfig, resolveSupabaseAdminEnv } from "./supabase-admin.server";

export type KorapayPaymentPurpose =
  | "vendor_commission"
  | "courier_bond"
  | "courier_credit_topup"
  | "customer_order"
  | "courier_tip"
  | "blue_gate_fee";

export function isKorapayConfigured(): boolean {
  return Boolean(process.env["KORAPAY_SECRET_KEY"]?.trim()) && hasSupabaseAdminConfig();
}

export function isKorapayAutoPayoutsEnabled(): boolean {
  return (
    isKorapayConfigured() && process.env["KORAPAY_PAYOUTS_ENABLED"]?.trim().toLowerCase() === "true"
  );
}

type CheckoutInput = {
  accountId: string;
  amountPesewas: number;
  customerEmail: string;
  customerName: string;
  purpose: KorapayPaymentPurpose;
  returnPath: string;
  vendorId?: string;
  periodStart?: string;
  orderId?: string;
  narration?: string;
  channels?: Array<"mobile_money" | "card">;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function requireSupabaseConfig() {
  const config = resolveSupabaseAdminEnv();
  if (!config.url || !config.serviceRoleKey) {
    throw new Error(
      "KoraPay payments require SUPABASE_URL and the server-only SUPABASE_SERVICE_ROLE_KEY.",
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
        "KoraPay payment procedures are missing. Apply supabase/korapay-payments-upgrade.sql and supabase/upgrades-v8-tips-momo-stk-vendors.sql in the Supabase SQL Editor.",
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
    throw new Error("Set PUBLIC_APP_URL or VERCEL_URL before starting KoraPay checkout.");
  }
  const url = new URL(value);
  if (url.protocol !== "https:") {
    throw new Error("PUBLIC_APP_URL must use HTTPS for KoraPay checkout and webhook delivery.");
  }
  return url.origin;
}

function getKorapaySecretKey(): string {
  const secret = process.env["KORAPAY_SECRET_KEY"]?.trim();
  if (!secret) {
    throw new Error("KoraPay is not configured. Set the server-only KORAPAY_SECRET_KEY.");
  }
  return secret;
}

function validateCheckoutUrl(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("KoraPay did not return a checkout URL.");
  }
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    (url.hostname !== "korapay.com" && !url.hostname.endsWith(".korapay.com"))
  ) {
    throw new Error("KoraPay returned an invalid checkout URL.");
  }
  return url.toString();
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

export async function createKorapayCheckout(input: CheckoutInput): Promise<{
  reference: string;
  checkoutUrl: string;
}> {
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    throw new Error("Enter a valid payment amount.");
  }
  const customerEmail = input.customerEmail.trim().toLowerCase();
  if (!customerEmail) {
    throw new Error("Add an email address to your account before making a KoraPay payment.");
  }

  const secretKey = getKorapaySecretKey();
  const appUrl = getPublicAppUrl();
  const returnPath = input.returnPath.trim();
  if (!returnPath.startsWith("/") || returnPath.startsWith("//")) {
    throw new Error("Invalid KoraPay return path.");
  }
  const reference = `CHOP${randomUUID().replace(/-/g, "").toUpperCase()}`;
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
  await callPaymentRpc("chopgate_create_korapay_payment_intent", intentArgs);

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
              : "Chopify courier credit top-up";

  const response = await fetch("https://api.korapay.com/merchant/api/v1/charges/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: Number((amountPesewas / 100).toFixed(2)),
      currency: "GHS",
      reference,
      redirect_url: `${appUrl}${returnPath}`,
      notification_url: `${appUrl}/api/korapay/webhook`,
      narration: (input.narration?.trim() || defaultNarration).slice(0, 120),
      channels: input.channels && input.channels.length > 0 ? input.channels : ["mobile_money"],
      merchant_bears_cost: true,
      customer: {
        email: customerEmail,
        name: input.customerName.trim() || customerEmail,
      },
    }),
  });
  const responseText = await response.text();
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("KoraPay returned an invalid response; the payment intent remains pending.");
  }
  const responseRecord = isRecord(responseBody) ? responseBody : null;
  const accepted =
    responseRecord !== null &&
    (responseRecord["status"] === true || responseRecord["status"] === "true");
  if (!response.ok || !accepted) {
    const message =
      responseRecord && typeof responseRecord["message"] === "string"
        ? responseRecord["message"]
        : `KoraPay checkout initialization failed with status ${response.status}.`;
    if (response.status < 500 && responseRecord?.["status"] === false) {
      await markPaymentInitializationFailed(reference);
    }
    throw new Error(message);
  }
  const responseData = responseRecord["data"];
  const data = isRecord(responseData) ? responseData : null;
  const checkoutUrl = validateCheckoutUrl(data?.["checkout_url"]);
  await callPaymentRpc("chopgate_set_korapay_checkout_url", {
    p_reference: reference,
    p_checkout_url: checkoutUrl,
  });
  return { reference, checkoutUrl };
}

export async function chargeKorapayMobileMoneyStk(input: {
  accountId: string;
  amountPesewas: number;
  customerEmail: string;
  customerName: string;
  mobileNumberIntl: string;
  stkNetwork: "MTN" | "Vodafone" | "AirtelTigo";
  purpose: KorapayPaymentPurpose;
  returnPath: string;
  vendorId?: string;
  orderId?: string;
  narration?: string;
}): Promise<{
  reference: string;
  providerReference: string;
  status: string;
  message: string;
}> {
  const amountPesewas = Math.round(input.amountPesewas);
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    throw new Error("Enter a valid payment amount.");
  }
  const customerEmail = input.customerEmail.trim().toLowerCase();
  if (!customerEmail) {
    throw new Error("Add an email address to your account before sending a MoMo prompt.");
  }
  if (!/^233\d{9}$/.test(input.mobileNumberIntl)) {
    throw new Error("Enter a valid 10-digit Ghana Mobile Money number (e.g. 024 000 0000).");
  }

  const secretKey = getKorapaySecretKey();
  const appUrl = getPublicAppUrl();
  const returnPath = input.returnPath.trim();
  if (!returnPath.startsWith("/") || returnPath.startsWith("//")) {
    throw new Error("Invalid KoraPay return path.");
  }
  const reference = `CHOP${randomUUID().replace(/-/g, "").toUpperCase()}`;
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

  const response = await fetch("https://api.korapay.com/merchant/api/v1/charges/mobile-money", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: Number((amountPesewas / 100).toFixed(2)),
      currency: "GHS",
      reference,
      redirect_url: `${appUrl}${returnPath}`,
      notification_url: `${appUrl}/api/korapay/webhook`,
      narration: (input.narration?.trim() || "Chopify Mobile Money payment").slice(0, 120),
      merchant_bears_cost: true,
      customer: {
        email: customerEmail,
        name: input.customerName.trim() || customerEmail,
      },
      mobile_money: {
        number: input.mobileNumberIntl,
        network: input.stkNetwork,
      },
    }),
  });
  const responseText = await response.text();
  let responseBody: unknown;
  try {
    responseBody = JSON.parse(responseText) as unknown;
  } catch {
    throw new Error("KoraPay returned an invalid response while sending your MoMo PIN prompt.");
  }
  const responseRecord = isRecord(responseBody) ? responseBody : null;
  const accepted =
    responseRecord !== null &&
    (responseRecord["status"] === true || responseRecord["status"] === "true");
  if (!response.ok || !accepted) {
    const message =
      responseRecord && typeof responseRecord["message"] === "string"
        ? responseRecord["message"]
        : `MoMo prompt could not start (status ${response.status}).`;
    if (response.status < 500 && responseRecord?.["status"] === false) {
      await markPaymentInitializationFailed(reference);
    }
    throw new Error(message);
  }
  const data = isRecord(responseRecord["data"]) ? responseRecord["data"] : null;
  const providerReference =
    typeof data?.["transaction_reference"] === "string"
      ? data["transaction_reference"]
      : typeof data?.["reference"] === "string"
        ? data["reference"]
        : reference;
  const chargeStatus =
    typeof data?.["status"] === "string" ? data["status"].toLowerCase() : "processing";
  const providerMessage =
    typeof data?.["message"] === "string"
      ? data["message"]
      : typeof responseRecord["message"] === "string"
        ? responseRecord["message"]
        : "MoMo PIN prompt sent to your phone.";

  return {
    reference,
    providerReference,
    status: chargeStatus,
    message: providerMessage,
  };
}

export async function verifyKorapayTransaction(reference: string): Promise<{
  status: string;
  amountPesewas: number;
  currency: string;
  providerReference: string;
  rawData: Record<string, unknown> | null;
}> {
  const cleanRef = reference.trim();
  if (!cleanRef) {
    throw new Error("Missing KoraPay payment reference to verify.");
  }
  const secretKey = getKorapaySecretKey();
  const response = await fetch(
    `https://api.korapay.com/merchant/api/v1/charges/${encodeURIComponent(cleanRef)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: "application/json",
      },
    },
  );
  const responseText = await response.text();
  let responseBody: unknown = null;
  try {
    responseBody = responseText ? (JSON.parse(responseText) as unknown) : null;
  } catch {
    throw new Error("Could not parse KoraPay verification response.");
  }
  const record = isRecord(responseBody) ? responseBody : null;
  const accepted = record !== null && (record["status"] === true || record["status"] === "true");
  if (!response.ok || !accepted) {
    const message =
      record && typeof record["message"] === "string"
        ? record["message"]
        : `Could not verify payment status with KoraPay (${response.status}).`;
    throw new Error(message);
  }
  const data = isRecord(record["data"]) ? record["data"] : null;
  const status = typeof data?.["status"] === "string" ? data["status"].toLowerCase() : "pending";
  const currency = typeof data?.["currency"] === "string" ? data["currency"].toUpperCase() : "GHS";
  const rawAmount = Number(data?.["amount"]);
  const amountPesewas =
    Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount * 100) : 0;
  const providerReference =
    typeof data?.["transaction_reference"] === "string"
      ? data["transaction_reference"]
      : typeof data?.["reference"] === "string"
        ? data["reference"]
        : cleanRef;
  return { status, amountPesewas, currency, providerReference, rawData: data };
}

export function isValidKorapaySignature(data: unknown, signature: string | null): boolean {
  if (!signature || !isRecord(data)) return false;
  const secret = process.env["KORAPAY_SECRET_KEY"]?.trim();
  if (!secret) return false;
  const expected = createHmac("sha256", secret).update(JSON.stringify(data)).digest();
  let provided: Buffer;
  try {
    provided = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

export async function applyKorapayWebhook(input: {
  event: string;
  data: Record<string, unknown>;
}): Promise<unknown> {
  const merchantReference =
    typeof input.data["payment_reference"] === "string"
      ? input.data["payment_reference"]
      : typeof input.data["reference"] === "string"
        ? input.data["reference"]
        : "";
  const providerReference =
    typeof input.data["transaction_reference"] === "string"
      ? input.data["transaction_reference"]
      : typeof input.data["reference"] === "string"
        ? input.data["reference"]
        : "";
  if (!merchantReference) throw new Error("KoraPay webhook is missing a payment reference.");
  const status = typeof input.data["status"] === "string" ? input.data["status"].toLowerCase() : "";
  const currency =
    typeof input.data["currency"] === "string" ? input.data["currency"].toUpperCase() : "";
  const amount = Number(input.data["amount"]);
  const isFailureEvent = input.event === "charge.failed";
  if (!isFailureEvent && (!Number.isFinite(amount) || amount <= 0)) {
    throw new Error("KoraPay webhook is missing a valid amount.");
  }
  const scaledAmount = Number.isFinite(amount) && amount >= 0 ? amount * 100 : 0;
  const amountPesewas = Math.round(scaledAmount);
  if (!isFailureEvent && Math.abs(scaledAmount - amountPesewas) > 1e-7) {
    throw new Error("KoraPay webhook amount is not exact to one pesewa.");
  }
  if (!Number.isSafeInteger(amountPesewas)) {
    throw new Error("KoraPay webhook contains an invalid amount.");
  }
  return callPaymentRpc("chopgate_process_korapay_webhook", {
    p_reference: merchantReference,
    p_provider_reference: providerReference,
    p_event: input.event,
    p_data_status: status,
    p_amount_pesewas: amountPesewas,
    p_currency: currency,
  });
}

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

export async function getKorapayPaymentStatus(
  accountId: string,
  reference: string,
): Promise<unknown> {
  return callPaymentRpc("chopgate_get_korapay_payment_status", {
    p_account_id: accountId,
    p_reference: reference,
  });
}

const KORAPAY_GHANA_MOMO_OPERATOR: Record<"mtn" | "telecel" | "airteltigo", string> = {
  mtn: "mtn-gh",
  telecel: "vod-gh",
  airteltigo: "tgo-gh",
};

export async function disburseKorapayMobileMoney(input: {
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
  const secretKey = getKorapaySecretKey();
  const operator = KORAPAY_GHANA_MOMO_OPERATOR[input.network];
  const response = await fetch("https://api.korapay.com/merchant/api/v1/transactions/disburse", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      reference: input.reference,
      destination: {
        type: "mobile_money",
        amount: (amountPesewas / 100).toFixed(2),
        currency: "GHS",
        narration: input.narration.slice(0, 120),
        mobile_money: {
          operator,
          mobile_number: input.mobileNumber,
        },
        customer: {
          name: input.customerName.trim() || "Chopify Vendor",
          email: input.customerEmail.trim().toLowerCase() || "payouts@chopify.shop",
        },
      },
    }),
  });
  const responseText = await response.text();
  let parsed: unknown = null;
  try {
    parsed = responseText ? (JSON.parse(responseText) as unknown) : null;
  } catch {
    return {
      ok: false,
      permanentFailure: false,
      message: "KoraPay returned an unreadable disbursement response; payout left pending review.",
    };
  }
  const record = isRecord(parsed) ? parsed : null;
  const accepted = record !== null && (record["status"] === true || record["status"] === "true");
  if (!response.ok || !accepted) {
    const message =
      record && typeof record["message"] === "string"
        ? record["message"]
        : `KoraPay disbursement failed with status ${response.status}.`;
    return {
      ok: false,
      permanentFailure:
        response.status >= 400 && response.status < 500 && record?.["status"] === false,
      message,
    };
  }
  const data = isRecord(record["data"]) ? record["data"] : null;
  const providerReference =
    typeof data?.["reference"] === "string" ? data["reference"] : input.reference;
  const status = typeof data?.["status"] === "string" ? data["status"].toLowerCase() : "processing";
  return { ok: true, providerReference, status };
}

export async function applyKorapayTransferWebhook(input: {
  event: string;
  data: Record<string, unknown>;
}): Promise<unknown> {
  const reference =
    typeof input.data["reference"] === "string"
      ? input.data["reference"]
      : typeof input.data["payment_reference"] === "string"
        ? input.data["payment_reference"]
        : "";
  const providerReference =
    typeof input.data["transaction_reference"] === "string"
      ? input.data["transaction_reference"]
      : reference;
  if (!reference) throw new Error("KoraPay transfer webhook is missing a reference.");
  const status = typeof input.data["status"] === "string" ? input.data["status"].toLowerCase() : "";
  const rawFee = Number(input.data["fee"]);
  const feePesewas = Number.isFinite(rawFee) && rawFee > 0 ? Math.round(rawFee * 100) : 0;
  const reason = typeof input.data["message"] === "string" ? input.data["message"] : "";
  return callPaymentRpc("chopgate_process_korapay_transfer_webhook", {
    p_reference: reference,
    p_provider_reference: providerReference,
    p_event: input.event,
    p_data_status: status,
    p_fee_pesewas: feePesewas,
    p_reason: reason,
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

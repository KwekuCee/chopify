import {
  computeNextDaySettlementIso,
  normalizeGhanaMomoLocalNumber,
  normalizeMomoNetwork,
  type MomoNetwork,
  type VendorPayoutMode,
} from "./money";

export const DEFAULT_MOOLRE_API_URL = "https://api.moolre.com";

export type MoolreChannel = "MTN" | "TELECEL" | "AT";

export type VendorSettlementPlan = {
  settlesImmediately: boolean;
  settlesAt: string;
  destinationLocalNumber: string;
  destinationNetwork: MomoNetwork;
  destinationChannel: MoolreChannel;
  shouldAutoDisburse: boolean;
};

/**
 * Determines whether a Moolre-verified customer food payment settles to the vendor
 * immediately (instant_momo mode -> immediate wallet unlock + optional auto-transfer
 * straight to the vendor's MoMo number) or on the next calendar day (korapay_next_day).
 */
export function resolveVendorSettlementPlan(input: {
  payoutMode: VendorPayoutMode;
  paidAtIso: string;
  vendorMomoNumber?: string | null;
  vendorMomoNetwork?: MomoNetwork | "" | string | null;
  autoPayoutsEnabled: boolean;
  directToVendorOnMoolre?: boolean;
}): VendorSettlementPlan {
  const destinationLocalNumber = normalizeGhanaMomoLocalNumber(input.vendorMomoNumber);
  const destinationNetwork: MomoNetwork = normalizeMomoNetwork(input.vendorMomoNetwork) || "mtn";
  const destinationChannel: MoolreChannel = mapNetworkToMoolreChannel(destinationNetwork) || "MTN";
  const forceInstantToVendor = Boolean(
    input.directToVendorOnMoolre && input.autoPayoutsEnabled && destinationLocalNumber,
  );
  const settlesImmediately = input.payoutMode === "instant_momo" || forceInstantToVendor;
  const settlesAt = settlesImmediately
    ? input.paidAtIso
    : computeNextDaySettlementIso(input.paidAtIso);
  return {
    settlesImmediately,
    settlesAt,
    destinationLocalNumber,
    destinationNetwork,
    destinationChannel,
    shouldAutoDisburse: Boolean(
      settlesImmediately && input.autoPayoutsEnabled && destinationLocalNumber,
    ),
  };
}

export type ParsedMoolreSignature = {
  timestamp: number;
  v1: string;
};

export type ParsedMoolreWebhookEvent = {
  kind: "payment" | "payout";
  status: "success" | "failed" | "pending";
  reference: string;
  providerReference: string;
  amountPesewas: number;
  feePesewas: number;
  currency: string;
  eventName: string;
  message: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isAllowedMoolreHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return host === "moolre.com" || host.endsWith(".moolre.com");
}

/**
 * Validates and normalizes the Moolre API base URL (must be HTTPS on moolre.com).
 */
export function validateMoolreApiUrl(raw?: string | null): string {
  const value = (raw ?? "").trim() || DEFAULT_MOOLRE_API_URL;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("MOOLRE_API_URL must be a valid HTTPS URL (e.g. https://api.moolre.com).");
  }
  if (parsed.protocol !== "https:" || !isAllowedMoolreHostname(parsed.hostname)) {
    throw new Error("MOOLRE_API_URL must use HTTPS on a valid moolre.com domain.");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

/**
 * Validates a hosted checkout link returned by Moolre (/embed/link).
 */
export function validateMoolreCheckoutUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Moolre did not return a checkout URL.");
  }
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error("Moolre returned a malformed checkout URL.");
  }
  if (parsed.protocol !== "https:" || !isAllowedMoolreHostname(parsed.hostname)) {
    throw new Error("Moolre returned an invalid checkout URL.");
  }
  return parsed.toString();
}

/**
 * Maps Chopify's internal Mobile Money network key to Moolre's Ghana channel codes.
 */
export function mapNetworkToMoolreChannel(
  network: MomoNetwork | "" | string | null | undefined,
): MoolreChannel | "" {
  const clean = (network ?? "").trim().toLowerCase();
  if (clean === "mtn") return "MTN";
  if (clean === "telecel" || clean === "vodafone") return "TELECEL";
  if (clean === "airteltigo" || clean === "at" || clean === "tigo" || clean === "airtel") {
    return "AT";
  }
  return "";
}

/**
 * Normalizes any Ghana Mobile Money phone input into Moolre's expected 10-digit local format
 * starting with 0 (e.g. "0241234567").
 */
export function normalizeGhanaMomoForMoolre(rawPhone: string | null | undefined): string {
  return normalizeGhanaMomoLocalNumber(rawPhone);
}

/**
 * Parses Moolre's `X-Moolre-Signature` header (`t=<unix seconds>,v1=<hex>`).
 */
export function parseMoolreSignatureHeader(
  header: string | null | undefined,
): ParsedMoolreSignature | null {
  if (!header || typeof header !== "string") return null;
  const parts = header
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  let timestampStr = "";
  let v1 = "";
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim().toLowerCase();
    const val = part.slice(eqIndex + 1).trim();
    if (key === "t" && !timestampStr) timestampStr = val;
    if (key === "v1" && !v1) v1 = val.toLowerCase();
  }
  if (!/^\d{9,13}$/.test(timestampStr)) return null;
  if (!/^[a-f0-9]{64}$/.test(v1)) return null;
  const timestamp = Number(timestampStr);
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) return null;
  return { timestamp, v1 };
}

function parsePesewasFromAmount(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 0;
  const scaled = num * 100;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6 || !Number.isSafeInteger(rounded)) {
    return 0;
  }
  return rounded;
}

function resolveTxStatus(
  txStatusRaw: unknown,
  eventName: string,
  code: string,
  statusRaw: unknown,
): "success" | "failed" | "pending" {
  const eventLower = eventName.toLowerCase();
  const codeUpper = code.toUpperCase();
  const numericTx = Number(txStatusRaw);
  if (
    txStatusRaw !== undefined &&
    txStatusRaw !== null &&
    txStatusRaw !== "" &&
    Number.isFinite(numericTx)
  ) {
    if (numericTx === 1) return "success";
    if (numericTx === 2) return "failed";
    if (numericTx === 0) return "pending";
  }
  if (
    eventLower.endsWith(".succeeded") ||
    eventLower.endsWith(".success") ||
    eventLower === "charge.success" ||
    eventLower === "transfer.success" ||
    codeUpper === "P01" ||
    codeUpper === "P11" ||
    codeUpper === "SS01"
  ) {
    return "success";
  }
  if (
    eventLower.endsWith(".failed") ||
    eventLower.endsWith(".reversed") ||
    eventLower === "charge.failed" ||
    eventLower === "transfer.failed" ||
    codeUpper === "P02"
  ) {
    return "failed";
  }
  if (typeof statusRaw === "string") {
    const s = statusRaw.toLowerCase();
    if (s === "success" || s === "succeeded" || s === "completed") return "success";
    if (s === "failed" || s === "reversed" || s === "declined") return "failed";
  }
  return "pending";
}

function resolveKind(
  eventName: string,
  txData: Record<string, unknown>,
  code: string,
): "payment" | "payout" {
  const eventLower = eventName.toLowerCase();
  if (
    eventLower.startsWith("payout.") ||
    eventLower.startsWith("transfer.") ||
    code.toUpperCase() === "P11"
  ) {
    return "payout";
  }
  if (
    eventLower.startsWith("payment.") ||
    eventLower.startsWith("collection.") ||
    eventLower.startsWith("charge.")
  ) {
    return "payment";
  }
  // Moolre payout items carry `receiver` (whereas collections carry `payer`).
  if (typeof txData["receiver"] === "string" && txData["receiver"].trim() && !txData["payer"]) {
    return "payout";
  }
  return "payment";
}

function extractString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

/**
 * Normalizes both Moolre's webhook envelope (`data.hooks[]`) and Moolre's direct
 * payment callback payload (`data.externalref` + `data.txstatus`) into a flat list
 * of strongly typed payment/payout events.
 */
export function parseMoolreWebhookEvents(body: unknown): ParsedMoolreWebhookEvent[] {
  if (!isRecord(body)) return [];
  const topCode = typeof body["code"] === "string" ? body["code"].trim() : "";
  const topMessage = typeof body["message"] === "string" ? body["message"].trim() : "";
  const topEvent = typeof body["event"] === "string" ? body["event"].trim() : "";
  const data = isRecord(body["data"]) ? body["data"] : body;

  const dataEvent = typeof data["event"] === "string" ? data["event"].trim() : topEvent;
  const fallbackCurrency =
    typeof data["currency"] === "string" && data["currency"].trim()
      ? data["currency"].trim().toUpperCase()
      : "GHS";

  const hooks = Array.isArray(data["hooks"]) ? data["hooks"] : null;
  if (hooks && hooks.length > 0) {
    const events: ParsedMoolreWebhookEvent[] = [];
    for (const rawHook of hooks) {
      if (!isRecord(rawHook)) continue;
      const hookCode = typeof rawHook["code"] === "string" ? rawHook["code"].trim() : topCode;
      const hookMessage =
        typeof rawHook["message"] === "string" ? rawHook["message"].trim() : topMessage;
      const tx = isRecord(rawHook["data"]) ? rawHook["data"] : rawHook;
      const reference = extractString(tx, ["externalref", "payment_reference", "reference"]);
      if (!reference) continue;
      const providerReference =
        extractString(tx, ["transactionid", "thirdpartyref", "transaction_reference", "id"]) ||
        reference;
      const currency = extractString(tx, ["currency"]).toUpperCase() || fallbackCurrency;
      const status = resolveTxStatus(tx["txstatus"], dataEvent, hookCode, tx["status"]);
      const kind = resolveKind(dataEvent, tx, hookCode);
      events.push({
        kind,
        status,
        reference,
        providerReference,
        amountPesewas: parsePesewasFromAmount(tx["amount"] ?? tx["value"]),
        feePesewas: parsePesewasFromAmount(tx["fee"]),
        currency,
        eventName: dataEvent || (kind === "payout" ? `payout.${status}` : `payment.${status}`),
        message: extractString(tx, ["message"]) || hookMessage,
      });
    }
    return events;
  }

  // Direct single-transaction callback payload (nested under data OR flat at root)
  const reference = extractString(data, ["externalref", "payment_reference", "reference"]);
  if (!reference) return [];
  const providerReference =
    extractString(data, ["transactionid", "thirdpartyref", "transaction_reference", "id"]) ||
    reference;
  const status = resolveTxStatus(data["txstatus"], dataEvent, topCode, data["status"]);
  const kind = resolveKind(dataEvent, data, topCode);
  return [
    {
      kind,
      status,
      reference,
      providerReference,
      amountPesewas: parsePesewasFromAmount(data["amount"] ?? data["value"]),
      feePesewas: parsePesewasFromAmount(data["fee"]),
      currency: extractString(data, ["currency"]).toUpperCase() || fallbackCurrency,
      eventName: dataEvent || (kind === "payout" ? `payout.${status}` : `payment.${status}`),
      message: extractString(data, ["message"]) || topMessage,
    },
  ];
}

export type ErrorContext =
  "general" | "payment" | "order" | "auth" | "support" | "profile" | "upload";

const DEFAULT_FALLBACKS: Record<ErrorContext, string> = {
  general: "Something went wrong. Please try again in a moment.",
  payment:
    "We couldn't complete this payment right now. If money was deducted, tap Verify payment before trying again.",
  order: "We couldn't submit your order right now. Please check your details and try again.",
  auth: "We couldn't sign you in right now. Check your details and try again.",
  support: "We couldn't send your message right now. Please try again or use WhatsApp Support.",
  profile: "We couldn't save your changes right now. Please check your details and try again.",
  upload: "We couldn't upload that photo. Try a smaller JPG or PNG image and retry.",
};

const TECHNICAL_PATTERNS: RegExp[] = [
  /\bPGRST\d+\b/i,
  /\bSQLSTATE\b/i,
  /\bduplicate key value\b/i,
  /\bviolates (unique|foreign key|not-null|check) constraint\b/i,
  /\bnull value in column\b/i,
  /\brelation ["'`]?[a-z0-9_.]+["'`]? does not exist\b/i,
  /\bcolumn ["'`]?[a-z0-9_.]+["'`]? does not exist\b/i,
  /\binvalid input syntax for type\b/i,
  /\bschema cache\b/i,
  /\brow-level security policy\b/i,
  /\bpermission denied for (table|relation|function)\b/i,
  /\b(TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError):/i,
  /\bCannot read propert(y|ies) of (undefined|null)\b/i,
  /\bis not a function\b/i,
  /\bUnexpected token\b/i,
  /\bJSON\.parse\b/i,
  /\bHTTPError\b/i,
  /\bstack trace\b/i,
  /\n\s*at\s+\S+\s*\(/,
  /\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|ERR_NETWORK|ERR_HTTP)\b/i,
  /\bSUPABASE_SERVICE_ROLE_KEY\b/i,
  /\bMOOLRE_API_(KEY|PUBKEY)\b/i,
  /\bInternal Server Error\b/i,
  /^status\s*(4\d\d|5\d\d)\b/i,
];

const NETWORK_PATTERNS: RegExp[] = [
  /\bFailed to fetch\b/i,
  /\bLoad failed\b/i,
  /\bNetworkError\b/i,
  /\bNetwork request failed\b/i,
  /\bThe Internet connection appears to be offline\b/i,
  /\bERR_INTERNET_DISCONNECTED\b/i,
  /\bfetch failed\b/i,
];

const TIMEOUT_PATTERNS: RegExp[] = [
  /\bAbortError\b/i,
  /\bThe operation was aborted\b/i,
  /\btimeout\b/i,
  /\btimed out\b/i,
  /\b504\b/,
];

const EMPTY_OR_JUNK = new Set([
  "",
  "undefined",
  "null",
  "nan",
  "[object object]",
  "error",
  "unknown error",
  "server error",
]);

function extractRawMessage(err: unknown): string {
  if (typeof err === "string") return err.trim();
  if (err instanceof Error) return (err.message || "").trim();
  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    if (typeof record["message"] === "string") return record["message"].trim();
    if (typeof record["error"] === "string") return record["error"].trim();
  }
  return "";
}

/**
 * Pure error sanitizer: guarantees users never see stack traces, raw database/SQL
 * errors, "undefined", "null", or cryptic fetch failures. Returns a clear,
 * plain-English message that explains what to do next.
 */
export function toUserErrorMessage(
  err: unknown,
  fallback?: string,
  context: ErrorContext = "general",
): string {
  const safeFallback = fallback?.trim() || DEFAULT_FALLBACKS[context];

  // Offline check (browser only)
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "You appear to be offline. Reconnect to the internet and try again.";
  }

  let raw = extractRawMessage(err);

  // Strip common JS wrapper prefixes like "Error: " or "ServerError: "
  raw = raw.replace(/^(?:Error|ServerError|RpcError):\s*/i, "").trim();

  if (EMPTY_OR_JUNK.has(raw.toLowerCase())) {
    return safeFallback;
  }

  // Reject multiline stack dumps outright
  if (raw.includes("\n") && /\bat\s+\S+/.test(raw)) {
    return safeFallback;
  }

  if (NETWORK_PATTERNS.some((pattern) => pattern.test(raw))) {
    return "We couldn't reach Chopify. Check your internet connection and try again.";
  }

  if (TIMEOUT_PATTERNS.some((pattern) => pattern.test(raw))) {
    return context === "payment"
      ? "The payment service took too long to respond. Tap Verify payment before trying again."
      : "The request took too long. Check your connection and try again.";
  }

  if (/\b429\b|too many requests|rate limit/i.test(raw)) {
    return "Too many attempts right now. Please wait a minute and try again.";
  }

  if (/\b(502|503|500)\b|service unavailable|bad gateway/i.test(raw)) {
    return context === "payment"
      ? "The payment gateway is temporarily busy. Wait a moment and try again."
      : "Chopify is temporarily busy. Please try again in a few seconds.";
  }

  if (TECHNICAL_PATTERNS.some((pattern) => pattern.test(raw))) {
    return safeFallback;
  }

  // Strip any accidental literal "undefined" / "null" tokens embedded in a sentence
  if (/\b(undefined|null)\b/i.test(raw)) {
    return safeFallback;
  }

  // Cap overly verbose raw payloads
  if (raw.length > 260) {
    return safeFallback;
  }

  return raw;
}

/**
 * Logs full technical error details privately to the console/error capture
 * pipeline and returns a user-safe message for inline banners or toasts.
 */
export function reportAndFormatError(
  scope: string,
  err: unknown,
  fallback?: string,
  context: ErrorContext = "general",
): string {
  if (typeof console !== "undefined" && typeof console.error === "function") {
    console.error(`[Chopify:${scope}]`, err);
  }
  return toUserErrorMessage(err, fallback, context);
}

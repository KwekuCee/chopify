import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSupportWhatsappUrl,
  buildWasenderImagePayload,
  buildWasenderTextPayload,
  buildWhatsappActionUrl,
  DEFAULT_WASENDER_API_URL,
  extractWasenderError,
  formatBrandedWhatsappMessage,
  formatWasenderPhone,
  formatWhatsappOtpMessage,
  isWasenderSessionDisconnected,
  MAX_WASENDER_TEXT_LENGTH,
  parseWasenderWebhookEvent,
  shouldAttemptWhatsappForBatch,
  SUPPORT_WHATSAPP_DIGITS,
  SUPPORT_WHATSAPP_NUMBER,
  validateWasenderApiUrl,
  validateWhatsappImageUrl,
} from "../lib/whatsapp.ts";
import { resolveWasenderConfig, verifyWasenderWebhookSignature } from "../lib/whatsapp.server.ts";

test("formatWasenderPhone normalizes Ghana formats to E.164", () => {
  assert.equal(formatWasenderPhone("0241234567"), "+233241234567");
  assert.equal(formatWasenderPhone("233241234567"), "+233241234567");
  assert.equal(formatWasenderPhone("+233 24 123 4567"), "+233241234567");
  assert.equal(formatWasenderPhone("501234567"), "+233501234567");
  assert.equal(formatWasenderPhone("1234"), null);
  assert.equal(formatWasenderPhone(""), null);
});

test("validateWasenderApiUrl restricts outbound URLs to official HTTPS WasenderAPI hosts", () => {
  assert.equal(validateWasenderApiUrl(undefined), DEFAULT_WASENDER_API_URL);
  assert.equal(
    validateWasenderApiUrl("https://www.wasenderapi.com/api/send-message"),
    "https://www.wasenderapi.com/api/send-message",
  );
  assert.equal(
    validateWasenderApiUrl("https://wasenderapi.com/api/send-message"),
    "https://wasenderapi.com/api/send-message",
  );
  assert.equal(
    validateWasenderApiUrl("http://www.wasenderapi.com/api/send-message"),
    DEFAULT_WASENDER_API_URL,
  );
  assert.equal(
    validateWasenderApiUrl("https://169.254.169.254/latest/meta-data"),
    DEFAULT_WASENDER_API_URL,
  );
  assert.equal(
    validateWasenderApiUrl("https://evil.example/api/send-message"),
    DEFAULT_WASENDER_API_URL,
  );
});

test("buildWasenderTextPayload trims and enforces text length limit", () => {
  const payload = buildWasenderTextPayload(" +233241234567 ", "  Your Chopify OTP is 123456  ");
  assert.deepEqual(payload, {
    to: "+233241234567",
    text: "Your Chopify OTP is 123456",
  });

  const long = buildWasenderTextPayload("+233241234567", "a".repeat(MAX_WASENDER_TEXT_LENGTH + 50));
  assert.equal(long.text.length, MAX_WASENDER_TEXT_LENGTH);
});

test("extractWasenderError prefers JSON error message and handles plain text", () => {
  assert.equal(
    extractWasenderError({ message: "Session not connected" }, "", 422),
    "WasenderAPI (422): Session not connected",
  );
  assert.equal(extractWasenderError(null, "Rate limited", 429), "WasenderAPI (429): Rate limited");
});

test("shouldAttemptWhatsappForBatch protects account from large default broadcasts", () => {
  assert.equal(shouldAttemptWhatsappForBatch(0), false);
  assert.equal(shouldAttemptWhatsappForBatch(1), true);
  assert.equal(shouldAttemptWhatsappForBatch(5), true);
  assert.equal(shouldAttemptWhatsappForBatch(6), false);
  assert.equal(shouldAttemptWhatsappForBatch(20, true), true);
  assert.equal(shouldAttemptWhatsappForBatch(1, false), false);
});

test("parseWasenderWebhookEvent handles session.status, messages.update, and ignored payloads", () => {
  const sessionEvent = parseWasenderWebhookEvent({
    event: "session.status",
    session: "chopify-main",
    status: "connected",
    message: "Session is active and ready",
  });
  assert.deepEqual(sessionEvent, {
    kind: "session_status",
    event: "session.status",
    sessionId: "chopify-main",
    status: "connected",
    message: "Session is active and ready",
  });

  const nestedDisconnect = parseWasenderWebhookEvent({
    event: "session.status",
    data: { sessionId: "sess-1", status: "logged_out" },
  });
  assert.equal(nestedDisconnect?.kind, "session_status");
  if (nestedDisconnect?.kind === "session_status") {
    assert.equal(isWasenderSessionDisconnected(nestedDisconnect.status), true);
    assert.equal(nestedDisconnect.sessionId, "sess-1");
  }

  const deliveryEvent = parseWasenderWebhookEvent({
    event: "messages.update",
    session: "chopify-main",
    data: {
      id: "msg-123",
      status: "read",
      remoteJid: "233241234567@s.whatsapp.net",
    },
  });
  assert.deepEqual(deliveryEvent, {
    kind: "message_update",
    event: "messages.update",
    sessionId: "chopify-main",
    messageId: "msg-123",
    recipient: "+233241234567",
    deliveryStatus: "read",
    rawStatus: "read",
  });

  const numericAck = parseWasenderWebhookEvent({
    event: "messages.update",
    data: {
      key: { id: "msg-999", remoteJid: "233501234567@c.us" },
      update: { status: 3 },
    },
  });
  assert.equal(numericAck?.kind, "message_update");
  if (numericAck?.kind === "message_update") {
    assert.equal(numericAck.deliveryStatus, "delivered");
    assert.equal(numericAck.recipient, "+233501234567");
  }

  assert.deepEqual(parseWasenderWebhookEvent({ event: "contacts.upsert" }), {
    kind: "ignored",
    event: "contacts.upsert",
  });
  assert.equal(parseWasenderWebhookEvent(null), null);
  assert.equal(parseWasenderWebhookEvent({ foo: "bar" }), null);
});

test("verifyWasenderWebhookSignature verifies exact secret and fails closed", () => {
  assert.equal(verifyWasenderWebhookSignature("whsec_test_12345", "whsec_test_12345"), true);
  assert.equal(verifyWasenderWebhookSignature("whsec_wrong", "whsec_test_12345"), false);
  assert.equal(verifyWasenderWebhookSignature("whsec_test_1234", "whsec_test_12345"), false);
  assert.equal(verifyWasenderWebhookSignature("", "whsec_test_12345"), false);
  assert.equal(verifyWasenderWebhookSignature(null, "whsec_test_12345"), false);
  assert.equal(verifyWasenderWebhookSignature("whsec_test_12345", ""), false);
});

test("resolveWasenderConfig accepts both WASSENDER_* and WASENDER_* env names", () => {
  const prevDoubleKey = process.env["WASSENDER_API_KEY"];
  const prevSingleKey = process.env["WASENDER_API_KEY"];
  const prevDoubleUrl = process.env["WASSENDER_API_URL"];
  const prevSingleUrl = process.env["WASENDER_API_URL"];
  try {
    delete process.env["WASSENDER_API_KEY"];
    delete process.env["WASSENDER_API_URL"];
    process.env["WASENDER_API_KEY"] = "single_s_key";
    process.env["WASENDER_API_URL"] = "https://wasenderapi.com/api/send-message";
    const single = resolveWasenderConfig();
    assert.equal(single.configured, true);
    assert.equal(single.apiKey, "single_s_key");
    assert.equal(single.endpoint, "https://wasenderapi.com/api/send-message");

    process.env["WASSENDER_API_KEY"] = "double_s_key";
    const both = resolveWasenderConfig();
    assert.equal(both.apiKey, "double_s_key");
  } finally {
    if (prevDoubleKey === undefined) delete process.env["WASSENDER_API_KEY"];
    else process.env["WASSENDER_API_KEY"] = prevDoubleKey;
    if (prevSingleKey === undefined) delete process.env["WASENDER_API_KEY"];
    else process.env["WASENDER_API_KEY"] = prevSingleKey;
    if (prevDoubleUrl === undefined) delete process.env["WASSENDER_API_URL"];
    else process.env["WASSENDER_API_URL"] = prevDoubleUrl;
    if (prevSingleUrl === undefined) delete process.env["WASENDER_API_URL"];
    else process.env["WASENDER_API_URL"] = prevSingleUrl;
  }
});

test("buildSupportWhatsappUrl always targets Chopify official WhatsApp support +233538865802", () => {
  assert.equal(SUPPORT_WHATSAPP_NUMBER, "+233538865802");
  assert.equal(SUPPORT_WHATSAPP_DIGITS, "233538865802");
  assert.equal(buildSupportWhatsappUrl(), "https://wa.me/233538865802");
  assert.equal(
    buildSupportWhatsappUrl("Chopify support - CHP-1042"),
    "https://wa.me/233538865802?text=Chopify%20support%20-%20CHP-1042",
  );
});

test("buildWhatsappActionUrl enforces HTTPS and safe relative paths", () => {
  assert.equal(
    buildWhatsappActionUrl("https://chopify.shop", "/courier?order=CH-1001"),
    "https://chopify.shop/courier?order=CH-1001",
  );
  assert.equal(
    buildWhatsappActionUrl("http://insecure.example", "/orders?order=CH-1001"),
    "https://chopify.shop/orders?order=CH-1001",
  );
  assert.equal(
    buildWhatsappActionUrl("https://chopify.shop", "//evil.example/steal"),
    "https://chopify.shop/orders",
  );
});

test("validateWhatsappImageUrl allows only trusted HTTPS image URLs", () => {
  assert.equal(
    validateWhatsappImageUrl("https://chopify.shop/images/chopify-logo.png"),
    "https://chopify.shop/images/chopify-logo.png",
  );
  assert.equal(
    validateWhatsappImageUrl("https://custom.chopify.test/logo.png", "https://custom.chopify.test"),
    "https://custom.chopify.test/logo.png",
  );
  assert.equal(validateWhatsappImageUrl("http://chopify.shop/images/chopify-logo.png"), null);
  assert.equal(validateWhatsappImageUrl("https://evil.example/logo.png"), null);
  assert.equal(validateWhatsappImageUrl("https://user:pass@chopify.shop/logo.png"), null);

  const imgPayload = buildWasenderImagePayload(
    "+233241234567",
    "Hello Chopify",
    "https://chopify.shop/images/chopify-logo.png",
  );
  assert.deepEqual(imgPayload, {
    to: "+233241234567",
    text: "Hello Chopify",
    imageUrl: "https://chopify.shop/images/chopify-logo.png",
  });
});

test("formatBrandedWhatsappMessage produces clean Wati-style Chopify cards", () => {
  const msg = formatBrandedWhatsappMessage({
    recipientName: "Ama Mensah",
    body: "Kojo Mensah has accepted your order CH-4455 and is heading to the kitchen.",
    secondaryBody: "We will alert you as soon as your courier picks up your meal.",
    fields: [
      { label: "Courier", value: "Kojo Mensah" },
      { label: "Contact", value: "0241234567" },
      { label: "Empty", value: "   " },
    ],
    actionLabel: "Track your order",
    actionUrl: "https://chopify.shop/orders?order=CH-4455",
  });
  assert.ok(msg.startsWith("_chopify.shop_\n\n"));
  assert.match(msg, /Hi Ama, Kojo Mensah has accepted your order CH-4455/);
  assert.match(msg, /\*Courier:\* Kojo Mensah/);
  assert.match(msg, /\*Contact:\* 0241234567/);
  assert.doesNotMatch(msg, /Empty/);
  assert.match(msg, /_Powered by chopify\.shop_/);
  assert.match(msg, /↗ \*Track your order\*\nhttps:\/\/chopify\.shop\/orders\?order=CH-4455/);
  assert.doesNotMatch(msg, /━━━/);
  assert.doesNotMatch(msg, /Shopify/i);
});

test("formatWhatsappOtpMessage produces Wati-style verification code cards", () => {
  const otpMsg = formatWhatsappOtpMessage({
    recipientName: "Kwame Boateng",
    role: "customer",
    code: "482910",
    expiresMinutes: 10,
  });
  assert.ok(otpMsg.startsWith("_chopify.shop_\n\n"));
  assert.match(otpMsg, /Hi Kwame, your Chopify customer verification code is \*482910\*\./);
  assert.match(otpMsg, /expires in 10 minutes/);
  assert.match(otpMsg, /_Powered by chopify\.shop_/);
  assert.doesNotMatch(otpMsg, /Shopify/i);
});

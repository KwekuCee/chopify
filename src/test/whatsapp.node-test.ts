import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWasenderTextPayload,
  DEFAULT_WASENDER_API_URL,
  extractWasenderError,
  formatWasenderPhone,
  isWasenderSessionDisconnected,
  MAX_WASENDER_TEXT_LENGTH,
  parseWasenderWebhookEvent,
  shouldAttemptWhatsappForBatch,
  validateWasenderApiUrl,
} from "../lib/whatsapp.ts";
import { verifyWasenderWebhookSignature } from "../lib/whatsapp.server.ts";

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

import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWatiV1TemplatePayload,
  buildWatiV3TemplatePayload,
  buildWatiV3TextPayload,
  constantTimeEqualString,
  extractWatiWebhookEvents,
  maskWhatsAppPhone,
  parseWatiApiBaseUrl,
  parseWatiSignatureHeader,
  toWhatsAppE164Digits,
  validateWatiMcpUrl,
} from "../lib/whatsapp";

test("toWhatsAppE164Digits normalizes Ghana numbers to digits-only E.164", () => {
  assert.equal(toWhatsAppE164Digits("024 123 4567"), "233241234567");
  assert.equal(toWhatsAppE164Digits("+233551100111"), "233551100111");
  assert.equal(toWhatsAppE164Digits("233201234567"), "233201234567");
  assert.equal(toWhatsAppE164Digits("549998888"), "233549998888");
  assert.equal(toWhatsAppE164Digits("123"), "");
});

test("parseWatiApiBaseUrl and validateWatiMcpUrl enforce https *.wati.io allowlists", () => {
  assert.deepEqual(parseWatiApiBaseUrl("https://live-mt-server.wati.io/"), {
    origin: "https://live-mt-server.wati.io",
    tenantIdFromUrl: "",
  });
  assert.deepEqual(parseWatiApiBaseUrl("https://live-mt-server.wati.io/123456"), {
    origin: "https://live-mt-server.wati.io",
    tenantIdFromUrl: "123456",
  });
  assert.equal(parseWatiApiBaseUrl("http://live-mt-server.wati.io"), null);
  assert.equal(parseWatiApiBaseUrl("https://evil.example.com"), null);
  assert.equal(parseWatiApiBaseUrl("https://169.254.169.254/latest"), null);

  assert.equal(validateWatiMcpUrl("https://mcp.wati.io/mcp"), "https://mcp.wati.io/mcp");
  assert.equal(validateWatiMcpUrl("https://eu-mcp.wati.io/mcp"), "https://eu-mcp.wati.io/mcp");
  assert.equal(validateWatiMcpUrl("https://ksa-mcp.wati.io/mcp"), "https://ksa-mcp.wati.io/mcp");
  assert.equal(validateWatiMcpUrl("http://mcp.wati.io/mcp"), null);
  assert.equal(validateWatiMcpUrl("https://evil-mcp.example.com/mcp"), null);
});

test("constantTimeEqualString and parseWatiSignatureHeader handle exact tokens and rotated signatures", () => {
  assert.equal(constantTimeEqualString("secret-1", "secret-1"), true);
  assert.equal(constantTimeEqualString("secret-1", "secret-2"), false);
  assert.equal(constantTimeEqualString("secret-1", "secret-10"), false);

  const sigA = "a".repeat(64);
  const sigB = "b".repeat(64);
  assert.deepEqual(parseWatiSignatureHeader(`v1=${sigA}, v1=${sigB}, invalid`), [sigA, sigB]);
  assert.deepEqual(parseWatiSignatureHeader("sha256=" + sigA), []);
  assert.deepEqual(parseWatiSignatureHeader(null), []);
});

test("WATI API v3 and v1 payload builders produce valid request shapes", () => {
  const v3Template = buildWatiV3TemplatePayload({
    to: "024 123 4567",
    templateName: "chopify_otp",
    broadcastName: "chopify_otp",
    channel: "233550000001",
    localMessageId: "loc-1",
    customParams: [{ name: "1", value: "482910" }],
  });
  assert.equal(v3Template.template_name, "chopify_otp");
  assert.equal(v3Template.channel, "233550000001");
  assert.equal(v3Template.recipients[0]?.phone_number, "233241234567");
  assert.equal(v3Template.recipients[0]?.target, "233241234567");
  assert.equal(v3Template.recipients[0]?.local_message_id, "loc-1");
  assert.equal(v3Template.recipients[0]?.custom_params[0]?.value, "482910");

  const v1Template = buildWatiV1TemplatePayload({
    templateName: "chopify_order_alert",
    broadcastName: "chopify_order_alert",
    parameters: [{ name: "1", value: "Order   CH-1234   ready" }],
  });
  assert.equal(v1Template.template_name, "chopify_order_alert");
  assert.equal(v1Template.parameters[0]?.value, "Order CH-1234 ready");

  const text = buildWatiV3TextPayload({
    to: "0200001111",
    message: "Hello from Chopify via WATI",
  });
  assert.equal(text.target, "233200001111");
  assert.equal(text.text, "Hello from Chopify via WATI");
  assert.equal(text.is_bot, true);
});

test("extractWatiWebhookEvents parses inbound messages and delivery failures safely", () => {
  const inbound = extractWatiWebhookEvents({
    eventType: "message",
    whatsappMessageId: "wamid.in.1",
    waId: "233241234567",
    text: "Where is my lunch?",
    type: "text",
    owner: false,
    timestamp: "1700000010",
  });
  assert.equal(inbound.eventType, "message");
  assert.equal(inbound.messages.length, 1);
  assert.equal(inbound.messages[0]?.text, "Where is my lunch?");
  assert.equal(inbound.statuses.length, 0);

  const failed = extractWatiWebhookEvents({
    eventType: "templateMessageFailed",
    id: "wati.1",
    localMessageId: "loc-99",
    waId: "233241234567",
    failedCode: "131047",
    failedDetail: "Re-engagement required",
    timestamp: "1700000020",
  });
  assert.equal(failed.statuses.length, 1);
  assert.equal(failed.statuses[0]?.status, "failed");
  assert.equal(failed.statuses[0]?.localMessageId, "loc-99");
  assert.equal(failed.statuses[0]?.errorCode, "131047");
  assert.equal(failed.statuses[0]?.errorTitle, "Re-engagement required");

  const v3Delivered = extractWatiWebhookEvents({
    event: "sentMessageDELIVERED_v2",
    data: {
      id: "msg-v3-1",
      localMessageId: "loc-v3-1",
      phoneNumber: "233551100111",
      status: "delivered",
      timestamp: "1700000030",
    },
  });
  assert.equal(v3Delivered.statuses.length, 1);
  assert.equal(v3Delivered.statuses[0]?.status, "delivered");
  assert.equal(v3Delivered.statuses[0]?.recipientId, "233551100111");

  assert.deepEqual(extractWatiWebhookEvents(null), {
    eventType: "",
    statuses: [],
    messages: [],
  });
  assert.equal(maskWhatsAppPhone("0241234567"), "23324•••567");
});

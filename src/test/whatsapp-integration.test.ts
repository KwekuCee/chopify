import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  sendNotifySmsBatch,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";
import { getAdminDashboardData, probeWatiMcpAdmin, testWhatsAppAlert } from "@/lib/ops.server";
import { verifyWatiWebhookSignature } from "@/lib/whatsapp.server";

const AUTH_FILE = path.resolve(process.cwd(), ".data", "chopify-auth.json");
const OPS_FILE = path.resolve(process.cwd(), ".data", "chopify-ops.json");

let authSnapshot: string | null = null;
let hadAuthSnapshot = false;
let opsSnapshot: string | null = null;
let hadOpsSnapshot = false;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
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
function currentTotp(secretBase32: string): string {
  const step = Math.floor(Date.now() / 1000 / 30);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step), 0);
  const hmac = createHmac("sha1", decodeBase32(secretBase32)).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

function snapshot() {
  hadAuthSnapshot = fs.existsSync(AUTH_FILE);
  authSnapshot = hadAuthSnapshot ? fs.readFileSync(AUTH_FILE, "utf8") : null;
  hadOpsSnapshot = fs.existsSync(OPS_FILE);
  opsSnapshot = hadOpsSnapshot ? fs.readFileSync(OPS_FILE, "utf8") : null;
}

describe("WATI WhatsApp API & MCP integration", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of [
      "WATI_API_BASE_URL",
      "WATI_API_TOKEN",
      "WATI_TENANT_ID",
      "WATI_CHANNEL",
      "WATI_WEBHOOK_SECRET",
      "WATI_OTP_TEMPLATE_NAME",
      "WATI_ALERT_TEMPLATE_NAME",
      "WATI_MIRROR_ALERTS",
      "WATI_ENABLED",
      "WATI_MCP_URL",
      "WATI_MCP_ACCESS_TOKEN",
      "MNOTIFY_BMS_API_KEY",
      "NOTIFY_API_KEY",
      "ADMIN_PASSCODE",
    ]) {
      delete process.env[key];
    }
    if (hadAuthSnapshot && authSnapshot !== null) {
      fs.writeFileSync(AUTH_FILE, authSnapshot, "utf8");
    } else if (!hadAuthSnapshot && fs.existsSync(AUTH_FILE)) {
      fs.unlinkSync(AUTH_FILE);
    }
    if (hadOpsSnapshot && opsSnapshot !== null) {
      fs.writeFileSync(OPS_FILE, opsSnapshot, "utf8");
    } else if (!hadOpsSnapshot && fs.existsSync(OPS_FILE)) {
      fs.unlinkSync(OPS_FILE);
    }
  });

  it("verifies WATI X-WAT-Signature and X-WAT-Timestamp strictly when WATI_WEBHOOK_SECRET is configured", () => {
    delete process.env["WATI_WEBHOOK_SECRET"];
    expect(verifyWatiWebhookSignature('{"eventType":"message"}', null, null)).toEqual({
      ok: true,
      verified: false,
    });

    process.env["WATI_WEBHOOK_SECRET"] = "whsec_test_secret";
    const nowSec = 1700000000;
    const ts = String(nowSec);
    const body = '{"eventType":"templateMessageSent_v2","waId":"233241234567"}';
    const validSig = `v1=${createHmac("sha256", "whsec_test_secret").update(`${ts}.${body}`).digest("hex")}`;
    const rotatedHeader = `v1=${"0".repeat(64)}, ${validSig}`;

    expect(verifyWatiWebhookSignature(body, validSig, ts, nowSec)).toEqual({
      ok: true,
      verified: true,
    });
    expect(verifyWatiWebhookSignature(body, rotatedHeader, ts, nowSec)).toEqual({
      ok: true,
      verified: true,
    });
    expect(verifyWatiWebhookSignature(body, null, ts, nowSec).ok).toBe(false);
    expect(verifyWatiWebhookSignature(`${body} `, validSig, ts, nowSec).ok).toBe(false);
    // Replay outside 5-minute window is rejected
    expect(verifyWatiWebhookSignature(body, validSig, ts, nowSec + 301).ok).toBe(false);
    // Classic WATI webhooks (no HMAC headers) accept matching ?token= query parameter
    expect(verifyWatiWebhookSignature(body, null, null, nowSec, "whsec_test_secret")).toEqual({
      ok: true,
      verified: true,
    });
    expect(verifyWatiWebhookSignature(body, null, null, nowSec, "wrong_token").ok).toBe(false);
  });

  it("sends OTP via WATI v3, verifies it, delivers WATI alerts, exposes admin diagnostics, and probes WATI MCP", async () => {
    snapshot();
    process.env["WATI_API_BASE_URL"] = "https://live-mt-server.wati.io";
    process.env["WATI_API_TOKEN"] = "wati_bearer_test_token";
    process.env["WATI_WEBHOOK_SECRET"] = "whsec_live_test";
    process.env["WATI_OTP_TEMPLATE_NAME"] = "chopify_otp";
    process.env["WATI_MCP_URL"] = "https://mcp.wati.io/mcp";
    process.env["ADMIN_PASSCODE"] = "AdminWaTest!99";

    const watiCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const target = String(url);
        if (target.includes("mcp.wati.io/mcp")) {
          return {
            ok: false,
            status: 401,
            headers: new Headers(),
            text: async () => JSON.stringify({ error: "unauthorized" }),
          };
        }
        if (target.includes("live-mt-server.wati.io")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          watiCalls.push({ url: target, body: parsed });
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            text: async () =>
              JSON.stringify({
                result: true,
                receivers: [
                  {
                    localMessageId: `wati.loc.${watiCalls.length}`,
                    isValidWhatsAppNumber: true,
                    errors: [],
                  },
                ],
              }),
          };
        }
        return { ok: true, status: 200, headers: new Headers(), text: async () => "{}" };
      }),
    );

    const otpReq = await requestSmsOtp({
      role: "customer",
      fullName: "Kofi Wati",
      phone: "024 777 8899",
      channel: "whatsapp",
    });
    expect(otpReq.delivery).toBe("notify");
    expect(otpReq.channel).toBe("whatsapp");
    expect(watiCalls.length).toBe(1);
    expect(watiCalls[0]?.url).toBe(
      "https://live-mt-server.wati.io/api/ext/v3/messageTemplates/send",
    );
    expect(watiCalls[0]?.body["template_name"]).toBe("chopify_otp");
    const recipients = watiCalls[0]?.body["recipients"] as Array<{
      phone_number: string;
      custom_params: Array<{ name: string; value: string }>;
    }>;
    expect(recipients[0]?.phone_number).toBe("233247778899");
    const otpCode = recipients[0]!.custom_params[0]!.value;
    expect(otpCode).toMatch(/^\d{6}$/);

    const session = await verifySmsOtp({
      role: "customer",
      fullName: "Kofi Wati",
      phone: "0247778899",
      code: otpCode,
    });
    expect(session.account?.role).toBe("customer");

    // Alert batch routes through WATI session text when mNotify is not configured
    const alertRes = await sendNotifySmsBatch({
      recipients: ["0247778899"],
      message: "Chopify: Your order CH-1234 is ready!",
    });
    expect(alertRes.channel).toBe("notify");
    expect(alertRes.providerMessage).toContain("WATI V3");
    expect(watiCalls[1]?.url).toBe(
      "https://live-mt-server.wati.io/api/ext/v3/conversations/messages/text",
    );

    // Non-admin cannot invoke testWhatsAppAlert or probeWatiMcpAdmin
    await expect(
      testWhatsAppAlert(session.token, { phone: "0247778899", mode: "alert" }),
    ).rejects.toThrow();
    await expect(probeWatiMcpAdmin(session.token)).rejects.toThrow();

    // Admin sees WATI diagnostics, runs live test alert, and probes WATI MCP
    const status = await getAdminTotpStatus();
    const setup = status.enrolled
      ? await resetAdminTotpWithPasscode({ username: "admin", passcode: "AdminWaTest!99" })
      : status;
    const admin = await verifyAdminTotpLogin({
      username: "admin",
      code: currentTotp(setup.setup!.manualKey),
    });

    const dash = await getAdminDashboardData(admin.token);
    expect(dash.whatsapp?.provider).toBe("wati");
    expect(dash.whatsapp?.configured).toBe(true);
    expect(dash.whatsapp?.apiMode).toBe("v3");
    expect(dash.whatsapp?.webhookSecretConfigured).toBe(true);
    expect(dash.whatsapp?.mcpUrl).toBe("https://mcp.wati.io/mcp");
    expect(dash.whatsapp?.publicWebhookUrl).toContain("/api/whatsapp/webhook");

    const testAlert = await testWhatsAppAlert(admin.token, {
      phone: "0247778899",
      mode: "alert",
      message: "Test from Admin via WATI",
    });
    expect(testAlert.channel).toBe("notify");
    expect(testAlert.campaignId).toMatch(/^wati\.loc\./);

    const mcpCheck = await probeWatiMcpAdmin(admin.token);
    expect(mcpCheck.ok).toBe(true);
    expect(mcpCheck.authRequired).toBe(true);
    expect(mcpCheck.status).toBe(401);
  });
});

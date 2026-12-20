import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildChopifiedDeliveredEmailHtml,
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  sendNotifySmsBatch,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";
import { getAdminDashboardData, probeWatiMcpAdmin, testWhatsAppAlert } from "@/lib/ops.server";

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

describe("WATI WhatsApp API, dual SMS+WhatsApp delivery & Chopified email", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    for (const key of [
      "WATI_API_BASE_URL",
      "WATI_API_TOKEN",
      "WATI_TENANT_ID",
      "WATI_CHANNEL",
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

  it("auto-adds missing WATI v1 contacts and retries sendSessionMessage", async () => {
    process.env["WATI_API_BASE_URL"] = "https://live-mt-server.wati.io";
    process.env["WATI_TENANT_ID"] = "10317287";
    process.env["WATI_API_TOKEN"] = "wati_v1_test_token";

    const calls: string[] = [];
    let sessionAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        const target = String(url);
        calls.push(target);
        if (target.includes("/api/v1/sendSessionMessage/")) {
          sessionAttempts += 1;
          if (sessionAttempts === 1) {
            return {
              ok: true,
              status: 200,
              headers: new Headers(),
              text: async () =>
                JSON.stringify({
                  result: false,
                  info: "Contact with phone number 233208858011 not found",
                }),
            };
          }
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            text: async () => JSON.stringify({ result: true, messageId: "wati.retry.1" }),
          };
        }
        if (target.includes("/api/v1/addContact/233208858011")) {
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            text: async () => JSON.stringify({ result: true }),
          };
        }
        return { ok: true, status: 200, headers: new Headers(), text: async () => "{}" };
      }),
    );

    const res = await sendNotifySmsBatch({
      recipients: ["+233208858011"],
      message: "Hello from Chopify",
    });

    expect(res.channel).toBe("notify");
    expect(res.providerMessage).toContain("WATI V1");
    expect(calls[0]).toContain("/10317287/api/v1/sendSessionMessage/233208858011");
    expect(calls[1]).toContain("/10317287/api/v1/addContact/233208858011");
    expect(calls[2]).toContain("/10317287/api/v1/sendSessionMessage/233208858011");
  });

  it("extracts detailed ASP.NET HTTP 400 validation errors from WATI instead of bare status code", async () => {
    process.env["WATI_API_BASE_URL"] = "https://live-mt-server.wati.io";
    process.env["WATI_TENANT_ID"] = "10317287";
    process.env["WATI_API_TOKEN"] = "wati_v1_test_token";

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        headers: new Headers(),
        text: async () =>
          JSON.stringify({
            title: "One or more validation errors occurred.",
            errors: { messageText: ["The messageText field is required."] },
          }),
      }),
    );

    const res = await sendNotifySmsBatch({
      recipients: ["0208858011"],
      message: "Test",
    });

    expect(res.channel).toBe("preview");
    expect(res.providerMessage).toContain("One or more validation errors occurred.");
    expect(res.providerMessage).toContain("messageText");
  });

  it("sends OTP on BOTH WhatsApp (auto-registering contact) AND SMS simultaneously when both are configured", async () => {
    snapshot();
    process.env["WATI_API_BASE_URL"] = "https://live-mt-server.wati.io";
    process.env["WATI_API_TOKEN"] = "wati_bearer_test_token";
    process.env["WATI_OTP_TEMPLATE_NAME"] = "chopify_otp";
    process.env["MNOTIFY_BMS_API_KEY"] = "mnotify_test_key";

    const calledUrls: string[] = [];
    let smsMessage = "";
    let waCode = "";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const target = String(url);
        calledUrls.push(target);
        if (target.includes("mnotify.com")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as { message?: string };
          smsMessage = parsed.message ?? "";
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            text: async () => JSON.stringify({ status: "success", code: "2000", message: "Sent" }),
          };
        }
        if (target.includes("/api/ext/v3/contacts")) {
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            text: async () => JSON.stringify({ result: true }),
          };
        }
        if (target.includes("/api/ext/v3/messageTemplates/send")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as {
            recipients: Array<{ custom_params: Array<{ value: string }> }>;
          };
          waCode = parsed.recipients[0]?.custom_params[0]?.value ?? "";
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            text: async () =>
              JSON.stringify({
                result: true,
                receivers: [{ localMessageId: "wati.otp.dual", isValidWhatsAppNumber: true }],
              }),
          };
        }
        return { ok: true, status: 200, headers: new Headers(), text: async () => "{}" };
      }),
    );

    const otpReq = await requestSmsOtp({
      role: "customer",
      fullName: "Ama Dual",
      phone: "024 777 8899",
    });

    expect(otpReq.delivery).toBe("notify");
    expect(calledUrls.some((u) => u.includes("/api/ext/v3/contacts"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("/api/ext/v3/messageTemplates/send"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("mnotify.com"))).toBe(true);
    expect(waCode).toMatch(/^\d{6}$/);
    expect(smsMessage).toContain(waCode);

    // Same OTP works seamlessly regardless of which channel the user read it from
    const session = await verifySmsOtp({
      role: "customer",
      fullName: "Ama Dual",
      phone: "0247778899",
      code: waCode,
    });
    expect(session.account?.role).toBe("customer");
  });

  it("renders a branded, HTML-escaped Chopified congratulatory delivery email", () => {
    const email = buildChopifiedDeliveredEmailHtml({
      customerName: "Akua <VIP>",
      orderNumber: "CH-9042",
      vendorName: "Auntie Muni Kitchen",
      dropPoint: "Parliament House Gate A",
      items: [
        { name: "Jollof & Grilled Chicken", quantity: 2, pricePesewas: 4500 },
        { name: "Kelemwele", quantity: 1, pricePesewas: 1500 },
      ],
      foodTotalPesewas: 10500,
      deliveryFeePesewas: 1500,
      paymentLabel: "KoraPay (food paid online)",
    });

    expect(email.subject).toContain("You have been Chopified!");
    expect(email.subject).toContain("CH-9042");
    expect(email.html).toContain("You have been Chopified!");
    expect(email.html).toContain("Akua &lt;VIP&gt;");
    expect(email.html).not.toContain("<VIP>");
    expect(email.html).toContain("GH¢120.00");
    expect(email.text).toContain("You have been Chopified");
  });

  it("sends WATI alerts, enforces admin auth, exposes diagnostics, and probes WATI MCP", async () => {
    snapshot();
    process.env["WATI_API_BASE_URL"] = "https://live-mt-server.wati.io";
    process.env["WATI_API_TOKEN"] = "wati_bearer_test_token";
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

    const status = await getAdminTotpStatus();
    const setup = status.enrolled
      ? await resetAdminTotpWithPasscode({ username: "admin", passcode: "AdminWaTest!99" })
      : status;
    const admin = await verifyAdminTotpLogin({
      username: "admin",
      code: currentTotp(setup.setup!.manualKey),
    });

    await expect(testWhatsAppAlert(null, { phone: "0247778899", mode: "alert" })).rejects.toThrow();
    await expect(probeWatiMcpAdmin(null)).rejects.toThrow();

    const dash = await getAdminDashboardData(admin.token);
    expect(dash.whatsapp?.provider).toBe("wati");
    expect(dash.whatsapp?.configured).toBe(true);
    expect(dash.whatsapp?.apiMode).toBe("v3");
    expect(dash.whatsapp?.mcpUrl).toBe("https://mcp.wati.io/mcp");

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

import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAccountFromToken,
  getAdminTotpStatus,
  getResendEmailStatus,
  normalizeGhanaPhone,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  saveAccountOnboarding,
  sendNotifySmsBatch,
  signInWithPassword,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";

const AUTH_FILE = path.resolve(process.cwd(), ".data", "chopify-auth.json");
let originalAuthSnapshot: string | null = null;
let hadAuthSnapshot = false;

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

function generateCurrentTotp(secretBase32: string, stepOffset = 0): string {
  const step = Math.floor(Date.now() / 1000 / 30) + stepOffset;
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

function snapshotAuthFile() {
  hadAuthSnapshot = fs.existsSync(AUTH_FILE);
  originalAuthSnapshot = hadAuthSnapshot ? fs.readFileSync(AUTH_FILE, "utf8") : null;
}

describe("Auth registration, Resend welcome email, and sign-in", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env["RESEND_API_KEY"];
    delete process.env["RESEND_FROM_EMAIL"];
    delete process.env["ADMIN_PASSCODE"];
    delete process.env["MNOTIFY_BMS_API_KEY"];
    if (hadAuthSnapshot && originalAuthSnapshot !== null) {
      fs.writeFileSync(AUTH_FILE, originalAuthSnapshot, "utf8");
    } else if (!hadAuthSnapshot && fs.existsSync(AUTH_FILE)) {
      fs.unlinkSync(AUTH_FILE);
    }
  });

  it("normalizes Ghana numbers including +233 0XX formats", () => {
    expect(normalizeGhanaPhone("+233 024 123 4567")).toBe("+233241234567");
    expect(normalizeGhanaPhone("0241234567")).toBe("+233241234567");
    expect(normalizeGhanaPhone("241234567")).toBe("+233241234567");
    expect(normalizeGhanaPhone("+233241234567")).toBe("+233241234567");
  });

  it("uses the Chopify sender on the configured public domain by default", () => {
    process.env["RESEND_API_KEY"] = "re_test_key_placeholder";

    expect(getResendEmailStatus()).toEqual({
      configured: true,
      fromEmail: "Chopify <welcome@chopify.shop>",
    });
  });

  it("registers via name & phone OTP, completes onboarding with email+password, sends branded Resend welcome email, and signs in with phone or email", async () => {
    snapshotAuthFile();

    const uniqueSuffix = String(Date.now()).slice(-7);
    const phoneDigits = `24${uniqueSuffix}`;
    const emailAddress = `kwame.202612345+${uniqueSuffix}@example.com`;
    const password = "StrongPassword!23";

    const otpReq = await requestSmsOtp({
      role: "customer",
      fullName: "Kwame <Test> Mensah",
      phone: phoneDigits,
    });
    expect(otpReq.delivery).toBe("preview");
    expect(otpReq.previewCode).toMatch(/^\d{6}$/);

    const tempSession = await verifySmsOtp({
      role: "customer",
      fullName: "Kwame <Test> Mensah",
      phone: phoneDigits,
      code: otpReq.previewCode!,
    });
    expect(tempSession.account?.onboardingStatus).toBe("temporary");
    expect(tempSession.account?.fullNameLocked).toBe(true);
    expect(tempSession.account?.email).toBe("");

    await expect(
      saveAccountOnboarding(tempSession.token, {
        phone: phoneDigits,
        email: "",
        newPassword: password,
      }),
    ).rejects.toThrow("Enter your email address");

    process.env["RESEND_API_KEY"] = "re_test_key_placeholder";
    process.env["RESEND_FROM_EMAIL"] = "Chopify <hello@chopify.gh>";
    expect(getResendEmailStatus()).toEqual({
      configured: true,
      fromEmail: "Chopify <hello@chopify.gh>",
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: "email_123" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const activeSession = await saveAccountOnboarding(tempSession.token, {
      phone: phoneDigits,
      email: emailAddress,
      newPassword: password,
    });

    expect(activeSession.account?.onboardingStatus).toBe("active");
    expect(activeSession.account?.passwordSet).toBe(true);
    expect(activeSession.account?.welcomeEmailSentAt).toBeTruthy();
    expect(activeSession.welcomeEmail?.sent).toBe(true);
    expect(activeSession.welcomeEmail?.channel).toBe("resend");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [fetchUrl, fetchInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchUrl).toBe("https://api.resend.com/emails");
    const sentBody = JSON.parse(String(fetchInit.body)) as {
      from: string;
      to: string[];
      subject: string;
      html: string;
    };
    expect(sentBody.from).toBe("Chopify <hello@chopify.gh>");
    expect(sentBody.to).toEqual([emailAddress]);
    expect(sentBody.subject).toContain("Chopify");
    expect(sentBody.html).toContain("Kwame &lt;Test&gt; Mensah");
    expect(sentBody.html).not.toContain("Kwame <Test> Mensah");
    expect(sentBody.html).toContain("https://chopify.shop/account");
    expect(sentBody.html).not.toContain("registration email has been confirmed");

    const repeatedSave = await saveAccountOnboarding(activeSession.token, {
      phone: phoneDigits,
      email: emailAddress,
    });
    expect(repeatedSave.welcomeEmail).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const phoneLogin = await signInWithPassword({
      role: "customer",
      identifier: `0${phoneDigits}`,
      password,
    });
    expect(phoneLogin.account?.email).toBe(emailAddress);

    const emailLogin = await signInWithPassword({
      role: "customer",
      identifier: emailAddress,
      password,
    });
    expect(emailLogin.account?.id).toBe(phoneLogin.account?.id);
    const restoredSession = await getAccountFromToken(phoneLogin.token);
    expect(restoredSession?.account?.id).toBe(phoneLogin.account?.id);
    expect(restoredSession?.account?.role).toBe("customer");

    // Register a vendor and a courier and verify logins are strictly role-isolated per portal
    const vendorSuffix = String(Date.now() + 7).slice(-7);
    const vendorPhone = `055${vendorSuffix}`;
    const vendorOtp = await requestSmsOtp({
      role: "vendor",
      fullName: "Abena Kitchen",
      phone: vendorPhone,
    });
    const vendorTemp = await verifySmsOtp({
      role: "vendor",
      fullName: "Abena Kitchen",
      phone: vendorPhone,
      code: vendorOtp.previewCode!,
    });
    const vendorEmail = `abena+${vendorSuffix}@example.com`;
    const vendorSession = await saveAccountOnboarding(vendorTemp.token, {
      phone: vendorPhone,
      email: vendorEmail,
      newPassword: "VendorPassword!99",
      vendorProfile: {
        shopName: "Abena Kitchen",
        shopDescription: "Waakye and jollof",
        cuisine: "Ghanaian",
        momoNumber: vendorPhone,
        momoAccountName: "Abena Kitchen",
        menuMode: "daily",
        dailyCapacity: 50,
        openingHours: "08:00 - 15:00",
        ghanaCardId: "GHA-123456789-0",
        hygieneCertNumber: "FDA-TEST-01",
        hygieneCertExpiry: "2027-01-01",
        shopAddress: "Osu, Accra",
        shopPlaceId: "place_1",
        shopLat: 5.554,
        shopLng: -0.193,
        priceParityDeclared: true,
      },
    });

    const courierSuffix = String(Date.now() + 13).slice(-7);
    const courierPhone = `024${courierSuffix}`;
    const courierOtp = await requestSmsOtp({
      role: "courier",
      fullName: "Kojo Rider",
      phone: courierPhone,
    });
    const courierTemp = await verifySmsOtp({
      role: "courier",
      fullName: "Kojo Rider",
      phone: courierPhone,
      code: courierOtp.previewCode!,
    });
    const courierEmail = `kojo.rider+${courierSuffix}@example.com`;
    const courierSession = await saveAccountOnboarding(courierTemp.token, {
      phone: courierPhone,
      email: courierEmail,
      newPassword: "CourierPassword!99",
      courierProfile: {
        vehicleType: "motorbike",
        plateNumber: "M-25-GR 2026",
        ghanaCardId: "GHA-222333444-5",
        momoNumber: courierPhone,
        guarantorName: "Ama Guarantor",
        guarantorPhone: "0209998888",
        preferredZone: "Parliament House",
        orientationAccepted: true,
      },
    });

    expect(vendorSession.welcomeEmail?.sent).toBe(true);
    expect(vendorSession.account?.welcomeEmailSentAt).toBeTruthy();
    expect(courierSession.welcomeEmail?.sent).toBe(true);
    expect(courierSession.account?.welcomeEmailSentAt).toBeTruthy();
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(3);

    const roleEmails = fetchMock.mock.calls.slice(0, 3).map((call) => {
      const init = call[1] as RequestInit;
      return JSON.parse(String(init.body)) as { to: string[]; subject: string; html: string };
    });
    expect(roleEmails[1]?.to).toEqual([vendorEmail]);
    expect(roleEmails[1]?.subject).toContain("Vendor Kitchen Partner");
    expect(roleEmails[1]?.html).toContain("https://chopify.shop/vendor");
    expect(roleEmails[2]?.to).toEqual([courierEmail]);
    expect(roleEmails[2]?.subject).toContain("Courier Dispatch Partner");
    expect(roleEmails[2]?.html).toContain("https://chopify.shop/courier");

    // Cross-role sign-in attempts must be rejected
    await expect(
      signInWithPassword({
        role: "vendor",
        identifier: courierPhone,
        password: "CourierPassword!99",
      }),
    ).rejects.toThrow("registered as a Courier");

    await expect(
      signInWithPassword({
        role: "courier",
        identifier: vendorPhone,
        password: "VendorPassword!99",
      }),
    ).rejects.toThrow("registered as a Vendor");

    await expect(
      signInWithPassword({
        role: "customer",
        identifier: vendorPhone,
        password: "VendorPassword!99",
      }),
    ).rejects.toThrow("registered as a Vendor");

    await expect(
      signInWithPassword({
        role: "vendor",
        identifier: `0${phoneDigits}`,
        password,
      }),
    ).rejects.toThrow("registered as a Customer");

    // Matching-role logins succeed strictly with their respective role
    const vendorSignIn = await signInWithPassword({
      role: "vendor",
      identifier: vendorPhone,
      password: "VendorPassword!99",
    });
    expect(vendorSignIn.role).toBe("vendor");
    expect(vendorSignIn.account?.role).toBe("vendor");

    const courierSignIn = await signInWithPassword({
      role: "courier",
      identifier: courierPhone,
      password: "CourierPassword!99",
    });
    expect(courierSignIn.role).toBe("courier");
    expect(courierSignIn.account?.role).toBe("courier");
  });

  it("allows admin to sign in immediately again with the Authenticator 6-digit code after scanning QR", async () => {
    snapshotAuthFile();
    process.env["ADMIN_PASSCODE"] = "RecoveryPasscode!99";

    const initialStatus = await getAdminTotpStatus();
    const status = initialStatus.enrolled
      ? await resetAdminTotpWithPasscode({
          username: "admin",
          passcode: "RecoveryPasscode!99",
        })
      : initialStatus;

    expect(status.enrolled).toBe(false);
    expect(status.setup?.manualKey).toBeTruthy();

    const secret = status.setup!.manualKey;
    const code = generateCurrentTotp(secret);

    const firstLogin = await verifyAdminTotpLogin({
      username: "admin",
      code,
    });
    expect(firstLogin.role).toBe("admin");
    expect(firstLogin.token).toBeTruthy();

    // Immediately signing in again (e.g. refresh / new tab) within the same 30s TOTP step must succeed
    const secondLogin = await verifyAdminTotpLogin({
      username: "admin",
      code,
    });
    expect(secondLogin.role).toBe("admin");
    expect(secondLogin.token).toBeTruthy();
  });

  it("sends SMS OTP via mNotify BMS when API key is configured and never exposes preview code on 403", async () => {
    snapshotAuthFile();
    process.env["MNOTIFY_BMS_API_KEY"] = "test_mnotify_key";

    const uniqueSuffix = String(Date.now() + 19).slice(-7);
    const phoneDigits = `24${uniqueSuffix}`;

    const okFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ status: "success", code: "2000", message: "Message sent" }),
    });
    vi.stubGlobal("fetch", okFetch);

    const liveOtp = await requestSmsOtp({
      role: "customer",
      fullName: "Kofi Ghana",
      phone: phoneDigits,
    });
    expect(liveOtp.delivery).toBe("notify");
    expect(liveOtp.previewCode).toBeUndefined();
    expect(okFetch).toHaveBeenCalledTimes(1);

    await expect(
      requestSmsOtp({
        role: "customer",
        fullName: "Kofi Ghana",
        phone: phoneDigits,
      }),
    ).rejects.toThrow("before requesting another verification code");

    const blockedFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () =>
        JSON.stringify({
          status: "error",
          message:
            "this api key cannot be used from your ip address (98.83.134.127). add it to the key's allowed ip list on the developer page of your dashboard.",
        }),
    });
    vi.stubGlobal("fetch", blockedFetch);

    await expect(
      requestSmsOtp({
        role: "customer",
        fullName: "Kofi Ghana",
        phone: "249998877",
      }),
    ).rejects.toThrow("Remove IP restrictions on the mNotify API key");
  });

  it("sends OTP and order updates via BOTH SMS and WhatsApp simultaneously and keeps SMS working if number is not on WhatsApp", async () => {
    snapshotAuthFile();
    const prevMnotify = process.env["MNOTIFY_BMS_API_KEY"];
    const prevWasender = process.env["WASSENDER_API_KEY"];
    process.env["MNOTIFY_BMS_API_KEY"] = "test_mnotify_key";
    process.env["WASSENDER_API_KEY"] = "test_wasender_key";

    try {
      const bothFetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("wasenderapi.com")) {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ success: true, data: { msgId: "wa-1" } }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({ status: "success", code: "2000", message: "Message sent" }),
        };
      });
      vi.stubGlobal("fetch", bothFetch);

      const uniqueSuffix1 = String(Date.now() + 31).slice(-7);
      const otpBoth = await requestSmsOtp({
        role: "customer",
        fullName: "Ama Dual",
        phone: `24${uniqueSuffix1}`,
      });
      expect(otpBoth.delivery).toBe("notify");
      expect(otpBoth.channel).toBe("both");
      expect(bothFetch).toHaveBeenCalledTimes(2);

      const batchBoth = await sendNotifySmsBatch({
        recipients: [`24${uniqueSuffix1}`],
        message: "Order CH-1001 is ready!",
      });
      expect(batchBoth.channel).toBe("notify");
      expect(batchBoth.deliveryChannel).toBe("both");

      // Simulate recipient not registered on WhatsApp — SMS must still deliver smoothly.
      const waMissingFetch = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("wasenderapi.com")) {
          return {
            ok: false,
            status: 422,
            text: async () => JSON.stringify({ success: false, message: "JID does not exist" }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({ status: "success", code: "2000", message: "Message sent" }),
        };
      });
      vi.stubGlobal("fetch", waMissingFetch);

      const uniqueSuffix2 = String(Date.now() + 47).slice(-7);
      const otpSmsOnly = await requestSmsOtp({
        role: "customer",
        fullName: "Yaw SMS",
        phone: `20${uniqueSuffix2}`,
      });
      expect(otpSmsOnly.delivery).toBe("notify");
      expect(otpSmsOnly.channel).toBe("sms");

      const batchSmsOnly = await sendNotifySmsBatch({
        recipients: [`20${uniqueSuffix2}`],
        message: "Order CH-1002 is ready!",
      });
      expect(batchSmsOnly.channel).toBe("notify");
      expect(batchSmsOnly.deliveryChannel).toBe("sms");
    } finally {
      if (prevMnotify === undefined) delete process.env["MNOTIFY_BMS_API_KEY"];
      else process.env["MNOTIFY_BMS_API_KEY"] = prevMnotify;
      if (prevWasender === undefined) delete process.env["WASSENDER_API_KEY"];
      else process.env["WASSENDER_API_KEY"] = prevWasender;
    }
  });

  it("rejects Google session bridge calls without a verified Supabase access token", async () => {
    const { bridgeGoogleAccount } = await import("@/lib/auth.server");
    await expect(
      bridgeGoogleAccount({
        role: "customer",
        accessToken: "",
      }),
    ).rejects.toThrow("verified Google OAuth access token is required");
  });

  it("renders the real Chopify PNG logo in email headers and full receipt details in Chopified emails", async () => {
    const { buildEmailLogoHeaderHtml, buildChopifiedDeliveredEmailHtml } =
      await import("@/lib/auth.server");

    const headerHtml = buildEmailLogoHeaderHtml("Your lunch, sorted");
    expect(headerHtml).toContain("https://chopify.shop/images/chopify-logo.png");
    expect(headerHtml).toContain('alt="Chopify"');
    expect(headerHtml).not.toContain("Chop<span");

    const delivered = buildChopifiedDeliveredEmailHtml({
      customerName: "Ama Mensah",
      orderNumber: "CP-2026-0042",
      vendorName: "Auntie Efua Kitchen",
      dropPoint: "East Legon Hub",
      items: [
        { name: "Jollof & Grilled Chicken", quantity: 2, pricePesewas: 4500 },
        { name: "Sobolo Bottle", quantity: 1, pricePesewas: 1500 },
      ],
      foodTotalPesewas: 10500,
      deliveryFeePesewas: 1000,
      paymentLabel: "Pay on Delivery",
      paymentStatusLabel: "Paid (Cash confirmed)",
      deliveredAt: "2026-12-21T12:15:00.000Z",
      courierName: "Yaw Boateng",
      proofLabel: "Handover PIN verified",
    });

    expect(delivered.subject).toContain("CP-2026-0042");
    expect(delivered.html).toContain("https://chopify.shop/images/chopify-logo.png");
    expect(delivered.html).toContain('alt="Chopify"');
    expect(delivered.html).not.toContain("Chop<span");
    expect(delivered.html).toContain("Completed Order Receipt");
    expect(delivered.html).toContain("GH¢45.00");
    expect(delivered.html).toContain("GH¢90.00");
    expect(delivered.html).toContain("GH¢105.00");
    expect(delivered.html).toContain("GH¢10.00");
    expect(delivered.html).toContain("GH¢115.00");
    expect(delivered.html).toContain("Paid (Cash confirmed)");
    expect(delivered.html).toContain("Yaw Boateng");
    expect(delivered.html).toContain("Handover PIN verified");
    expect(delivered.html).toContain("GMT");

    expect(delivered.text).toContain("CP-2026-0042");
    expect(delivered.text).toContain("GH¢105.00");
    expect(delivered.text).toContain("GH¢10.00");
    expect(delivered.text).toContain("GH¢115.00");
    expect(delivered.text).toContain("Paid (Cash confirmed)");
    expect(delivered.text).toContain("Yaw Boateng");
    expect(delivered.text).toContain("Handover PIN verified");
  });
});

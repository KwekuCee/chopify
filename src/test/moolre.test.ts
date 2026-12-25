import fs from "node:fs";
import path from "node:path";
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMoolreWebhookEvents } from "@/lib/moolre";
import * as moolreServer from "@/lib/moolre.server";
import {
  applyMoolrePaymentEvent,
  applyMoolreTransferEvent,
  chargeMoolreMobileMoneyStk,
  createMoolreCheckout,
  disburseMoolreMobileMoney,
  formatMoolreTransferError,
  getMoolrePayoutHealth,
  isMoolreAutoPayoutsEnabled,
  isValidMoolreSignature,
  verifyMoolreTransaction,
} from "@/lib/moolre.server";
import {
  createVendorMenuItem,
  getVendorPortalData,
  initiateDirectMomoStkCharge,
  notifyVendorAfterKorapayOrderPaid,
  placeConnectedOrderAndNotify,
  updatePartnerManagement,
  updateVendorPayoutMode,
} from "@/lib/ops.server";
import {
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  saveAccountOnboarding,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";

const envKeys = [
  "MOOLRE_API_URL",
  "MOOLRE_API_KEY",
  "MOOLRE_API_PUBKEY",
  "MOOLRE_API_USER",
  "MOOLRE_ACCOUNT_NUMBER",
  "MOOLRE_WEBHOOK_SECRET",
  "MOOLRE_SIGNING_SECRET",
  "MOOLRE_WEBHOOK_URL",
  "MOOLRE_PAYOUTS_ENABLED",
  "PUBLIC_APP_URL",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]])) as Record<
  (typeof envKeys)[number],
  string | undefined
>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const key of envKeys) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("Moolre payment integration", () => {
  it("initializes a hosted Moolre payment link (/embed/link) in GHS pesewas", async () => {
    process.env["MOOLRE_API_URL"] = "https://api.moolre.com";
    process.env["MOOLRE_API_KEY"] = "private-test-key";
    process.env["MOOLRE_API_PUBKEY"] = "public-test-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
    process.env["PUBLIC_APP_URL"] = "https://chopify.shop";
    process.env["SUPABASE_URL"] = "https://supabase.example";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service-role-test";

    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.moolre.com/embed/link") {
        return new Response(
          JSON.stringify({
            status: 1,
            code: "POS01",
            message: "Link generated",
            data: { authorization_url: "https://pay.moolre.com/checkout/test123" },
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createMoolreCheckout({
      accountId: "7b944dc0-93d6-4d59-9640-66f28f857712",
      amountPesewas: 1500,
      customerEmail: "courier@example.com",
      customerName: "Kofi Rider",
      purpose: "courier_bond",
      returnPath: "/courier",
    });

    const moolreCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === "https://api.moolre.com/embed/link",
    );
    expect(result.checkoutUrl).toBe("https://pay.moolre.com/checkout/test123");
    expect(moolreCall).toBeDefined();
    const headers = moolreCall?.[1]?.headers as Record<string, string>;
    expect(headers["X-API-USER"]).toBe("chopify_user");
    expect(headers["X-API-PUBKEY"]).toBe("public-test-key");
    expect(JSON.parse(String(moolreCall?.[1]?.body))).toMatchObject({
      type: 1,
      amount: "15.00",
      currency: "GHS",
      accountnumber: "1000000000001",
      callback: "https://chopify.shop/api/moolre/webhook",
      redirect: "https://chopify.shop/courier",
    });
  });

  it("handles Moolre direct MoMo STK TP14 OTP challenge and OTP continuation without duplicate intent", async () => {
    process.env["MOOLRE_API_KEY"] = "single-test-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
    process.env["PUBLIC_APP_URL"] = "https://chopify.shop";
    process.env["SUPABASE_URL"] = "https://supabase.example";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service-role-test";

    let paymentCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.moolre.com/open/transact/payment") {
        paymentCalls += 1;
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (!body["otpcode"]) {
          return new Response(
            JSON.stringify({
              status: 1,
              code: "TP14",
              message: "Verification code sent to 0241234567",
              data: { sessionid: "sess_999" },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: 1,
            code: "TR099",
            message: "Payment prompt sent to customer phone",
            data: { transactionid: "MOO-555", txstatus: 0 },
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const step1 = await chargeMoolreMobileMoneyStk({
      accountId: "7b944dc0-93d6-4d59-9640-66f28f857712",
      amountPesewas: 3500,
      customerEmail: "ama@example.com",
      customerName: "Ama Mensah",
      mobileNumberLocal: "+233 24 123 4567",
      channel: "MTN",
      purpose: "customer_order",
      orderId: "ord-1",
      returnPath: "/orders",
    });

    expect(step1.requiresOtp).toBe(true);
    expect(step1.status).toBe("otp_required");
    expect(step1.sessionId).toBe("sess_999");

    const step2 = await chargeMoolreMobileMoneyStk({
      accountId: "7b944dc0-93d6-4d59-9640-66f28f857712",
      amountPesewas: 3500,
      customerEmail: "ama@example.com",
      customerName: "Ama Mensah",
      mobileNumberLocal: "0241234567",
      channel: "MTN",
      purpose: "customer_order",
      orderId: "ord-1",
      returnPath: "/orders",
      otpCode: "123456",
      existingReference: step1.reference,
      ...(step1.sessionId ? { sessionId: step1.sessionId } : {}),
    });

    expect(step2.requiresOtp).toBe(false);
    expect(step2.status).toBe("processing");
    expect(step2.reference).toBe(step1.reference);
    expect(step2.providerReference).toBe("MOO-555");
    expect(paymentCalls).toBe(2);

    // Ensure chopgate_create_korapay_payment_intent was only called ONCE across both steps
    const intentCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes("chopgate_create_korapay_payment_intent"),
    );
    expect(intentCalls).toHaveLength(1);
  });

  it("verifies Moolre transaction status (/open/transact/status) and transfer disbursements", async () => {
    process.env["MOOLRE_API_KEY"] = "private-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";

    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url === "https://api.moolre.com/open/transact/status") {
        return new Response(
          JSON.stringify({
            status: 1,
            code: "SS01",
            data: {
              txstatus: 1,
              amount: "42.50",
              currency: "GHS",
              transactionid: "TX-4250",
              externalref: "CHOPREF1",
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://api.moolre.com/open/transact/transfer") {
        return new Response(
          JSON.stringify({
            status: 1,
            code: "TR01",
            data: { transactionid: "MOO-PAYOUT-1", txstatus: 0 },
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const status = await verifyMoolreTransaction("CHOPREF1");
    expect(status).toMatchObject({
      status: "success",
      amountPesewas: 4250,
      currency: "GHS",
      providerReference: "TX-4250",
    });

    const payout = await disburseMoolreMobileMoney({
      reference: "CHOPPAYOUT1",
      amountPesewas: 9200,
      mobileNumber: "+233 55 444 3333",
      network: "telecel",
      customerName: "Kitchen Owner",
      customerEmail: "kitchen@example.com",
      narration: "Chopify vendor settlement",
    });
    expect(payout).toEqual({
      ok: true,
      providerReference: "MOO-PAYOUT-1",
      status: "processing",
    });

    const transferCall = fetchMock.mock.calls.find(
      ([url]) => String(url) === "https://api.moolre.com/open/transact/transfer",
    );
    const transferBody = JSON.parse(String(transferCall?.[1]?.body)) as Record<string, unknown>;
    expect(transferBody).toMatchObject({
      type: 1,
      channel: "TELECEL",
      currency: "GHS",
      receiver: "0554443333",
      amount: "92.00",
      externalref: "CHOPPAYOUT1",
      reference: "Chopify vendor settlement",
      accountnumber: "1000000000001",
    });
    expect(transferBody).not.toHaveProperty("sendername");
    const transferHeaders = new Headers(transferCall?.[1]?.headers as HeadersInit | undefined);
    expect(transferHeaders.get("X-API-USER")).toBe("chopify_user");
    expect(transferHeaders.get("X-API-KEY")).toBe("private-key");
    expect(transferHeaders.get("Idempotency-Key")).toBeNull();
  });

  it("verifies signed Moolre webhooks and forwards normalized events to Supabase settlement RPCs", async () => {
    const secret = "moolre_signing_secret_live";
    process.env["MOOLRE_SIGNING_SECRET"] = secret;
    process.env["SUPABASE_URL"] = "https://supabase.example";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service-role-test";

    const payload = {
      status: 1,
      code: "P11",
      message: "Payout successful",
      data: {
        event: "payout.succeeded",
        currency: "GHS",
        hooks: [
          {
            status: 1,
            code: "SS01",
            message: "Transaction Successful",
            data: {
              transactionid: "10000001",
              externalref: "CHOPPAY77",
              amount: "25.00",
              fee: "0.50",
              currency: "GHS",
              receiver: "0240000001",
              txstatus: 1,
            },
          },
        ],
      },
    };
    const rawBody = JSON.stringify(payload);
    const nowSec = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", secret).update(`${nowSec}.${rawBody}`).digest("hex");
    expect(isValidMoolreSignature(rawBody, `t=${nowSec},v1=${v1}`)).toBe(true);

    const events = parseMoolreWebhookEvents(payload);
    expect(events).toHaveLength(1);

    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await applyMoolreTransferEvent(events[0]!);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      p_reference: "CHOPPAY77",
      p_provider_reference: "10000001",
      p_event: "transfer.success",
      p_fee_pesewas: 50,
    });

    await applyMoolrePaymentEvent({
      kind: "payment",
      status: "success",
      reference: "CHOPORD99",
      providerReference: "MOO-99",
      amountPesewas: 4500,
      feePesewas: 0,
      currency: "GHS",
      eventName: "payment.succeeded",
      message: "Paid",
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      p_reference: "CHOPORD99",
      p_provider_reference: "MOO-99",
      p_event: "charge.success",
      p_amount_pesewas: 4500,
      p_currency: "GHS",
    });
  });

  it("allows Moolre USSD STK payment on instant_momo orders and auto-transfers vendor net share to vendor MoMo", async () => {
    const authFile = path.resolve(process.cwd(), ".data", "chopify-auth.json");
    const opsFile = path.resolve(process.cwd(), ".data", "chopify-ops.json");
    const hadAuth = fs.existsSync(authFile);
    const hadOps = fs.existsSync(opsFile);
    const authBackup = hadAuth ? fs.readFileSync(authFile, "utf8") : null;
    const opsBackup = hadOps ? fs.readFileSync(opsFile, "utf8") : null;

    try {
      const suffix = String(Math.floor(1000000 + Math.random() * 8999999));
      const vPhone = `55${suffix}`;
      const cPhone = `54${suffix}`;
      const vendorLocalMomo = `0${vPhone}`;
      const customerLocalMomo = `0${cPhone}`;

      process.env["MNOTIFY_BMS_API_KEY"] = "mnotify_test_key";
      const smsMessages: string[] = [];
      const transferBodies: Array<Record<string, unknown>> = [];

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("mnotify.com/api/sms/quick")) {
          const body = JSON.parse(String(init?.body ?? "{}")) as { message?: string };
          if (body.message) smsMessages.push(body.message);
          return new Response(
            JSON.stringify({ status: "success", code: "2000", message: "Message sent" }),
            { status: 200 },
          );
        }
        if (url === "https://api.moolre.com/open/transact/payment") {
          return new Response(
            JSON.stringify({
              status: 1,
              code: "TR099",
              message: "USSD prompt sent",
              data: { transactionid: "MOO-STK-INST1", txstatus: 0 },
            }),
            { status: 200 },
          );
        }
        if (url === "https://api.moolre.com/open/transact/transfer") {
          transferBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
          return new Response(
            JSON.stringify({
              status: 1,
              code: "TR01",
              message: "Transfer initiated",
              data: { transactionid: "MOO-TRF-INST1", txstatus: 1 },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/rest/v1/rpc/")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes("/rest/v1/")) {
          return new Response(
            JSON.stringify({
              code: "PGRST205",
              message: "Could not find the table in schema cache",
            }),
            { status: 404 },
          );
        }
        return new Response(null, { status: 204 });
      });
      vi.stubGlobal("fetch", fetchMock);

      process.env["MOOLRE_API_URL"] = "https://api.moolre.com";
      process.env["MOOLRE_API_KEY"] = "private-live-key";
      process.env["MOOLRE_API_USER"] = "chopify_user";
      process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
      process.env["PUBLIC_APP_URL"] = "https://chopify.shop";
      delete process.env["SUPABASE_URL"];
      delete process.env["SUPABASE_SERVICE_ROLE_KEY"];

      await requestSmsOtp({ role: "vendor", fullName: `Instant Kitchen ${suffix}`, phone: vPhone });
      const vOtp = /\b(\d{6})\b/.exec(smsMessages[smsMessages.length - 1] ?? "")![1]!;
      const vendorSession = await verifySmsOtp({
        role: "vendor",
        fullName: `Instant Kitchen ${suffix}`,
        phone: vPhone,
        code: vOtp,
      });
      await saveAccountOnboarding(vendorSession.token, {
        email: `instant.vendor.${suffix}@example.com`,
        newPassword: "VendorPassword!12",
        vendorProfile: {
          shopName: `Instant Kitchen ${suffix}`,
          shopDescription: "Fresh office meals",
          cuisine: "Ghanaian",
          momoNumber: vendorLocalMomo,
          momoAccountName: `Instant Kitchen ${suffix}`,
          menuMode: "daily",
          dailyCapacity: 40,
          openingHours: "08:00 - 15:00",
          ghanaCardId: "GHA-112233445-6",
          hygieneCertNumber: "FDA-2026-01",
          hygieneCertExpiry: "2028-01-01",
          shopAddress: "Osu, Accra",
          shopPlaceId: `place-${suffix}`,
          shopLat: 5.556,
          shopLng: -0.18,
          priceParityDeclared: true,
        },
      });

      await requestSmsOtp({ role: "customer", fullName: `Buyer ${suffix}`, phone: cPhone });
      const cOtp = /\b(\d{6})\b/.exec(smsMessages[smsMessages.length - 1] ?? "")![1]!;
      const customerSession = await verifySmsOtp({
        role: "customer",
        fullName: `Buyer ${suffix}`,
        phone: cPhone,
        code: cOtp,
      });

      const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
      const decodeB32 = (s: string) => {
        let bits = 0;
        let val = 0;
        const out: number[] = [];
        for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
          val = (val << 5) | BASE32.indexOf(ch);
          bits += 5;
          if (bits >= 8) {
            out.push((val >>> (bits - 8)) & 0xff);
            bits -= 8;
          }
        }
        return Buffer.from(out);
      };
      const totpCode = (secret: string) => {
        const counter = Math.floor(Date.now() / 1000 / 30);
        const buf = Buffer.alloc(8);
        buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
        buf.writeUInt32BE(counter >>> 0, 4);
        const h = createHmac("sha1", decodeB32(secret)).update(buf).digest();
        const off = h[h.length - 1]! & 0x0f;
        const bin =
          ((h[off]! & 0x7f) << 24) |
          ((h[off + 1]! & 0xff) << 16) |
          ((h[off + 2]! & 0xff) << 8) |
          (h[off + 3]! & 0xff);
        return String(bin % 1_000_000).padStart(6, "0");
      };
      process.env["ADMIN_PASSCODE"] = "MoolreTestAdmin!99";
      const initTotp = await getAdminTotpStatus();
      const totpStatus = initTotp.enrolled
        ? await resetAdminTotpWithPasscode({ username: "admin", passcode: "MoolreTestAdmin!99" })
        : initTotp;
      const adminSession = await verifyAdminTotpLogin({
        username: "admin",
        code: totpCode(totpStatus.setup!.manualKey),
      });
      await updatePartnerManagement(adminSession.token, {
        partnerId: vendorSession.account!.id,
        partnerKind: "vendor",
        status: "active",
      });

      await updateVendorPayoutMode(vendorSession.token, {
        vendorId: vendorSession.account!.id,
        payoutMode: "instant_momo",
        momoNetwork: "mtn",
      });
      const dish = await createVendorMenuItem(vendorSession.token, {
        vendorId: vendorSession.account!.id,
        name: `Jollof Express ${suffix}`,
        pricePesewas: 5000,
      });

      // Order 1: instant_momo with auto-payouts disabled -> immediately available in wallet (not held until tomorrow)
      const orderNoAuto = await placeConnectedOrderAndNotify(customerSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "momo",
        paymentProvider: "manual_momo",
        notes: "",
        deliveryType: "handover_point",
      });
      expect(orderNoAuto.order.paymentProvider).toBe("manual_momo");

      await notifyVendorAfterKorapayOrderPaid(orderNoAuto.order.id, `MOO-INST-UNLOCK-${suffix}`);
      const portalAfterUnlock = await getVendorPortalData(vendorSession.token);
      expect(portalAfterUnlock.walletSummary?.pendingPesewas).toBe(0);
      expect(portalAfterUnlock.walletSummary?.availablePesewas).toBe(4600);
      expect(portalAfterUnlock.walletSummary?.totalCommissionRetainedPesewas).toBe(400);

      // Order 2: instant_momo with auto-payouts enabled -> auto-transfers vendor net share (92% = GH¢46.00) to vendorLocalMomo
      const orderWithAuto = await placeConnectedOrderAndNotify(customerSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "momo",
        paymentProvider: "manual_momo",
        notes: "",
        deliveryType: "handover_point",
      });
      vi.spyOn(moolreServer, "isMoolreAutoPayoutsEnabled").mockReturnValue(true);

      const notified = await notifyVendorAfterKorapayOrderPaid(
        orderWithAuto.order.id,
        `MOO-INST-AUTO-${suffix}`,
      );
      expect(notified.notified).toBe(true);
      expect(transferBodies).toHaveLength(1);
      expect(transferBodies[0]).toMatchObject({
        type: 1,
        channel: "MTN",
        receiver: vendorLocalMomo,
        amount: "46.00",
        currency: "GHS",
      });
      expect(transferBodies[0]).not.toHaveProperty("sendername");

      const vendorPortal = await getVendorPortalData(vendorSession.token);
      const instantPayout = (vendorPortal.payouts ?? []).find((p) =>
        p.reference.startsWith("VINST"),
      );
      expect(instantPayout).toBeDefined();
      expect(instantPayout?.destinationMomoNumber).toBe(vendorLocalMomo);
      expect(instantPayout?.amountPesewas).toBe(4600);
      expect(instantPayout?.status).toBe("paid");

      // Also verify initiateDirectMomoStkCharge allows instant_momo orders (doesn't reject manual_momo)
      const order3 = await placeConnectedOrderAndNotify(customerSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "momo",
        paymentProvider: "manual_momo",
        notes: "",
        deliveryType: "handover_point",
      });
      vi.spyOn(moolreServer, "isMoolreConfigured").mockReturnValue(true);
      vi.spyOn(moolreServer, "chargeMoolreMobileMoneyStk").mockResolvedValue({
        reference: `CHOPINST${suffix}`,
        providerReference: "MOO-STK-3",
        status: "processing",
        requiresOtp: false,
        message: "USSD prompt sent",
      });
      const stk = await initiateDirectMomoStkCharge(customerSession.token, {
        purpose: "customer_order",
        targetId: order3.order.id,
        customerName: `Buyer ${suffix}`,
        momoPhone: customerLocalMomo,
        momoNetwork: "mtn",
      });
      expect(stk.status).toBe("processing");
      expect(stk.amountPesewas).toBe(5000);

      // Verify checkKorapayOrderPaymentStatus confirms payment when customer returns to Track,
      // disburses net share straight to vendor MoMo, and stays idempotent when vendor checks too.
      const { checkKorapayOrderPaymentStatus, getMyConnectedOrders } =
        await import("@/lib/ops.server");
      vi.spyOn(moolreServer, "verifyMoolreTransaction").mockResolvedValue({
        status: "success",
        amountPesewas: 5000,
        currency: "GHS",
        providerReference: "MOO-CONF-3",
        rawData: { txstatus: 1 },
      });
      vi.spyOn(moolreServer, "applyMoolrePaymentEvent").mockRejectedValue(
        new Error("Order food total does not match KoraPay payment intent"),
      );

      const customerCheck = await checkKorapayOrderPaymentStatus(customerSession.token, {
        orderId: order3.order.id,
        reference: `CHOPINST${suffix}`,
      });
      expect(customerCheck.settled).toBe(true);
      expect(customerCheck.message).toContain(vendorLocalMomo);
      expect(transferBodies).toHaveLength(2);
      expect(transferBodies[1]).toMatchObject({
        channel: "MTN",
        receiver: vendorLocalMomo,
        amount: "46.00",
        currency: "GHS",
      });

      const customerOrdersAfter = await getMyConnectedOrders(customerSession.token);
      const confirmedOrder3 = customerOrdersAfter.find((o) => o.id === order3.order.id);
      expect(confirmedOrder3?.momoConfirmed).toBe(true);
      expect(confirmedOrder3?.status).toBe("placed");
      expect(confirmedOrder3?.vendorPayoutStatus).toBe("paid");
      expect(confirmedOrder3?.vendorPayoutDestination).toBe(vendorLocalMomo);

      // Second check by vendor must be allowed and MUST NOT double-disburse!
      const vendorCheck = await checkKorapayOrderPaymentStatus(vendorSession.token, {
        orderId: order3.order.id,
        reference: `CHOPINST${suffix}`,
      });
      expect(vendorCheck.settled).toBe(true);
      expect(transferBodies).toHaveLength(2);
    } finally {
      delete process.env["MNOTIFY_BMS_API_KEY"];
      delete process.env["ADMIN_PASSCODE"];
      if (hadAuth && authBackup !== null) fs.writeFileSync(authFile, authBackup, "utf8");
      else if (fs.existsSync(authFile)) fs.unlinkSync(authFile);
      if (hadOps && opsBackup !== null) fs.writeFileSync(opsFile, opsBackup, "utf8");
      else if (fs.existsSync(opsFile)) fs.unlinkSync(opsFile);
    }
  });

  it("defaults auto-payouts to enabled when MOOLRE_API_KEY is configured unless explicitly disabled", () => {
    process.env["SUPABASE_URL"] = "https://example.supabase.co";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "test-service-role-key";
    process.env["MOOLRE_API_USER"] = "chopify";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "10885307603728";
    process.env["MOOLRE_API_PUBKEY"] = "test-pub-key";
    process.env["MOOLRE_API_KEY"] = "test-priv-key";
    delete process.env["MOOLRE_PAYOUTS_ENABLED"];

    expect(isMoolreAutoPayoutsEnabled()).toBe(true);
    process.env["MOOLRE_PAYOUTS_ENABLED"] = "false";
    expect(isMoolreAutoPayoutsEnabled()).toBe(false);
    process.env["MOOLRE_PAYOUTS_ENABLED"] = "true";
    expect(isMoolreAutoPayoutsEnabled()).toBe(true);
  });

  it("automatically triggers the 3rd Moolre USSD prompt request when OTP verification returns TP17", async () => {
    process.env["MOOLRE_API_PUBKEY"] = "pub-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
    process.env["SUPABASE_URL"] = "https://example.supabase.co";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "test-service-role-key";

    const paymentRequests: Array<{ body: Record<string, unknown>; idempotencyKey: string | null }> =
      [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/rest/v1/rpc/chopgate_create_korapay_payment_intent")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url === "https://api.moolre.com/open/transact/payment") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        const headers = new Headers(init?.headers);
        paymentRequests.push({ body, idempotencyKey: headers.get("Idempotency-Key") });
        // Call 1: no otpcode -> TP14 (SMS OTP required)
        if (paymentRequests.length === 1) {
          return new Response(
            JSON.stringify({
              status: 1,
              code: "TP14",
              message: "Verification Required. Enter OTP sent via SMS.",
              data: { sessionid: "sess_tp17" },
            }),
            { status: 200 },
          );
        }
        // Call 2: with otpcode -> TP17 (Phone verified ONLY — USSD prompt NOT sent yet!)
        if (paymentRequests.length === 2) {
          expect(body["otpcode"]).toBe("654321");
          return new Response(
            JSON.stringify({
              status: 1,
              code: "TP17",
              message: "Phone no. Verification Successful.",
              data: { sessionid: "sess_tp17" },
            }),
            { status: 200 },
          );
        }
        // Call 3: automatic follow-up WITHOUT otpcode -> TR099 (Actual USSD prompt dispatched!)
        expect(body["otpcode"]).toBeUndefined();
        expect(body["sessionid"]).toBe("sess_tp17");
        return new Response(
          JSON.stringify({
            status: 1,
            code: "TR099",
            message: "Payment initiated. Kindly complete the prompt on your phone.",
            data: { transactionid: "MOO-USSD-99", txstatus: 0 },
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const step1 = await chargeMoolreMobileMoneyStk({
      accountId: "7b944dc0-93d6-4d59-9640-66f28f857712",
      amountPesewas: 100,
      customerEmail: "steve@example.com",
      customerName: "Steve",
      mobileNumberLocal: "0208858011",
      channel: "TELECEL",
      purpose: "customer_order",
      orderId: "ord-ussd-1",
      returnPath: "/orders",
    });
    expect(step1.requiresOtp).toBe(true);
    expect(step1.sessionId).toBe("sess_tp17");

    const step2And3 = await chargeMoolreMobileMoneyStk({
      accountId: "7b944dc0-93d6-4d59-9640-66f28f857712",
      amountPesewas: 100,
      customerEmail: "steve@example.com",
      customerName: "Steve",
      mobileNumberLocal: "0208858011",
      channel: "TELECEL",
      purpose: "customer_order",
      orderId: "ord-ussd-1",
      returnPath: "/orders",
      otpCode: "654321",
      existingReference: step1.reference,
      ...(step1.sessionId ? { sessionId: step1.sessionId } : {}),
    });

    expect(paymentRequests).toHaveLength(3);
    expect(paymentRequests[0]?.idempotencyKey).toBe(`${step1.reference}-init`);
    expect(paymentRequests[1]?.idempotencyKey).toBe(`${step1.reference}-otp`);
    expect(paymentRequests[2]?.idempotencyKey).toBe(step1.reference);
    expect(paymentRequests[2]?.body["otpcode"]).toBeUndefined();
    expect(step2And3.requiresOtp).toBe(false);
    expect(step2And3.status).toBe("processing");
    expect(step2And3.providerReference).toBe("MOO-USSD-99");
    expect(step2And3.message).toContain("complete the prompt on your phone");
  });

  it("hides unpaid Moolre orders from vendor dashboard until verified across references and keeps Instant MoMo orders visible for vendor approval", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dataDir = path.join(process.cwd(), ".chopgate-data");
    const authFile = path.join(dataDir, "auth-db.json");
    const opsFile = path.join(dataDir, "ops-db.json");
    const hadAuth = fs.existsSync(authFile);
    const hadOps = fs.existsSync(opsFile);
    const authBackup = hadAuth ? fs.readFileSync(authFile, "utf8") : null;
    const opsBackup = hadOps ? fs.readFileSync(opsFile, "utf8") : null;

    process.env["MNOTIFY_BMS_API_KEY"] = "test-sms-key";
    process.env["ADMIN_PASSCODE"] = "MoolreHideAdmin!99";
    process.env["MOOLRE_API_KEY"] = "test-priv-key";
    process.env["MOOLRE_API_PUBKEY"] = "test-pub-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
    process.env["MOOLRE_PAYOUTS_ENABLED"] = "false";

    const smsMessages: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("mnotify")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as { message?: string };
          if (parsed.message) smsMessages.push(parsed.message);
          return new Response(JSON.stringify({ status: "success", code: "2000" }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    try {
      const moolreServer = await import("@/lib/moolre.server");
      const {
        getAdminTotpStatus,
        requestSmsOtp,
        resetAdminTotpWithPasscode,
        saveAccountOnboarding,
        verifyAdminTotpLogin,
        verifySmsOtp,
      } = await import("@/lib/auth.server");
      const {
        beginCustomerOrderKorapay,
        checkKorapayOrderPaymentStatus,
        createVendorMenuItem,
        getVendorPortalData,
        initiateDirectMomoStkCharge,
        placeConnectedOrderAndNotify,
        updatePartnerManagement,
        updateVendorConnectedOrder,
        updateVendorPayoutMode,
      } = await import("@/lib/ops.server");

      const suffix = String(Date.now()).slice(-6);
      const vPhone = `+233553${suffix}`;
      const cPhone = `+233203${suffix}`;

      await requestSmsOtp({ role: "vendor", fullName: `HideTest Vendor ${suffix}`, phone: vPhone });
      const vOtp = /\b(\d{6})\b/.exec(smsMessages[smsMessages.length - 1] ?? "")![1]!;
      const vendorSession = await verifySmsOtp({
        role: "vendor",
        fullName: `HideTest Vendor ${suffix}`,
        phone: vPhone,
        code: vOtp,
      });
      await saveAccountOnboarding(vendorSession.token, {
        email: `hide.vendor.${suffix}@example.com`,
        newPassword: "VendorPassword!12",
        vendorProfile: {
          shopName: `HideTest Kitchen ${suffix}`,
          shopDescription: "Fresh office meals",
          cuisine: "Rice & Grill",
          momoNumber: `0553${suffix}`,
          momoAccountName: `HideTest Kitchen ${suffix}`,
          menuMode: "daily",
          dailyCapacity: 40,
          openingHours: "08:00 - 15:00",
          ghanaCardId: "GHA-112233445-6",
          hygieneCertNumber: "FDA-2026-01",
          hygieneCertExpiry: "2028-01-01",
          shopAddress: "Osu, Accra",
          shopPlaceId: `place-hide-${suffix}`,
          shopLat: 5.556,
          shopLng: -0.18,
          priceParityDeclared: true,
        },
      });

      await requestSmsOtp({
        role: "customer",
        fullName: `HideTest Buyer ${suffix}`,
        phone: cPhone,
      });
      const cOtp = /\b(\d{6})\b/.exec(smsMessages[smsMessages.length - 1] ?? "")![1]!;
      const customerSession = await verifySmsOtp({
        role: "customer",
        fullName: `HideTest Buyer ${suffix}`,
        phone: cPhone,
        code: cOtp,
      });

      const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
      const decodeB32 = (s: string) => {
        let bits = 0;
        let val = 0;
        const out: number[] = [];
        for (const ch of s.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
          val = (val << 5) | BASE32.indexOf(ch);
          bits += 5;
          if (bits >= 8) {
            out.push((val >>> (bits - 8)) & 0xff);
            bits -= 8;
          }
        }
        return Buffer.from(out);
      };
      const totpCode = (secret: string) => {
        const counter = Math.floor(Date.now() / 1000 / 30);
        const buf = Buffer.alloc(8);
        buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
        buf.writeUInt32BE(counter >>> 0, 4);
        const h = createHmac("sha1", decodeB32(secret)).update(buf).digest();
        const off = h[h.length - 1]! & 0x0f;
        const bin =
          ((h[off]! & 0x7f) << 24) |
          ((h[off + 1]! & 0xff) << 16) |
          ((h[off + 2]! & 0xff) << 8) |
          (h[off + 3]! & 0xff);
        return String(bin % 1_000_000).padStart(6, "0");
      };
      const initTotp = await getAdminTotpStatus();
      const totpStatus = initTotp.enrolled
        ? await resetAdminTotpWithPasscode({ username: "admin", passcode: "MoolreHideAdmin!99" })
        : initTotp;
      const adminSession = await verifyAdminTotpLogin({
        username: "admin",
        code: totpCode(totpStatus.setup!.manualKey),
      });
      await updatePartnerManagement(adminSession.token, {
        partnerId: vendorSession.account!.id,
        partnerKind: "vendor",
        status: "active",
      });

      const dish = await createVendorMenuItem(vendorSession.token, {
        vendorId: vendorSession.account!.id,
        name: `Test Plate ${suffix}`,
        pricePesewas: 100,
      });

      // 1. Vendor is on Moolre payment mode (korapay_next_day)
      await updateVendorPayoutMode(vendorSession.token, {
        vendorId: vendorSession.account!.id,
        payoutMode: "korapay_next_day",
      });

      const moolreOrder = await placeConnectedOrderAndNotify(customerSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "momo",
        paymentProvider: "korapay",
        notes: "",
        deliveryType: "handover_point",
      });
      expect(moolreOrder.order.paymentProvider).toBe("korapay");
      expect(moolreOrder.order.momoConfirmed).toBe(false);

      // Unpaid Moolre order MUST NOT appear on the vendor dashboard!
      vi.spyOn(moolreServer, "isMoolreConfigured").mockReturnValue(true);
      const verifySpy = vi.spyOn(moolreServer, "verifyMoolreTransaction").mockResolvedValue({
        status: "pending",
        amountPesewas: 0,
        currency: "GHS",
        providerReference: "",
        rawData: null,
      });
      const portalWhileUnpaid = await getVendorPortalData(vendorSession.token);
      expect(portalWhileUnpaid.orders.some((o) => o.id === moolreOrder.order.id)).toBe(false);

      // Customer first tries STK (REF-STK), then opens Moolre hosted checkout (REF-HOSTED),
      // and pays on REF-HOSTED where Moolre reports net value 0.98 (2 pesewas gateway fee).
      vi.spyOn(moolreServer, "chargeMoolreMobileMoneyStk").mockResolvedValue({
        reference: `REF-STK-${suffix}`,
        providerReference: "STK-1",
        status: "processing",
        requiresOtp: false,
        message: "Prompt sent",
      });
      await initiateDirectMomoStkCharge(customerSession.token, {
        purpose: "customer_order",
        targetId: moolreOrder.order.id,
        customerName: `HideTest Buyer ${suffix}`,
        momoPhone: `0203${suffix}`,
        momoNetwork: "telecel",
      });
      vi.spyOn(moolreServer, "createMoolreCheckout").mockResolvedValue({
        reference: `REF-HOSTED-${suffix}`,
        checkoutUrl: "https://pay.moolre.com/checkout/test",
      });
      await beginCustomerOrderKorapay(customerSession.token, {
        orderId: moolreOrder.order.id,
        customerEmail: `hide-buyer-${suffix}@example.com`,
      });

      verifySpy.mockImplementation(async (ref) => {
        if (ref === `REF-HOSTED-${suffix}`) {
          return {
            status: "success",
            amountPesewas: 98, // 2% fee delta on GH¢1.00
            currency: "GHS",
            providerReference: "MOO-HOSTED-OK",
            rawData: { txstatus: 1, value: "0.98" },
          };
        }
        return {
          status: "not_found",
          amountPesewas: 0,
          currency: "GHS",
          providerReference: ref,
          rawData: null,
        };
      });
      vi.spyOn(moolreServer, "applyMoolrePaymentEvent").mockResolvedValue({
        ok: false,
        reason: "amount_mismatch",
      });

      // Even if client passes the OLD STK ref, checkKorapayOrderPaymentStatus checks ALL order refs!
      const checkRes = await checkKorapayOrderPaymentStatus(customerSession.token, {
        orderId: moolreOrder.order.id,
        reference: `REF-STK-${suffix}`,
      });
      expect(checkRes.settled).toBe(true);
      expect(checkRes.reference).toBe(`REF-HOSTED-${suffix}`);

      // Once paid and confirmed, the Moolre order MUST now appear on the vendor dashboard!
      const portalAfterPaid = await getVendorPortalData(vendorSession.token);
      const visiblePaid = portalAfterPaid.orders.find((o) => o.id === moolreOrder.order.id);
      expect(visiblePaid).toBeDefined();
      expect(visiblePaid?.momoConfirmed).toBe(true);
      expect(visiblePaid?.status).toBe("placed");

      // 2. Vendor switches to Instant MoMo (vendor approves payment manually)
      await updateVendorPayoutMode(vendorSession.token, {
        vendorId: vendorSession.account!.id,
        payoutMode: "instant_momo",
      });
      const instantOrder = await placeConnectedOrderAndNotify(customerSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "momo",
        paymentProvider: "manual_momo",
        notes: "",
        deliveryType: "handover_point",
      });
      expect(instantOrder.order.paymentProvider).toBe("manual_momo");
      expect(instantOrder.order.momoConfirmed).toBe(false);

      // Instant MoMo order MUST appear right away on vendor dashboard so vendor can approve payment!
      const portalInstant = await getVendorPortalData(vendorSession.token);
      expect(portalInstant.orders.some((o) => o.id === instantOrder.order.id)).toBe(true);

      // Vendor approves payment received themselves -> flips to momoConfirmed & placed!
      const confirmedByVendor = await updateVendorConnectedOrder(vendorSession.token, {
        orderId: instantOrder.order.id,
        momoConfirmed: true,
      });
      expect(confirmedByVendor.momoConfirmed).toBe(true);
      expect(confirmedByVendor.status).toBe("placed");
    } finally {
      delete process.env["MNOTIFY_BMS_API_KEY"];
      delete process.env["ADMIN_PASSCODE"];
      if (hadAuth && authBackup !== null) fs.writeFileSync(authFile, authBackup, "utf8");
      else if (fs.existsSync(authFile)) fs.unlinkSync(authFile);
      if (hadOps && opsBackup !== null) fs.writeFileSync(opsFile, opsBackup, "utf8");
      else if (fs.existsSync(opsFile)) fs.unlinkSync(opsFile);
    }
  });

  it("classifies HTTP 200 rejections, txstatus=2 failures, pending codes, and network errors accurately", async () => {
    process.env["MOOLRE_API_KEY"] = "private-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";

    const baseInput = {
      reference: "CHOPPAYERRTEST1",
      amountPesewas: 9200,
      mobileNumber: "0550160237",
      network: "mtn" as const,
      customerName: "Vendor",
      customerEmail: "vendor@example.com",
      narration: "Chopify payout",
    };

    // 1. HTTP 200 with status=0 ("Insufficient balance") -> permanentFailure=true
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ status: 0, code: "TR10", message: "Insufficient wallet balance" }),
            {
              status: 200,
            },
          ),
      ),
    );
    const rejected = await disburseMoolreMobileMoney(baseInput);
    expect(rejected).toEqual({
      ok: false,
      permanentFailure: true,
      message: "Insufficient wallet balance",
    });

    // 2. HTTP 200 with status=1 and data.txstatus=2 -> permanentFailure=true
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              status: 1,
              code: "OBGH02",
              message: "Beneficiary wallet inactive",
              data: { txstatus: 2 },
            }),
            { status: 200 },
          ),
      ),
    );
    const txFailed = await disburseMoolreMobileMoney(baseInput);
    expect(txFailed).toEqual({
      ok: false,
      permanentFailure: true,
      message: "Beneficiary wallet inactive",
    });

    // 3. HTTP 200 with status=0 and pending code TR01 -> permanentFailure=false
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ status: 0, code: "TR01", message: "Transfer pending confirmation" }),
            {
              status: 200,
            },
          ),
      ),
    );
    const pendingRes = await disburseMoolreMobileMoney(baseInput);
    expect(pendingRes).toEqual({
      ok: false,
      permanentFailure: false,
      message: "Transfer pending confirmation",
    });

    // 4. Network throw -> permanentFailure=false (never crashes caller)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("socket hang up");
      }),
    );
    const netErr = await disburseMoolreMobileMoney(baseInput);
    expect(netErr.ok).toBe(false);
    if (!netErr.ok) {
      expect(netErr.permanentFailure).toBe(false);
      expect(netErr.message).toContain("socket hang up");
    }

    // 5. HTTP 200 with status=1 and txstatus=1 -> ok=true, status="success"
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              status: 1,
              code: "OBGH01",
              data: { txstatus: 1, transactionid: 987654 },
            }),
            { status: 200 },
          ),
      ),
    );
    const okRes = await disburseMoolreMobileMoney(baseInput);
    expect(okRes).toEqual({
      ok: true,
      providerReference: "987654",
      status: "success",
    });
  });

  it("reports non-secret payout health diagnostics and explains AIN01/AIN04/AIN05 auth errors", () => {
    process.env["MOOLRE_API_KEY"] = ' "same-key-val" ';
    process.env["MOOLRE_API_PUBKEY"] = "'same-key-val'";
    delete process.env["MOOLRE_API_USER"];
    delete process.env["MOOLRE_ACCOUNT_NUMBER"];

    const badHealth = getMoolrePayoutHealth();
    expect(badHealth.keyMatchesPubkey).toBe(true);
    expect(badHealth.hasApiUser).toBe(false);
    expect(badHealth.hasAccountNumber).toBe(false);
    expect(badHealth.issues.some((i) => i.includes("MOOLRE_API_KEY is identical"))).toBe(true);
    expect(badHealth.issues.some((i) => i.includes("MOOLRE_API_USER is missing"))).toBe(true);
    expect(badHealth.issues.some((i) => i.includes("MOOLRE_ACCOUNT_NUMBER is missing"))).toBe(true);

    const ain01 = formatMoolreTransferError("AIN01", "Failed authentication", 200);
    expect(ain01).toContain("AIN01");
    expect(ain01).toContain("MOOLRE_API_KEY currently matches MOOLRE_API_PUBKEY");
    expect(ain01).not.toContain("same-key-val");

    const ain04 = formatMoolreTransferError("AIN04", "API Access not activated", 200);
    expect(ain04).toContain("AIN04");
    expect(ain04).toContain("enable API Access");

    const ain05 = formatMoolreTransferError("AIN05", "Rejected for wallet", 200);
    expect(ain05).toContain("AIN05");
    expect(ain05).toContain("MOOLRE_ACCOUNT_NUMBER");

    process.env["MOOLRE_API_KEY"] = "private-distinct-key";
    process.env["MOOLRE_API_PUBKEY"] = "public-distinct-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
    const goodHealth = getMoolrePayoutHealth();
    expect(goodHealth.keyMatchesPubkey).toBe(false);
    expect(goodHealth.issues).toEqual([]);
  });

  it("treats OBGH01 as success without txstatus, strips narration punctuation, and requires MOOLRE_ACCOUNT_NUMBER", async () => {
    process.env["MOOLRE_API_KEY"] = "private-key";
    process.env["MOOLRE_API_USER"] = "chopify_user";
    delete process.env["MOOLRE_ACCOUNT_NUMBER"];

    const missingAcct = await disburseMoolreMobileMoney({
      reference: "CHOPPAYNOACCT1",
      amountPesewas: 500,
      mobileNumber: "0550160237",
      network: "mtn",
      customerName: "Vendor",
      customerEmail: "vendor@example.com",
      narration: "Chopify daily payout (Shop Name)",
    });
    expect(missingAcct.ok).toBe(false);
    if (!missingAcct.ok) {
      expect(missingAcct.permanentFailure).toBe(true);
      expect(missingAcct.message).toContain("MOOLRE_ACCOUNT_NUMBER");
    }

    process.env["MOOLRE_ACCOUNT_NUMBER"] = "1000000000001";
    let sentBody: Record<string, unknown> = {};
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            status: 1,
            code: "OBGH01",
            message: "Transfer processed successfully",
            data: { transactionid: "778899" },
          }),
          { status: 200 },
        );
      }),
    );

    const res = await disburseMoolreMobileMoney({
      reference: "CHOPPAYOBGH01",
      amountPesewas: 100,
      mobileNumber: "0550160237",
      network: "mtn",
      customerName: "Vendor",
      customerEmail: "vendor@example.com",
      narration: "Chopify daily payout (Shop Name)",
    });
    expect(res).toEqual({ ok: true, providerReference: "778899", status: "success" });
    expect(sentBody["reference"]).toBe("Chopify daily payout Shop Name");
    expect(sentBody["accountnumber"]).toBe("1000000000001");
  });
});

import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMoolreWebhookEvents } from "@/lib/moolre";
import {
  applyMoolrePaymentEvent,
  applyMoolreTransferEvent,
  chargeMoolreMobileMoneyStk,
  createMoolreCheckout,
  disburseMoolreMobileMoney,
  isValidMoolreSignature,
  verifyMoolreTransaction,
} from "@/lib/moolre.server";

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
    expect(JSON.parse(String(transferCall?.[1]?.body))).toMatchObject({
      type: 1,
      channel: "TELECEL",
      receiver: "0554443333",
      amount: "92.00",
      externalref: "CHOPPAYOUT1",
      sendername: "Chopify",
    });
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
});

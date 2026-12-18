import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyKorapayWebhook,
  createKorapayCheckout,
  isValidKorapaySignature,
} from "@/lib/korapay.server";

const envKeys = [
  "KORAPAY_SECRET_KEY",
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

describe("KoraPay payment integration", () => {
  it("initializes a server-side GHS checkout in pesewas", async () => {
    process.env["KORAPAY_SECRET_KEY"] = "test-secret";
    process.env["PUBLIC_APP_URL"] = "https://chopgate.example";
    process.env["SUPABASE_URL"] = "https://supabase.example";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service-role-test";

    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://api.korapay.com/")) {
        return new Response(
          JSON.stringify({
            status: "true",
            data: { checkout_url: "https://checkout.korapay.com/pay/test" },
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await createKorapayCheckout({
      accountId: "7b944dc0-93d6-4d59-9640-66f28f857712",
      amountPesewas: 150,
      customerEmail: "vendor@example.com",
      customerName: "Vendor",
      purpose: "courier_bond",
      returnPath: "/courier",
    });

    const checkoutRequest = fetchMock.mock.calls.find(([url]) =>
      String(url).startsWith("https://api.korapay.com/"),
    );
    expect(result.checkoutUrl).toBe("https://checkout.korapay.com/pay/test");
    expect(checkoutRequest).toBeDefined();
    expect(JSON.parse(String(checkoutRequest?.[1]?.body))).toMatchObject({
      amount: 1.5,
      currency: "GHS",
      notification_url: "https://chopgate.example/api/korapay/webhook",
    });
  });

  it("verifies the data-only signature and converts webhook GHS to pesewas", async () => {
    const secret = "test-secret";
    process.env["KORAPAY_SECRET_KEY"] = secret;
    process.env["SUPABASE_URL"] = "https://supabase.example";
    process.env["SUPABASE_SERVICE_ROLE_KEY"] = "service-role-test";

    const data = {
      reference: "CHOPTESTREFERENCE",
      payment_reference: "CHOPTESTREFERENCE",
      transaction_reference: "KPY-TEST",
      amount: 1.5,
      currency: "GHS",
      status: "success",
    };
    const signature = createHmac("sha256", secret).update(JSON.stringify(data)).digest("hex");
    expect(isValidKorapaySignature(data, signature)).toBe(true);
    expect(isValidKorapaySignature({ ...data, amount: 15 }, signature)).toBe(false);

    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await applyKorapayWebhook({ event: "charge.success", data });

    const rpcRequest = fetchMock.mock.calls[0];
    expect(rpcRequest).toBeDefined();
    expect(JSON.parse(String(rpcRequest?.[1]?.body))).toMatchObject({
      p_reference: "CHOPTESTREFERENCE",
      p_provider_reference: "KPY-TEST",
      p_amount_pesewas: 150,
      p_currency: "GHS",
    });
  });
});

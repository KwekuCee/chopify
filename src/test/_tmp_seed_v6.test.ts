import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { it, vi } from "vitest";
import {
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  saveAccountOnboarding,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";
import {
  createVendorMenuItem,
  notifyVendorAfterKorapayOrderPaid,
  placeConnectedOrderAndNotify,
  updatePartnerManagement,
  updateVendorPayoutMode,
} from "@/lib/ops.server";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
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
function totp(secretBase32: string): string {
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

it("seeds v6 fixture", async () => {
  process.env["MNOTIFY_BMS_API_KEY"] = "seed_key";
  process.env["RESEND_API_KEY"] = "re_seed_key";
  process.env["ADMIN_PASSCODE"] = "SeedAdmin!99";

  const sms: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("mnotify")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { message?: string };
        sms.push(body.message ?? "");
      }
      return { ok: true, status: 200, text: async () => "{}" };
    }),
  );

  const initial = await getAdminTotpStatus();
  const status = initial.enrolled
    ? await resetAdminTotpWithPasscode({ username: "admin", passcode: "SeedAdmin!99" })
    : initial;
  const admin = await verifyAdminTotpLogin({
    username: "admin",
    code: totp(status.setup!.manualKey),
  });

  // Vendor A: KoraPay next-day (10%)
  await requestSmsOtp({ role: "vendor", fullName: "Ama Mensah", phone: "551100111" });
  const otpA = /\b(\d{6})\b/.exec(sms[sms.length - 1]!)![1]!;
  const vendorA = await verifySmsOtp({
    role: "vendor",
    fullName: "Ama Mensah",
    phone: "551100111",
    code: otpA,
  });
  await saveAccountOnboarding(vendorA.token, {
    email: "ama.kora@example.com",
    newPassword: "VendorPassword!12",
    vendorProfile: {
      shopName: "Ama Kora Kitchen",
      shopDescription: "Signature office platters settled via KoraPay.",
      cuisine: "Ghanaian",
      momoNumber: "0551100111",
      momoAccountName: "Ama Mensah Kitchen",
      momoNetwork: "mtn",
      payoutMode: "korapay_next_day",
      menuMode: "daily",
      dailyCapacity: 50,
      openingHours: "08:00 - 15:00",
      ghanaCardId: "GHA-111111111-1",
      hygieneCertNumber: "FDA-2026-10",
      hygieneCertExpiry: "2028-01-01",
      shopAddress: "Osu Oxford Street, Accra",
      shopPlaceId: "place-ama-kora",
      shopLat: 5.556,
      shopLng: -0.18,
      priceParityDeclared: true,
    },
  });
  await updateVendorPayoutMode(vendorA.token, {
    vendorId: vendorA.account!.id,
    payoutMode: "korapay_next_day",
    momoNetwork: "mtn",
  });
  await updatePartnerManagement(admin.token, {
    partnerId: vendorA.account!.id,
    partnerKind: "vendor",
    status: "active",
    commissionBps: 1000,
  });
  const dishA100 = await createVendorMenuItem(vendorA.token, {
    vendorId: vendorA.account!.id,
    name: "Royal Jollof Executive",
    pricePesewas: 10_000,
  });
  const dishA50 = await createVendorMenuItem(vendorA.token, {
    vendorId: vendorA.account!.id,
    name: "Grilled Tilapia Pack",
    pricePesewas: 5000,
  });

  // Vendor B: Instant MoMo
  await requestSmsOtp({ role: "vendor", fullName: "Kofi Boateng", phone: "241112222" });
  const otpB = /\b(\d{6})\b/.exec(sms[sms.length - 1]!)![1]!;
  const vendorB = await verifySmsOtp({
    role: "vendor",
    fullName: "Kofi Boateng",
    phone: "241112222",
    code: otpB,
  });
  await saveAccountOnboarding(vendorB.token, {
    email: "kofi.instant@example.com",
    newPassword: "VendorPassword!12",
    vendorProfile: {
      shopName: "Kofi Instant Waakye",
      shopDescription: "Direct MoMo waakye bowls ready before noon.",
      cuisine: "Ghanaian",
      momoNumber: "0241112222",
      momoAccountName: "Kofi Boateng Waakye",
      momoNetwork: "mtn",
      payoutMode: "instant_momo",
      menuMode: "daily",
      dailyCapacity: 50,
      openingHours: "08:00 - 15:00",
      ghanaCardId: "GHA-222222222-2",
      hygieneCertNumber: "FDA-2026-20",
      hygieneCertExpiry: "2028-01-01",
      shopAddress: "Ministries, Accra",
      shopPlaceId: "place-kofi-instant",
      shopLat: 5.55,
      shopLng: -0.2,
      priceParityDeclared: true,
    },
  });
  await updateVendorPayoutMode(vendorB.token, {
    vendorId: vendorB.account!.id,
    payoutMode: "instant_momo",
    momoNetwork: "mtn",
  });
  await updatePartnerManagement(admin.token, {
    partnerId: vendorB.account!.id,
    partnerKind: "vendor",
    status: "active",
    commissionBps: 800,
  });
  const dishB40 = await createVendorMenuItem(vendorB.token, {
    vendorId: vendorB.account!.id,
    name: "Kofi Special Waakye",
    pricePesewas: 4000,
  });

  // Customer
  await requestSmsOtp({ role: "customer", fullName: "Akua Diner", phone: "549998888" });
  const otpC = /\b(\d{6})\b/.exec(sms[sms.length - 1]!)![1]!;
  const customer = await verifySmsOtp({
    role: "customer",
    fullName: "Akua Diner",
    phone: "549998888",
    code: otpC,
  });
  await saveAccountOnboarding(customer.token, {
    email: "akua@example.com",
    newPassword: "CustomerPassword!12",
  });

  // Two KoraPay orders for Vendor A (GH¢100 settled yesterday, GH¢50 pending tomorrow)
  const ord100 = await placeConnectedOrderAndNotify(customer.token, {
    vendorId: vendorA.account!.id,
    items: [{ id: dishA100.id, quantity: 1 }],
    paymentMode: "momo",
    paymentProvider: "korapay",
    notes: "",
    deliveryType: "handover_point",
  });
  await notifyVendorAfterKorapayOrderPaid(ord100.order.id, "KPY-SEED-100");

  const ord50 = await placeConnectedOrderAndNotify(customer.token, {
    vendorId: vendorA.account!.id,
    items: [{ id: dishA50.id, quantity: 1 }],
    paymentMode: "momo",
    paymentProvider: "korapay",
    notes: "",
    deliveryType: "handover_point",
  });
  await notifyVendorAfterKorapayOrderPaid(ord50.order.id, "KPY-SEED-50");

  // Patch ord100 wallet entry settlesAt to yesterday so GH¢90.00 is available
  const opsPath = path.resolve(process.cwd(), ".data", "chopify-ops.json");
  const ops = JSON.parse(fs.readFileSync(opsPath, "utf8")) as {
    vendorWalletEntries?: Array<{ orderId?: string | null; settlesAt?: string }>;
    orders?: Array<{ id?: string; settlesAt?: string }>;
  };
  const yesterdayIso = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  for (const e of ops.vendorWalletEntries ?? []) {
    if (e.orderId === ord100.order.id) e.settlesAt = yesterdayIso;
  }
  for (const o of ops.orders ?? []) {
    if (o.id === ord100.order.id) o.settlesAt = yesterdayIso;
  }
  fs.writeFileSync(opsPath, JSON.stringify(ops, null, 2), "utf8");

  fs.writeFileSync(
    "/tmp/chopify-tokens.json",
    JSON.stringify(
      {
        adminToken: admin.token,
        adminManualKey: status.setup!.manualKey,
        vendorAToken: vendorA.token,
        vendorAId: vendorA.account!.id,
        vendorBToken: vendorB.token,
        vendorBId: vendorB.account!.id,
        customerToken: customer.token,
        dishA100Id: dishA100.id,
        dishB40Id: dishB40.id,
      },
      null,
      2,
    ),
    "utf8",
  );
  vi.restoreAllMocks();
});

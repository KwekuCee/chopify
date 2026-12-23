import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";
import {
  createPromoCodeAdmin,
  createVendorMenuItem,
  getMyReferralSummary,
  getVendorPortalData,
  placeConnectedOrderAndNotify,
  previewPromoOrReferral,
  updateAdminOrder,
  updatePartnerManagement,
} from "@/lib/ops.server";

const AUTH_FILE = path.resolve(process.cwd(), ".data", "chopify-auth.json");
const OPS_FILE = path.resolve(process.cwd(), ".data", "chopify-ops.json");
let origAuth: string | null = null;
let hadAuth = false;
let origOps: string | null = null;
let hadOps = false;

function snapshotFiles() {
  hadAuth = fs.existsSync(AUTH_FILE);
  origAuth = hadAuth ? fs.readFileSync(AUTH_FILE, "utf8") : null;
  hadOps = fs.existsSync(OPS_FILE);
  origOps = hadOps ? fs.readFileSync(OPS_FILE, "utf8") : null;
}

function decodeBase32(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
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

function generateCurrentTotp(secretBase32: string): string {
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

async function signInAsTestAdmin() {
  process.env["ADMIN_PASSCODE"] = "AdminRefTest!99";
  const initialStatus = await getAdminTotpStatus();
  const status = initialStatus.enrolled
    ? await resetAdminTotpWithPasscode({
        username: "admin",
        passcode: "AdminRefTest!99",
      })
    : initialStatus;
  const code = generateCurrentTotp(status.setup!.manualKey);
  return verifyAdminTotpLogin({ username: "admin", code });
}

describe("Sign-up OTP referrals, one-time promo codes, and Cash commission offsets", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env["ADMIN_PASSCODE"];
    delete process.env["MNOTIFY_BMS_API_KEY"];
    if (hadAuth && origAuth !== null) fs.writeFileSync(AUTH_FILE, origAuth, "utf8");
    else if (!hadAuth && fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE);
    if (hadOps && origOps !== null) fs.writeFileSync(OPS_FILE, origOps, "utf8");
    else if (!hadOps && fs.existsSync(OPS_FILE)) fs.unlinkSync(OPS_FILE);
  });

  it("binds referral at OTP sign-up without wasting OTP on typos, auto-discounts order #1, enforces one-time promos, and offsets vendor Cash commission", async () => {
    snapshotFiles();
    const adminSession = await signInAsTestAdmin();
    const suffix = String(Date.now()).slice(-6);

    // 1. Register & approve a vendor with a GH¢70.00 dish (10% commission = GH¢7.00)
    const vPhone = `591${suffix}`;
    const vOtp = await requestSmsOtp({
      role: "vendor",
      fullName: `Offset Kitchen ${suffix}`,
      phone: vPhone,
    });
    const vSession = await verifySmsOtp({
      role: "vendor",
      fullName: `Offset Kitchen ${suffix}`,
      phone: vPhone,
      code: vOtp.previewCode!,
    });
    await updatePartnerManagement(adminSession.token, {
      partnerId: vSession.account!.id,
      partnerKind: "vendor",
      status: "active",
      commissionBps: 1000,
    });
    const dish = await createVendorMenuItem(vSession.token, {
      vendorId: vSession.account!.id,
      name: `Executive Jollof ${suffix}`,
      pricePesewas: 7000,
    });

    // 2. Register referrer customer
    const refPhone = `241${suffix}`;
    const refOtp = await requestSmsOtp({
      role: "customer",
      fullName: `Kwame Referrer`,
      phone: refPhone,
    });
    const refSession = await verifySmsOtp({
      role: "customer",
      fullName: `Kwame Referrer`,
      phone: refPhone,
      code: refOtp.previewCode!,
    });
    const refSummaryBefore = await getMyReferralSummary(refSession.token);
    expect(refSummaryBefore.referralCode).toMatch(/^CHOP-KWAM-\d{4}$/);

    // 3. Register new customer with a mistyped referral code first — must fail WITHOUT consuming OTP!
    const newPhone = `201${suffix}`;
    const newOtp = await requestSmsOtp({
      role: "customer",
      fullName: `Ama Newbie`,
      phone: newPhone,
    });
    await expect(
      verifySmsOtp({
        role: "customer",
        fullName: `Ama Newbie`,
        phone: newPhone,
        code: newOtp.previewCode!,
        referralCode: "CHOP-XXXX-9999",
      }),
    ).rejects.toThrow("not found");

    // Retrying with the SAME OTP code and valid referral code MUST succeed
    const newSession = await verifySmsOtp({
      role: "customer",
      fullName: `Ama Newbie`,
      phone: newPhone,
      code: newOtp.previewCode!,
      referralCode: refSummaryBefore.referralCode,
    });

    const newSummaryBefore = await getMyReferralSummary(newSession.token);
    expect(newSummaryBefore.pendingWelcomeDiscountPesewas).toBe(500);
    expect(newSummaryBefore.pendingReferralCode).toBe(refSummaryBefore.referralCode);

    // 4. Checkout preview must reject referral codes in the promo box
    const previewRef = await previewPromoOrReferral(newSession.token, {
      code: refSummaryBefore.referralCode,
      foodTotalPesewas: 7000,
    });
    expect(previewRef.ok).toBe(false);
    expect(previewRef.message).toMatch(/during sign-up/i);

    // 5. Place Order #1 (Cash) — GH¢5.00 welcome referral discount auto-applies
    const order1 = await placeConnectedOrderAndNotify(newSession.token, {
      vendorId: vSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
    });
    expect(order1.order.foodTotalPesewas).toBe(7000);
    expect(order1.order.discountPesewas).toBe(500);

    // Referrer received GH¢5.00 credit
    const refSummaryAfter = await getMyReferralSummary(refSession.token);
    expect(refSummaryAfter.creditBalancePesewas).toBe(500);
    expect(refSummaryAfter.referredCount).toBe(1);

    // Welcome discount cleared for Ama after order #1
    const newSummaryAfter = await getMyReferralSummary(newSession.token);
    expect(newSummaryAfter.pendingWelcomeDiscountPesewas).toBe(0);

    // 6. Deliver Order #1 -> Vendor weekly commission on GH¢70.00 @ 10% = GH¢7.00 minus GH¢5.00 offset = GH¢2.00 net due
    await updateAdminOrder(adminSession.token, {
      orderId: order1.order.id,
      status: "delivered",
      reason: "Test handover verified",
    });
    const vendorPortal = await getVendorPortalData(vSession.token);
    expect(vendorPortal.commissionStatement?.foodSubtotalPesewas).toBe(7000);
    expect(vendorPortal.commissionStatement?.grossCommissionPesewas).toBe(700);
    expect(vendorPortal.commissionStatement?.discountReimbursementPesewas).toBe(500);
    expect(vendorPortal.commissionStatement?.amountDuePesewas).toBe(200);
    expect(vendorPortal.commissionStatement?.vendorCreditSurplusPesewas).toBe(0);

    // 7. Create a GH¢10.00 promo code and verify one-time-per-customer enforcement + surplus credit owed to kitchen
    const promoCode = `ONCE${suffix.slice(-4)}`;
    createPromoCodeAdmin(adminSession.token, {
      code: promoCode,
      discountType: "flat",
      value: 1000,
      minOrderPesewas: 2000,
      maxUses: 10,
    });

    const firstPromoPreview = await previewPromoOrReferral(newSession.token, {
      code: promoCode,
      foodTotalPesewas: 7000,
    });
    expect(firstPromoPreview.ok).toBe(true);

    const promoOrder = await placeConnectedOrderAndNotify(newSession.token, {
      vendorId: vSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
      promoCode,
    });
    expect(promoOrder.order.discountPesewas).toBe(1000);

    // Deliver Order #2 -> Total gross food = GH¢140.00 (10% = GH¢14.00); total discount offset = GH¢15.00 => net due GH¢0.00, surplus credit owed = GH¢1.00
    await updateAdminOrder(adminSession.token, {
      orderId: promoOrder.order.id,
      status: "delivered",
      reason: "Test handover verified",
    });
    const vendorPortalAfterSurplus = await getVendorPortalData(vSession.token);
    expect(vendorPortalAfterSurplus.commissionStatement?.foodSubtotalPesewas).toBe(14000);
    expect(vendorPortalAfterSurplus.commissionStatement?.grossCommissionPesewas).toBe(1400);
    expect(vendorPortalAfterSurplus.commissionStatement?.discountReimbursementPesewas).toBe(1500);
    expect(vendorPortalAfterSurplus.commissionStatement?.amountDuePesewas).toBe(0);
    expect(vendorPortalAfterSurplus.commissionStatement?.vendorCreditSurplusPesewas).toBe(100);

    // Second attempt by the same customer must be rejected in both preview and order placement
    const secondPromoPreview = await previewPromoOrReferral(newSession.token, {
      code: promoCode,
      foodTotalPesewas: 7000,
    });
    expect(secondPromoPreview.ok).toBe(false);
    expect(secondPromoPreview.message).toMatch(/already used/i);

    await expect(
      placeConnectedOrderAndNotify(newSession.token, {
        vendorId: vSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
        promoCode,
      }),
    ).rejects.toThrow(/already used/i);
  });
});

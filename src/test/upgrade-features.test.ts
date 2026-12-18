import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAccountFromToken,
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  saveAccountOnboarding,
  signInWithPassword,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";
import {
  advanceCourierOrderStatus,
  claimCourierOrder,
  createVendorMenuItem,
  getAdminDashboardData,
  getCourierPortalData,
  getMyAccountDeletionRequest,
  getMyConnectedOrders,
  manageCourierSecurity,
  markCourierOrderDelivered,
  placeConnectedOrderAndNotify,
  rateOrderCourier,
  requestAccountDeletion,
  reviewAccountDeletion,
  setCourierOnlineStatus,
  submitCourierIdentityVerification,
  updateAdminSupportTicket,
  updatePartnerManagement,
  updateVendorConnectedOrder,
  hardDeleteOrder,
} from "@/lib/ops.server";
import {
  listSupportTicketsForAdmin,
  resetLocalSupportTicketsForTest,
  resolveDepartmentInbox,
  submitSupportTicket,
} from "@/lib/support.server";

const AUTH_FILE = path.resolve(process.cwd(), ".data", "chopify-auth.json");
const OPS_FILE = path.resolve(process.cwd(), ".data", "chopify-ops.json");
const SUPPORT_FILE = path.resolve(process.cwd(), ".data", "chopify-support.json");

let authSnapshot: string | null = null;
let hadAuthSnapshot = false;
let opsSnapshot: string | null = null;
let hadOpsSnapshot = false;
let supportSnapshot: string | null = null;
let hadSupportSnapshot = false;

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

function snapshotFiles() {
  hadAuthSnapshot = fs.existsSync(AUTH_FILE);
  authSnapshot = hadAuthSnapshot ? fs.readFileSync(AUTH_FILE, "utf8") : null;
  hadOpsSnapshot = fs.existsSync(OPS_FILE);
  opsSnapshot = hadOpsSnapshot ? fs.readFileSync(OPS_FILE, "utf8") : null;
  hadSupportSnapshot = fs.existsSync(SUPPORT_FILE);
  supportSnapshot = hadSupportSnapshot ? fs.readFileSync(SUPPORT_FILE, "utf8") : null;
}

async function signInAsTestAdmin() {
  process.env["ADMIN_PASSCODE"] = "AdminUpgradeTest!99";
  const initialStatus = await getAdminTotpStatus();
  const status = initialStatus.enrolled
    ? await resetAdminTotpWithPasscode({
        username: "admin",
        passcode: "AdminUpgradeTest!99",
      })
    : initialStatus;
  const code = generateCurrentTotp(status.setup!.manualKey);
  return verifyAdminTotpLogin({ username: "admin", code });
}

type CapturedEmail = {
  from?: string;
  to: string[];
  bcc?: string[];
  reply_to?: string;
  subject: string;
  html?: string;
  text?: string;
};

function setupMockResendAndMnotify() {
  process.env["RESEND_API_KEY"] = "re_test_upgrade_key";
  process.env["RESEND_FROM_EMAIL"] = "Chopify <hello@chopify.shop>";
  process.env["MNOTIFY_BMS_API_KEY"] = "mnotify_test_upgrade_key";

  const emailPayloads: CapturedEmail[] = [];
  const smsPayloads: Array<{ recipient: string[]; message: string }> = [];

  const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
    if (String(url).includes("api.resend.com/emails")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as CapturedEmail;
      emailPayloads.push(body);
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: `email_${emailPayloads.length}` }),
      };
    }
    if (String(url).includes("mnotify.com/api/sms/quick")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        recipient: string[];
        message: string;
      };
      smsPayloads.push(body);
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            status: "success",
            code: "2000",
            message: "Message sent",
            summary: { _id: `camp_${smsPayloads.length}`, credit_left: 420 },
          }),
      };
    }
    return {
      ok: true,
      status: 200,
      text: async () => "{}",
    };
  });

  vi.stubGlobal("fetch", fetchMock);
  return { emailPayloads, smsPayloads };
}

async function registerCustomerAndVendor(
  suffix: string,
  smsPayloads: Array<{ recipient: string[]; message: string }>,
) {
  const vPhone = `55${suffix}`;
  await requestSmsOtp({ role: "vendor", fullName: `Kitchen ${suffix}`, phone: vPhone });
  const vOtp = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
  const vendorSession = await verifySmsOtp({
    role: "vendor",
    fullName: `Kitchen ${suffix}`,
    phone: vPhone,
    code: vOtp,
  });
  await saveAccountOnboarding(vendorSession.token, {
    email: `vendor+${suffix}@example.com`,
    newPassword: "VendorPassword!12",
    vendorProfile: {
      shopName: `Chop Kitchen ${suffix}`,
      shopDescription: "Fresh office meals",
      cuisine: "Ghanaian",
      momoNumber: `0${vPhone}`,
      momoAccountName: `Chop Kitchen ${suffix}`,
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
  const dish = await createVendorMenuItem(vendorSession.token, {
    vendorId: vendorSession.account!.id,
    name: `Jollof Plate ${suffix}`,
    pricePesewas: 4200,
  });

  const cPhone = `54${suffix}`;
  await requestSmsOtp({ role: "customer", fullName: `Customer ${suffix}`, phone: cPhone });
  const cOtp = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
  const custSession = await verifySmsOtp({
    role: "customer",
    fullName: `Customer ${suffix}`,
    phone: cPhone,
    code: cOtp,
  });
  await saveAccountOnboarding(custSession.token, {
    email: `customer+${suffix}@example.com`,
    newPassword: "CustomerPassword!12",
  });

  return { vendorSession, custSession, dish };
}

describe("Comprehensive Upgrade v3 features", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env["RESEND_API_KEY"];
    delete process.env["RESEND_FROM_EMAIL"];
    delete process.env["MNOTIFY_BMS_API_KEY"];
    delete process.env["ADMIN_PASSCODE"];
    delete process.env["ADMIN_EMAIL"];
    delete process.env["ADMIN_PHONE"];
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
    if (hadSupportSnapshot && supportSnapshot !== null) {
      fs.writeFileSync(SUPPORT_FILE, supportSnapshot, "utf8");
    } else if (!hadSupportSnapshot && fs.existsSync(SUPPORT_FILE)) {
      fs.unlinkSync(SUPPORT_FILE);
    }
  });

  it("allows only Admin to permanently hard-delete an order and cleans up alerts and audit logs", async () => {
    snapshotFiles();
    const { smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffix = `10${String(Date.now()).slice(-5)}`;
    const { vendorSession, custSession, dish } = await registerCustomerAndVendor(
      suffix,
      smsPayloads,
    );

    const placed = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "Test hard delete",
      deliveryType: "handover_point",
    });

    await expect(hardDeleteOrder(custSession.token, placed.order.id)).rejects.toThrow(
      "Admin authentication required",
    );
    await expect(hardDeleteOrder(vendorSession.token, placed.order.id)).rejects.toThrow(
      "Admin authentication required",
    );

    const deleted = await hardDeleteOrder(adminSession.token, placed.order.id);
    expect(deleted.ok).toBe(true);
    expect(deleted.deletedOrderNumber).toBe(placed.order.orderNumber);

    const adminDash = await getAdminDashboardData(adminSession.token);
    expect(adminDash.orders.some((o) => o.id === placed.order.id)).toBe(false);
    expect(adminDash.smsAlerts.some((a) => a.orderId === placed.order.id)).toBe(false);
    expect(
      adminDash.auditLog.some(
        (entry) =>
          entry.orderNumber === placed.order.orderNumber &&
          entry.event === "Order permanently deleted",
      ),
    ).toBe(true);

    const myOrders = await getMyConnectedOrders(custSession.token);
    expect(myOrders.some((o) => o.id === placed.order.id)).toBe(false);
  });

  it("routes account deletion requests to Admin review, notifies via Resend, and de-identifies approved accounts", async () => {
    snapshotFiles();
    const { emailPayloads, smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffix = `20${String(Date.now()).slice(-5)}`;

    const phoneA = `24${suffix}`;
    await requestSmsOtp({ role: "customer", fullName: "Akosua DeleteMe", phone: phoneA });
    const otpA = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const sessionA = await verifySmsOtp({
      role: "customer",
      fullName: "Akosua DeleteMe",
      phone: phoneA,
      code: otpA,
    });
    const emailA = `akosua+${suffix}@example.com`;
    await saveAccountOnboarding(sessionA.token, {
      email: emailA,
      newPassword: "DeletePass!12",
    });

    const emailCountBefore = emailPayloads.length;
    const reqA = await requestAccountDeletion(sessionA.token, {
      reason: "Moving out of Accra next month.",
    });
    expect(reqA.status).toBe("pending");
    expect(reqA.userFullName).toBe("Akosua DeleteMe");

    // Alert email dispatched to both chopifygh@gmail.com and support@chopify.shop with review link
    const alertEmail = emailPayloads
      .slice(emailCountBefore)
      .find((e) => e.to.includes("chopifygh@gmail.com") && e.to.includes("support@chopify.shop"));
    expect(alertEmail).toBeTruthy();
    expect(alertEmail?.html).toContain("/admin?tab=deletions");

    const myPending = await getMyAccountDeletionRequest(sessionA.token);
    expect(myPending?.id).toBe(reqA.id);
    expect(myPending?.status).toBe("pending");

    // Approve deletion -> account PII wiped & logins/tokens rejected
    const approved = await reviewAccountDeletion(adminSession.token, {
      requestId: reqA.id,
      decision: "approved",
      adminNotes: "Approved after user request.",
    });
    expect(approved.status).toBe("approved");

    await expect(
      signInWithPassword({
        role: "customer",
        identifier: `0${phoneA}`,
        password: "DeletePass!12",
      }),
    ).rejects.toThrow("No customer account found with that phone number or email");

    await expect(
      signInWithPassword({
        role: "customer",
        identifier: emailA,
        password: "DeletePass!12",
      }),
    ).rejects.toThrow("No customer account found with that phone number or email");

    const postTokenAccount = await getAccountFromToken(sessionA.token);
    expect(postTokenAccount).toBeNull();

    const adminDash = await getAdminDashboardData(adminSession.token);
    expect(adminDash.customers.some((c) => c.id === sessionA.account!.id)).toBe(false);

    // Second user whose request is rejected stays active
    const phoneB = `26${suffix}`;
    await requestSmsOtp({ role: "customer", fullName: "Yaw KeepActive", phone: phoneB });
    const otpB = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const sessionB = await verifySmsOtp({
      role: "customer",
      fullName: "Yaw KeepActive",
      phone: phoneB,
      code: otpB,
    });
    await saveAccountOnboarding(sessionB.token, {
      email: `yaw+${suffix}@example.com`,
      newPassword: "KeepActive!12",
    });
    const reqB = await requestAccountDeletion(sessionB.token, {
      reason: "Testing deletion cancellation.",
    });
    const rejected = await reviewAccountDeletion(adminSession.token, {
      requestId: reqB.id,
      decision: "rejected",
      adminNotes: "User asked to keep account.",
    });
    expect(rejected.status).toBe("rejected");

    const activeAccountB = await getAccountFromToken(sessionB.token);
    expect(activeAccountB?.account?.fullName).toBe("Yaw KeepActive");
  });

  it("routes multi-department support tickets to @chopify.shop inboxes with Gmail BCC, escapes HTML, and syncs Admin actions", async () => {
    snapshotFiles();
    resetLocalSupportTicketsForTest();
    const { emailPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();

    expect(resolveDepartmentInbox("customer")).toBe("support@chopify.shop");
    expect(resolveDepartmentInbox("general")).toBe("support@chopify.shop");
    expect(resolveDepartmentInbox("payment")).toBe("support@chopify.shop");
    expect(resolveDepartmentInbox("vendor")).toBe("vendor@chopify.shop");
    expect(resolveDepartmentInbox("courier")).toBe("courier@chopify.shop");

    const vendorTicket = await submitSupportTicket(null, {
      senderName: "Vendor Kitchen",
      senderPhone: "0241112233",
      senderEmail: "kitchen@example.com",
      category: "vendor",
      subject: "Commission payout inquiry",
      message: "Need help reviewing Friday <script>alert('xss')</script> settlement.",
      orderNumber: "CP-1234",
    });
    expect(vendorTicket.ticket.targetInbox).toBe("vendor@chopify.shop");
    expect(vendorTicket.emailSent).toBe(true);
    expect(emailPayloads[emailPayloads.length - 1]?.from).toBe(
      "Chopify Support Portal <support@chopify.shop>",
    );
    expect(emailPayloads[emailPayloads.length - 1]?.to).toEqual(["vendor@chopify.shop"]);
    expect(emailPayloads[emailPayloads.length - 1]?.bcc).toEqual(["chopifygh@gmail.com"]);
    expect(emailPayloads[emailPayloads.length - 1]?.reply_to).toBe("kitchen@example.com");
    expect(emailPayloads[emailPayloads.length - 1]?.html).not.toContain("<script>");
    expect(emailPayloads[emailPayloads.length - 1]?.html).toContain("&lt;script&gt;");

    const courierTicket = await submitSupportTicket(null, {
      senderName: "Rider One",
      senderEmail: "rider@example.com",
      category: "courier",
      subject: "Gate access pass issue",
      message: "Security asked for an updated rider clearance badge today.",
    });
    expect(courierTicket.ticket.targetInbox).toBe("courier@chopify.shop");
    expect(emailPayloads[emailPayloads.length - 1]?.to).toEqual(["courier@chopify.shop"]);

    const customerTicket = await submitSupportTicket(null, {
      senderName: "Customer User",
      senderEmail: "cust@example.com",
      category: "payment",
      subject: "MoMo receipt confirmation",
      message: "Paid via MoMo and want a quick receipt check please.",
    });
    expect(customerTicket.ticket.targetInbox).toBe("support@chopify.shop");

    const tickets = await listSupportTicketsForAdmin(adminSession.token);
    expect(tickets.some((t) => t.id === vendorTicket.ticket.id)).toBe(true);
    expect(tickets.some((t) => t.id === courierTicket.ticket.id)).toBe(true);
    expect(tickets.some((t) => t.id === customerTicket.ticket.id)).toBe(true);

    const updated = await updateAdminSupportTicket(adminSession.token, {
      ticketId: vendorTicket.ticket.id,
      status: "resolved",
      adminNotes: "Reviewed and confirmed payout.",
    });
    expect(updated.status).toBe("resolved");
    expect(updated.adminNotes).toBe("Reviewed and confirmed payout.");

    const adminDash = await getAdminDashboardData(adminSession.token);
    expect(adminDash.supportTickets.find((t) => t.id === vendorTicket.ticket.id)?.status).toBe(
      "resolved",
    );
  });

  it("unifies GH¢15.00 courier bond confirmation into working courier credit idempotently and deducts GH¢1.50 on delivery", async () => {
    snapshotFiles();
    const { smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffix = `30${String(Date.now()).slice(-5)}`;
    const { vendorSession, custSession, dish } = await registerCustomerAndVendor(
      suffix,
      smsPayloads,
    );

    const rPhone = `27${suffix}`;
    await requestSmsOtp({ role: "courier", fullName: "Kwaku Bond Rider", phone: rPhone });
    const rOtp = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const courierSession = await verifySmsOtp({
      role: "courier",
      fullName: "Kwaku Bond Rider",
      phone: rPhone,
      code: rOtp,
    });
    await saveAccountOnboarding(courierSession.token, {
      email: `bondrider+${suffix}@example.com`,
      newPassword: "RiderBond!12",
      courierProfile: {
        vehicleType: "motorbike",
        plateNumber: "M-26-GR 2026",
        ghanaCardId: "GHA-777888999-1",
        momoNumber: `0${rPhone}`,
        guarantorName: "Kojo Guarantor",
        guarantorPhone: "0209998888",
        preferredZone: "Parliament House",
        orientationAccepted: true,
      },
    });

    await submitCourierIdentityVerification(courierSession.token);
    await manageCourierSecurity(adminSession.token, {
      courierId: courierSession.account!.id,
      action: "verify_liveness",
      note: "Verified Ghana Card in person.",
    });

    // Confirm GH¢15.00 bond twice -> must seed GH¢15.00 (1500 pesewas) ONLY ONCE!
    await manageCourierSecurity(adminSession.token, {
      courierId: courierSession.account!.id,
      action: "confirm_bond",
      amountPesewas: 1500,
      reference: `BOND-${suffix}`,
    });
    await manageCourierSecurity(adminSession.token, {
      courierId: courierSession.account!.id,
      action: "confirm_bond",
      amountPesewas: 1500,
      reference: `BOND-${suffix}`,
    });

    await updatePartnerManagement(adminSession.token, {
      partnerId: courierSession.account!.id,
      partnerKind: "courier",
      status: "active",
    });

    const portalAfterBond = await getCourierPortalData(courierSession.token);
    expect(portalAfterBond.courierStatus).toBe("active");
    expect(portalAfterBond.courierSecurity?.securityBondStatus).toBe("posted");
    expect(portalAfterBond.creditBalancePesewas).toBe(1500);
    expect(
      portalAfterBond.creditLedger?.filter(
        (entry) => entry.referenceId === `BOND_SEED_${courierSession.account!.id}`,
      ).length,
    ).toBe(1);

    // Place order -> Vendor ready -> Courier claims -> picks up -> delivers -> deducts GH¢1.50 (150 pesewas)
    const placed = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
    });
    await updateVendorConnectedOrder(vendorSession.token, {
      orderId: placed.order.id,
      status: "ready",
    });

    await claimCourierOrder(courierSession.token, placed.order.id);
    await advanceCourierOrderStatus(courierSession.token, {
      orderId: placed.order.id,
      status: "picked_up",
    });
    await markCourierOrderDelivered(courierSession.token, {
      orderId: placed.order.id,
    });

    const portalAfterDelivery = await getCourierPortalData(courierSession.token);
    expect(portalAfterDelivery.courierSecurity?.securityBondPesewas).toBe(1350);
    expect(portalAfterDelivery.courierSecurity?.securityBondStatus).toBe("posted");
    expect(
      portalAfterDelivery.courierSecurity?.bondLedger.some(
        (entry) =>
          entry.kind === "service_charge_deducted" &&
          entry.amountPesewas === -150 &&
          entry.reference === `delivery:${placed.order.orderNumber}`,
      ),
    ).toBe(true);
    // Courier Credit remains untouched
    expect(portalAfterDelivery.creditBalancePesewas).toBe(1500);

    // Toggle online persists across reads
    await setCourierOnlineStatus(courierSession.token, { isOnline: true });
    const portalOnline = await getCourierPortalData(courierSession.token);
    expect(portalOnline.isOnline).toBe(true);
    const adminView = await getAdminDashboardData(adminSession.token);
    const adminCourier = adminView.couriers.find((c) => c.id === courierSession.account!.id);
    expect(adminCourier?.isOnline).toBe(true);

    // Customer rates courier once for first delivered order; duplicate rating is rejected
    const firstRating = await rateOrderCourier(custSession.token, {
      orderId: placed.order.id,
      rating: 5,
      comment: "Fast gate handover!",
    });
    expect(firstRating.ratingRecord.rating).toBe(5);
    await expect(
      rateOrderCourier(custSession.token, {
        orderId: placed.order.id,
        rating: 2,
      }),
    ).rejects.toThrow();

    // Second delivered order can also be rated independently and averages the courier's rating (5 & 3 -> 4.0)
    const second = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
    });
    await updateVendorConnectedOrder(vendorSession.token, {
      orderId: second.order.id,
      status: "ready",
    });
    await claimCourierOrder(courierSession.token, second.order.id);
    await advanceCourierOrderStatus(courierSession.token, {
      orderId: second.order.id,
      status: "picked_up",
    });
    await markCourierOrderDelivered(courierSession.token, {
      orderId: second.order.id,
    });
    await rateOrderCourier(custSession.token, {
      orderId: second.order.id,
      rating: 3,
      comment: "Good service",
    });

    const portalRated = await getCourierPortalData(courierSession.token);
    expect(portalRated.ratingAverage).toBe(4);
    expect(portalRated.ratingCount).toBe(2);
    expect(portalRated.courierSecurity?.securityBondPesewas).toBe(1200);

    const customerOrders = await getMyConnectedOrders(custSession.token);
    const secondOrderView = customerOrders.find((o) => o.id === second.order.id);
    expect(secondOrderView?.courierRating).toBe(3);
    expect(secondOrderView?.assignedCourierRating).toBe(4);
    expect(secondOrderView?.assignedCourierRatingCount).toBe(2);
  });
});

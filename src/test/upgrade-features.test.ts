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
  beginCustomerOrderKorapay,
  broadcastVendorMarketingCampaign,
  claimCourierOrder,
  createVendorMenuItem,
  deleteVendorAdmin,
  getAdminDashboardData,
  getCourierPortalData,
  getMyAccountDeletionRequest,
  getMyConnectedOrders,
  getPublicOpsConfig,
  getSyncedCatalog,
  getVendorPortalData,
  manageCourierSecurity,
  markCourierOrderDelivered,
  notifyVendorAfterKorapayOrderPaid,
  placeConnectedOrderAndNotify,
  rateOrderCourier,
  rateOrderVendor,
  requestAccountDeletion,
  requestVendorPayout,
  resolveAdminVendorPayout,
  reviewAccountDeletion,
  setCourierOnlineStatus,
  submitCourierIdentityVerification,
  submitCustomerMomoReference,
  submitVendorCustomOrderQuote,
  updateAdminOrder,
  updateAdminSupportTicket,
  updatePartnerManagement,
  updateVendorConnectedOrder,
  updateVendorPayoutMode,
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
  const adminSession = await signInAsTestAdmin();
  await updatePartnerManagement(adminSession.token, {
    partnerId: vendorSession.account!.id,
    partnerKind: "vendor",
    status: "active",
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
      code: placed.order.handoverCode,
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
      code: second.order.handoverCode,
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

  it("enforces mandatory delivery proof, holds KoraPay orders until verified, and aggregates kitchen & dish ratings", async () => {
    snapshotFiles();
    const { smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffix = `41${String(Date.now()).slice(-5)}`;
    const { vendorSession, custSession, dish } = await registerCustomerAndVendor(
      suffix,
      smsPayloads,
    );

    const rPhone = `26${suffix}`;
    await requestSmsOtp({ role: "courier", fullName: "Abena Proof Rider", phone: rPhone });
    const rOtp = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const courierSession = await verifySmsOtp({
      role: "courier",
      fullName: "Abena Proof Rider",
      phone: rPhone,
      code: rOtp,
    });
    await saveAccountOnboarding(courierSession.token, {
      email: `proofrider+${suffix}@example.com`,
      newPassword: "RiderProof!12",
      courierProfile: {
        vehicleType: "motorbike",
        plateNumber: "M-26-GR 4141",
        ghanaCardId: "GHA-414141414-1",
        momoNumber: `0${rPhone}`,
        guarantorName: "Ama Guarantor",
        guarantorPhone: "0201112222",
        preferredZone: "Parliament House",
        orientationAccepted: true,
      },
    });
    await submitCourierIdentityVerification(courierSession.token);
    await manageCourierSecurity(adminSession.token, {
      courierId: courierSession.account!.id,
      action: "verify_liveness",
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

    // 1. Place KoraPay food-only order -> vendor SMS is held, status is awaiting_payment
    const smsCountBefore = smsPayloads.length;
    const korapayOrder = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 2 }],
      paymentMode: "momo",
      paymentProvider: "korapay",
      notes: "Extra shito",
      deliveryType: "handover_point",
    });
    expect(korapayOrder.order.paymentProvider).toBe("korapay");
    expect(korapayOrder.order.status).toBe("awaiting_payment");
    expect(korapayOrder.order.momoConfirmed).toBe(false);
    expect(smsPayloads.length).toBe(smsCountBefore);

    // 2. Manual MoMo ref, vendor manual confirmation/accept, and admin manual confirmation are blocked
    await expect(
      submitCustomerMomoReference(custSession.token, {
        orderId: korapayOrder.order.id,
        reference: "MOMO-FAKE-1234",
      }),
    ).rejects.toThrow("KoraPay");
    await expect(
      updateVendorConnectedOrder(vendorSession.token, {
        orderId: korapayOrder.order.id,
        momoConfirmed: true,
      }),
    ).rejects.toThrow();
    await expect(
      updateVendorConnectedOrder(vendorSession.token, {
        orderId: korapayOrder.order.id,
        status: "accepted",
      }),
    ).rejects.toThrow();
    await expect(
      updateAdminOrder(adminSession.token, {
        orderId: korapayOrder.order.id,
        momoConfirmed: true,
      }),
    ).rejects.toThrow("webhook");

    // 3. Starting KoraPay without KORAPAY_SECRET_KEY never fakes confirmation
    await expect(
      beginCustomerOrderKorapay(custSession.token, {
        orderId: korapayOrder.order.id,
        customerEmail: "diner@example.com",
      }),
    ).rejects.toThrow();

    // 4. Signed webhook settlement unlocks order & sends vendor SMS
    const webhookRes = await notifyVendorAfterKorapayOrderPaid(
      korapayOrder.order.id,
      `KPY-TEST-${suffix}`,
    );
    expect(webhookRes.notified).toBe(true);
    expect(smsPayloads.length).toBeGreaterThan(smsCountBefore);

    await updateVendorConnectedOrder(vendorSession.token, {
      orderId: korapayOrder.order.id,
      status: "ready",
    });
    await claimCourierOrder(courierSession.token, korapayOrder.order.id);
    await advanceCourierOrderStatus(courierSession.token, {
      orderId: korapayOrder.order.id,
      status: "picked_up",
    });

    // 5. Delivering without PIN or photo is rejected; unsafe photo URL is rejected; valid photo succeeds
    await expect(
      markCourierOrderDelivered(courierSession.token, {
        orderId: korapayOrder.order.id,
      }),
    ).rejects.toThrow();
    await expect(
      markCourierOrderDelivered(courierSession.token, {
        orderId: korapayOrder.order.id,
        deliveryProofPhotoUrl: "javascript:alert(1)",
      }),
    ).rejects.toThrow();

    const safeProofUrl =
      "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=";
    const delivered = await markCourierOrderDelivered(courierSession.token, {
      orderId: korapayOrder.order.id,
      deliveryProofPhotoUrl: safeProofUrl,
      deliveryProofNote: "Left with reception desk",
    });
    expect(delivered.order.status).toBe("delivered");
    expect(delivered.order.deliveryProofMethod).toBe("photo");
    expect(delivered.order.deliveryProofPhotoUrl).toBe(safeProofUrl);
    expect(delivered.order.deliveryProofNote).toBe("Left with reception desk");

    // 6. Customer rates kitchen + dish once; duplicate rating & invalid dish ID are rejected
    await expect(
      rateOrderVendor(custSession.token, {
        orderId: korapayOrder.order.id,
        rating: 5,
        dishRatings: [{ menuItemId: "not-in-order", rating: 5 }],
      }),
    ).rejects.toThrow();

    const rated = await rateOrderVendor(custSession.token, {
      orderId: korapayOrder.order.id,
      rating: 5,
      comment: "Hot and well spiced!",
      dishRatings: [{ menuItemId: dish.id, rating: 4 }],
    });
    expect(rated.ratingRecord.rating).toBe(5);

    await expect(
      rateOrderVendor(custSession.token, {
        orderId: korapayOrder.order.id,
        rating: 1,
      }),
    ).rejects.toThrow();

    // 7. Public config, synced catalog, vendor portal, and admin dashboard reflect the rating
    const publicOps = await getPublicOpsConfig();
    expect(publicOps.vendorRatings?.[vendorSession.account!.id]?.average).toBe(5);
    expect(publicOps.vendorRatings?.[vendorSession.account!.id]?.count).toBe(1);
    expect(publicOps.dishRatings?.[dish.id]?.average).toBe(4);
    expect(publicOps.dishRatings?.[dish.id]?.count).toBe(1);

    const catalog = await getSyncedCatalog();
    const vendorRow = catalog.vendors.find((v) => v.id === vendorSession.account!.id);
    expect(vendorRow?.rating).toBe(5);
    expect(vendorRow?.review_count).toBe(1);

    const vendorPortal = await getVendorPortalData(vendorSession.token);
    expect(vendorPortal.ratingAverage).toBe(5);
    expect(vendorPortal.ratingCount).toBe(1);
    expect(vendorPortal.recentReviews?.length).toBe(1);

    const adminDash = await getAdminDashboardData(adminSession.token);
    const adminVendor = adminDash.vendors.find((v) => v.id === vendorSession.account!.id);
    expect(adminVendor?.ratingAverage).toBe(5);
    expect(adminVendor?.ratingCount).toBe(1);
  });

  it("supports instant MoMo vs KoraPay next-day settlement with commission retained at source and platform-borne fees", async () => {
    snapshotFiles();
    const { smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffixA = `61${String(Date.now()).slice(-5)}`;
    const suffixB = `62${String(Date.now()).slice(-5)}`;

    const { vendorSession: instantVendor, custSession } = await registerCustomerAndVendor(
      suffixA,
      smsPayloads,
    );
    const instantDish = await createVendorMenuItem(instantVendor.token, {
      vendorId: instantVendor.account!.id,
      name: `Waakye Special ${suffixA}`,
      pricePesewas: 4000,
    });

    // 1. Switch vendor A to instant_momo; server ignores spoofed paymentProvider="korapay"
    await updateVendorPayoutMode(instantVendor.token, {
      vendorId: instantVendor.account!.id,
      payoutMode: "instant_momo",
      momoNetwork: "mtn",
    });

    const instantOrder = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: instantVendor.account!.id,
      items: [{ id: instantDish.id, quantity: 1 }],
      paymentMode: "momo",
      paymentProvider: "korapay",
      notes: "",
      deliveryType: "handover_point",
    });
    expect(instantOrder.order.paymentProvider).toBe("manual_momo");
    expect(instantOrder.order.momoConfirmed).toBe(false);

    // KoraPay checkout cannot be initialized for manual_momo orders
    await expect(
      beginCustomerOrderKorapay(custSession.token, {
        orderId: instantOrder.order.id,
        customerEmail: `customer+${suffixA}@example.com`,
      }),
    ).rejects.toThrow();

    // Vendor cannot accept/advance an unpaid manual_momo order before confirming receipt
    await expect(
      updateVendorConnectedOrder(instantVendor.token, {
        orderId: instantOrder.order.id,
        status: "accepted",
      }),
    ).rejects.toThrow();

    // Customer marks paid with optional blank reference, then updates with a real reference
    const markedNoRef = await submitCustomerMomoReference(custSession.token, {
      orderId: instantOrder.order.id,
    });
    expect(markedNoRef.customerMarkedPaidAt).toBeTruthy();
    const markedWithRef = await submitCustomerMomoReference(custSession.token, {
      orderId: instantOrder.order.id,
      reference: `MOMO-INST-${suffixA}`,
    });
    expect(markedWithRef.reference).toBe(`MOMO-INST-${suffixA}`);

    // Vendor confirms MoMo received and accepts the order
    const confirmedInstant = await updateVendorConnectedOrder(instantVendor.token, {
      orderId: instantOrder.order.id,
      momoConfirmed: true,
      status: "accepted",
    });
    expect(confirmedInstant.momoConfirmed).toBe(true);
    expect(confirmedInstant.status).toBe("accepted");

    // 2. Vendor B uses korapay_next_day at 10% (1000 bps)
    const { vendorSession: koraVendor } = await registerCustomerAndVendor(suffixB, smsPayloads);
    const koraDish = await createVendorMenuItem(koraVendor.token, {
      vendorId: koraVendor.account!.id,
      name: `Banku Platter ${suffixB}`,
      pricePesewas: 10_000, // GH¢100.00
    });
    await updateVendorPayoutMode(koraVendor.token, {
      vendorId: koraVendor.account!.id,
      payoutMode: "korapay_next_day",
      momoNetwork: "telecel",
    });
    await updatePartnerManagement(adminSession.token, {
      partnerId: koraVendor.account!.id,
      partnerKind: "vendor",
      commissionBps: 1000,
    });

    // Server ignores spoofed paymentProvider="manual_momo"
    const koraOrder = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: koraVendor.account!.id,
      items: [{ id: koraDish.id, quantity: 1 }],
      paymentMode: "momo",
      paymentProvider: "manual_momo",
      notes: "",
      deliveryType: "handover_point",
    });
    expect(koraOrder.order.paymentProvider).toBe("korapay");
    expect(koraOrder.order.status).toBe("awaiting_payment");

    // Verified KoraPay payment retains GH¢10.00 and credits GH¢90.00 idempotently
    await notifyVendorAfterKorapayOrderPaid(koraOrder.order.id, `KPY-SPLIT-${suffixB}`);
    await notifyVendorAfterKorapayOrderPaid(koraOrder.order.id, `KPY-SPLIT-${suffixB}`);

    const portalToday = await getVendorPortalData(koraVendor.token);
    expect(portalToday.payoutMode).toBe("korapay_next_day");
    expect(portalToday.walletSummary?.pendingPesewas).toBe(9000);
    expect(portalToday.walletSummary?.availablePesewas).toBe(0);
    expect(portalToday.walletSummary?.totalCommissionRetainedPesewas).toBe(1000);
    expect(portalToday.walletEntries?.filter((e) => e.entryType === "order_credit").length).toBe(1);

    // Same-day withdrawal is rejected until next day
    await expect(
      requestVendorPayout(koraVendor.token, {
        vendorId: koraVendor.account!.id,
        momoNetwork: "telecel",
      }),
    ).rejects.toThrow("settles tomorrow");

    // Advance order to delivered and verify weekly commission statement excludes KoraPay order (no double-charge)
    await updateAdminOrder(adminSession.token, {
      orderId: koraOrder.order.id,
      status: "delivered",
    });
    const portalAfterDelivery = await getVendorPortalData(koraVendor.token);
    expect(portalAfterDelivery.commissionStatement?.amountDuePesewas ?? 0).toBe(0);

    // 3. Advance clock +25 hours so next-day settlement unlocks
    const futureMs = Date.now() + 25 * 60 * 60 * 1000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(futureMs);
    try {
      // Another vendor cannot withdraw from koraVendor's wallet
      await expect(
        requestVendorPayout(instantVendor.token, {
          vendorId: koraVendor.account!.id,
          momoNetwork: "telecel",
        }),
      ).rejects.toThrow();

      // Over-withdrawal rejected
      await expect(
        requestVendorPayout(koraVendor.token, {
          vendorId: koraVendor.account!.id,
          amountPesewas: 9001,
          momoNetwork: "telecel",
        }),
      ).rejects.toThrow();

      // Valid full withdrawal stays honestly "requested" (not auto-paid)
      const payout1 = await requestVendorPayout(koraVendor.token, {
        vendorId: koraVendor.account!.id,
        momoNetwork: "telecel",
      });
      expect(payout1.amountPesewas).toBe(9000);
      expect(payout1.status).toBe("requested");
      expect(payout1.feeBorneBy).toBe("platform");

      const portalAfterReq = await getVendorPortalData(koraVendor.token);
      expect(portalAfterReq.walletSummary?.availablePesewas).toBe(0);

      // Admin rejects payout -> GH¢90.00 refunded to available balance
      const rejected = await resolveAdminVendorPayout(adminSession.token, {
        payoutId: payout1.id,
        action: "reject",
        reason: "Temporary Telecel maintenance",
      });
      expect(rejected.status).toBe("cancelled");

      const portalAfterRefund = await getVendorPortalData(koraVendor.token);
      expect(portalAfterRefund.walletSummary?.availablePesewas).toBe(9000);

      // Vendor re-requests full GH¢90.00; Admin marks paid with GH¢1.50 platform-borne transfer fee
      const payout2 = await requestVendorPayout(koraVendor.token, {
        vendorId: koraVendor.account!.id,
        momoNetwork: "telecel",
      });
      const paid = await resolveAdminVendorPayout(adminSession.token, {
        payoutId: payout2.id,
        action: "mark_paid",
        providerReference: `TRF-${suffixB}`,
        transferFeePesewas: 150,
      });
      expect(paid.status).toBe("paid");
      expect(paid.amountPesewas).toBe(9000);
      expect(paid.platformTransferFeePesewas).toBe(150);

      const portalAfterPaid = await getVendorPortalData(koraVendor.token);
      expect(portalAfterPaid.walletSummary?.availablePesewas).toBe(0);
      expect(portalAfterPaid.walletSummary?.totalWithdrawnPesewas).toBe(9000);
      expect(portalAfterPaid.walletSummary?.totalEarnedNetPesewas).toBe(9000);

      const adminAfterPaid = await getAdminDashboardData(adminSession.token);
      expect(
        adminAfterPaid.vendorWalletOverview?.totalRetainedCommissionPesewas ?? 0,
      ).toBeGreaterThanOrEqual(1000);
      expect(
        adminAfterPaid.vendorWalletOverview?.totalPlatformTransferFeesPesewas ?? 0,
      ).toBeGreaterThanOrEqual(150);
      expect(adminAfterPaid.vendorWalletOverview?.netPlatformCommissionAfterFeesPesewas).toBe(
        (adminAfterPaid.vendorWalletOverview?.totalRetainedCommissionPesewas ?? 0) -
          (adminAfterPaid.vendorWalletOverview?.totalPlatformTransferFeesPesewas ?? 0),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("broadcasts vendor marketing spotlight via Email (Resend) & SMS (mNotify BMS) together and restricts to Admin", async () => {
    snapshotFiles();
    const { emailPayloads, smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffix = `71${String(Date.now()).slice(-5)}`;
    const { vendorSession, custSession } = await registerCustomerAndVendor(suffix, smsPayloads);

    await expect(
      broadcastVendorMarketingCampaign(custSession.token, {
        vendorId: vendorSession.account!.id,
      }),
    ).rejects.toThrow("Admin authentication required");

    const emailCountBefore = emailPayloads.length;
    const smsCountBefore = smsPayloads.length;

    const result = await broadcastVendorMarketingCampaign(adminSession.token, {
      vendorId: vendorSession.account!.id,
      headline: "Meet Chop Kitchen Today!",
      description: "Fresh <script>alert(1)</script> Jollof, sausage, and spicy waakye.",
    });

    expect(result.campaign.vendorId).toBe(vendorSession.account!.id);
    expect(result.campaign.headline).toBe("Meet Chop Kitchen Today!");
    expect(result.campaign.emailRecipientCount).toBeGreaterThanOrEqual(1);
    expect(result.campaign.emailSentCount).toBeGreaterThanOrEqual(1);
    expect(result.campaign.smsRecipientCount).toBeGreaterThanOrEqual(1);
    expect(result.campaign.smsChannel).toBe("notify");

    const dispatchedEmails = emailPayloads.slice(emailCountBefore);
    expect(dispatchedEmails.length).toBeGreaterThanOrEqual(1);
    const campaignEmail = dispatchedEmails[dispatchedEmails.length - 1]!;
    expect(campaignEmail.bcc).toContain(`customer+${suffix}@example.com`);
    expect(campaignEmail.html).toContain(`/vendors/${vendorSession.account!.id}`);
    expect(campaignEmail.html).not.toContain("<script>");
    expect(campaignEmail.html).toContain("&lt;script&gt;");

    const dispatchedSms = smsPayloads.slice(smsCountBefore);
    expect(dispatchedSms.length).toBeGreaterThanOrEqual(1);
    expect(dispatchedSms[dispatchedSms.length - 1]!.message).toContain(
      `/vendors/${vendorSession.account!.id}`,
    );

    const adminDash = await getAdminDashboardData(adminSession.token);
    expect(adminDash.marketingCampaigns?.some((c) => c.id === result.campaign.id)).toBe(true);
  });

  it("holds custom orders for itemized vendor quote before KoraPay checkout or kitchen acceptance", async () => {
    snapshotFiles();
    const { emailPayloads, smsPayloads } = setupMockResendAndMnotify();
    const suffix = `82${String(Date.now()).slice(-5)}`;
    const { vendorSession, custSession } = await registerCustomerAndVendor(suffix, smsPayloads);

    const smsBeforeOrder = smsPayloads.length;
    const customPlaced = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [
        {
          id: "custom-order-request",
          name: "Plain rice, Sausage, Egg",
          quantity: 1,
          price_pesewas: 2500,
          isCustom: true,
        },
      ],
      paymentMode: "momo",
      paymentProvider: "korapay",
      notes: "2 sausages + 1 fried egg",
      deliveryType: "handover_point",
    });

    expect(customPlaced.order.isCustomOrder).toBe(true);
    expect(customPlaced.order.customQuoteStatus).toBe("pending_vendor");
    expect(customPlaced.order.status).toBe("awaiting_payment");
    expect(customPlaced.order.momoConfirmed).toBe(false);

    // Vendor gets quote-needed SMS immediately so they see the request
    const vendorAlertSms = smsPayloads
      .slice(smsBeforeOrder)
      .find((s) => s.message.includes(customPlaced.order.orderNumber));
    expect(vendorAlertSms?.message).toContain("Custom order");
    expect(vendorAlertSms?.message).toContain("set item prices");

    // Kitchen cannot accept before customer pays the quote
    await expect(
      updateVendorConnectedOrder(vendorSession.token, {
        orderId: customPlaced.order.id,
        status: "accepted",
      }),
    ).rejects.toThrow();

    // Wait: KoraPay checkout must be blocked while pending_vendor
    await expect(
      beginCustomerOrderKorapay(custSession.token, {
        orderId: customPlaced.order.id,
        customerEmail: `customer+${suffix}@example.com`,
      }),
    ).rejects.toThrow();

    // Vendor submits itemized pricing -> calculates total GH¢40.00 (4000 pesewas) & notifies customer
    const emailBeforeQuote = emailPayloads.length;
    const smsBeforeQuote = smsPayloads.length;
    const quotedOrder = await submitVendorCustomOrderQuote(vendorSession.token, {
      orderId: customPlaced.order.id,
      quotePesewas: 100, // server recalculates strictly from breakdown items
      breakdown: [
        { name: "Plain rice", pricePesewas: 2000 },
        { name: "Sausage", pricePesewas: 1500 },
        { name: "Egg", pricePesewas: 500 },
      ],
      note: "2 sausages + 1 egg",
    });

    expect(quotedOrder.customQuoteStatus).toBe("quoted");
    expect(quotedOrder.customQuotePesewas).toBe(4000);
    expect(quotedOrder.customQuoteBreakdown).toHaveLength(3);

    // Allow microtask/void notification promises to flush cleanly
    await new Promise((r) => setTimeout(r, 25));
    expect(smsPayloads.slice(smsBeforeQuote).some((s) => s.message.includes("GH¢40.00"))).toBe(
      true,
    );
    expect(emailPayloads.slice(emailBeforeQuote).some((e) => e.html?.includes("Plain rice"))).toBe(
      true,
    );

    // Still blocked until customer actually pays via KoraPay
    await expect(
      updateVendorConnectedOrder(vendorSession.token, {
        orderId: customPlaced.order.id,
        status: "accepted",
      }),
    ).rejects.toThrow();

    // Verified KoraPay webhook payment locks quoted total (4000 pesewas), approves quote, and moves order to placed
    const paidRes = await notifyVendorAfterKorapayOrderPaid(
      customPlaced.order.id,
      `KPY-CUSTOM-${suffix}`,
    );
    expect(paidRes.notified).toBe(true);

    const acceptedCustom = await updateVendorConnectedOrder(vendorSession.token, {
      orderId: customPlaced.order.id,
      status: "accepted",
    });
    expect(acceptedCustom.status).toBe("accepted");
    expect(acceptedCustom.foodTotalPesewas).toBe(4000);
    expect(acceptedCustom.customQuoteStatus).toBe("approved");
  });

  it("blocks pending vendors from customer orders and allows Admin to delete a vendor", async () => {
    snapshotFiles();
    const { smsPayloads } = setupMockResendAndMnotify();
    const adminSession = await signInAsTestAdmin();
    const suffix = `93${String(Date.now()).slice(-5)}`;

    const vPhone = `59${suffix}`;
    await requestSmsOtp({ role: "vendor", fullName: `Gate Kitchen ${suffix}`, phone: vPhone });
    const vOtp = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const vSession = await verifySmsOtp({
      role: "vendor",
      fullName: `Gate Kitchen ${suffix}`,
      phone: vPhone,
      code: vOtp,
    });
    const dish = await createVendorMenuItem(vSession.token, {
      vendorId: vSession.account!.id,
      name: `Hidden Special ${suffix}`,
      pricePesewas: 3500,
    });

    const cPhone = `20${suffix}`;
    await requestSmsOtp({ role: "customer", fullName: `Gate Diner ${suffix}`, phone: cPhone });
    const cOtp = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const cSession = await verifySmsOtp({
      role: "customer",
      fullName: `Gate Diner ${suffix}`,
      phone: cPhone,
      code: cOtp,
    });

    const catalogWhilePending = await getSyncedCatalog();
    expect(catalogWhilePending.vendors.some((v) => v.id === vSession.account!.id)).toBe(false);

    await expect(
      placeConnectedOrderAndNotify(cSession.token, {
        vendorId: vSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
      }),
    ).rejects.toThrow("awaiting Admin approval");

    await updatePartnerManagement(adminSession.token, {
      partnerId: vSession.account!.id,
      partnerKind: "vendor",
      status: "active",
    });
    const catalogApproved = await getSyncedCatalog();
    expect(catalogApproved.vendors.some((v) => v.id === vSession.account!.id)).toBe(true);

    const deleted = await deleteVendorAdmin(adminSession.token, vSession.account!.id);
    expect(deleted.ok).toBe(true);

    const catalogAfterDelete = await getSyncedCatalog();
    expect(catalogAfterDelete.vendors.some((v) => v.id === vSession.account!.id)).toBe(false);
    expect(catalogAfterDelete.items.some((i) => i.id === dish.id)).toBe(false);
  });
});

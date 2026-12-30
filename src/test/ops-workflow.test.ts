import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAdminTotpStatus,
  requestSmsOtp,
  resetAdminTotpWithPasscode,
  saveAccountOnboarding,
  verifyAdminTotpLogin,
  verifySmsOtp,
} from "@/lib/auth.server";
import {
  advanceCourierOrderStatus,
  claimCourierOrder,
  createVendorMenuItem,
  getAdminDashboardData,
  getCourierPortalData,
  getMyConnectedOrders,
  getPublicOpsConfig,
  getSyncedCatalog,
  manageCourierSecurity,
  markCourierOrderDelivered,
  notifyVendorAfterKorapayOrderPaid,
  placeConnectedOrderAndNotify,
  setCourierOnlineStatus,
  submitCourierIdentityVerification,
  updateAdminSettings,
  updatePartnerManagement,
  updateVendorConnectedOrder,
  uploadCourierProfilePhoto,
} from "@/lib/ops.server";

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
}

async function signInAsTestAdmin() {
  process.env["ADMIN_PASSCODE"] = "AdminTestRecovery!99";
  const initialStatus = await getAdminTotpStatus();
  const status = initialStatus.enrolled
    ? await resetAdminTotpWithPasscode({
        username: "admin",
        passcode: "AdminTestRecovery!99",
      })
    : initialStatus;
  const code = generateCurrentTotp(status.setup!.manualKey);
  return verifyAdminTotpLogin({ username: "admin", code });
}

describe("Courier approval security, admin notifications & ready-order SMS dispatch", () => {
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
  });

  it("keeps catalog and operations free of demo vendors, orders, and couriers by default", async () => {
    snapshotFiles();
    const catalog = await getSyncedCatalog();
    expect(catalog.vendors.some((v) => ["efua", "waakye", "mama", "grill"].includes(v.id))).toBe(
      false,
    );
    const opsConfig = await getPublicOpsConfig();
    expect(opsConfig.extraVendors.some((v) => v.source === "seed")).toBe(false);
  });

  it("sets new couriers to pending approval, notifies Admin via email & SMS, and only alerts approved couriers when orders hit Ready", async () => {
    snapshotFiles();

    const adminSession = await signInAsTestAdmin();
    updateAdminSettings(adminSession.token, {
      adminNotificationEmail: "ops@chopify.shop",
      adminNotificationPhone: "0240007777",
    });

    process.env["RESEND_API_KEY"] = "re_test_key";
    process.env["RESEND_FROM_EMAIL"] = "Chopify <hello@chopify.gh>";
    process.env["MNOTIFY_BMS_API_KEY"] = "mnotify_test_key";

    const emailPayloads: Array<{ to: string[]; subject: string; text?: string }> = [];
    const smsPayloads: Array<{ recipient: string[]; message: string }> = [];

    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("api.resend.com/emails")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          to: string[];
          subject: string;
          text?: string;
        };
        emailPayloads.push(body);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ id: "email_ok" }),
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
              summary: { _id: "camp_1", credit_left: 500 },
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

    // 1. Register Courier A (temporary OTP -> full onboarding)
    const suffix = String(Date.now()).slice(-7);
    const courierAPhone = `24${suffix}`;
    const courierOtp = await requestSmsOtp({
      role: "courier",
      fullName: "Kweku Rider A",
      phone: courierAPhone,
    });
    // Temporarily fetch preview code wasn't returned because MNOTIFY_BMS_API_KEY is set — wait:
    // we passed live mNotify mock, so capture OTP from smsPayloads!
    expect(smsPayloads.length).toBe(1);
    const otpMatchA = /\b(\d{6})\b/.exec(smsPayloads[0]!.message);
    expect(otpMatchA).toBeTruthy();

    const courierTempA = await verifySmsOtp({
      role: "courier",
      fullName: "Kweku Rider A",
      phone: courierAPhone,
      code: otpMatchA![1]!,
    });

    await saveAccountOnboarding(courierTempA.token, {
      email: `ridera+${suffix}@example.com`,
      newPassword: "RiderPassword!12",
      courierProfile: {
        vehicleType: "motorbike",
        plateNumber: "M-25-GR 1001",
        ghanaCardId: "GHA-111222333-4",
        momoNumber: `0${courierAPhone}`,
        guarantorName: "Kwabena Guarantor",
        guarantorPhone: "0201112222",
        preferredZone: "Parliament House",
        orientationAccepted: true,
      },
    });

    // Verify Admin received both Email & SMS alerts about pending courier
    expect(
      emailPayloads.some(
        (e) => e.to.includes("ops@chopify.shop") && e.subject.includes("Kweku Rider A"),
      ),
    ).toBe(true);
    expect(
      smsPayloads.some(
        (s) =>
          s.recipient.includes("0240007777") &&
          s.message.includes("Kweku Rider A") &&
          s.message.includes("in-person verification"),
      ),
    ).toBe(true);

    // Verify Admin dashboard sees Courier A as pending & Courier A cannot see runs/alerts yet
    const adminDash1 = await getAdminDashboardData(adminSession.token);
    const courierARow = adminDash1.couriers.find((c) => c.id === courierTempA.account!.id);
    expect(courierARow?.status).toBe("pending");

    const blockedPortal = await getCourierPortalData(courierTempA.token);
    expect(blockedPortal.courierStatus).toBe("pending");
    expect(blockedPortal.orders).toEqual([]);
    expect(blockedPortal.smsAlerts).toEqual([]);

    // 2. Register Vendor + Dish + Customer + Place Order
    const vPhone = `55${suffix}`;
    await requestSmsOtp({ role: "vendor", fullName: "Accra Kitchen", phone: vPhone });
    const vOtpCode = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const vendorSession = await verifySmsOtp({
      role: "vendor",
      fullName: "Accra Kitchen",
      phone: vPhone,
      code: vOtpCode,
    });
    await saveAccountOnboarding(vendorSession.token, {
      email: `vendor+${suffix}@example.com`,
      newPassword: "VendorPass!12",
      vendorProfile: {
        shopName: "Accra Real Kitchen",
        shopDescription: "Fresh lunch",
        cuisine: "Ghanaian",
        momoNumber: `0${vPhone}`,
        momoAccountName: "Accra Real Kitchen",
        menuMode: "daily",
        dailyCapacity: 50,
        openingHours: "08:00 - 15:00",
        ghanaCardId: "GHA-999888777-1",
        hygieneCertNumber: "FDA-99",
        hygieneCertExpiry: "2027-01-01",
        shopAddress: "Osu Oxford Street, Accra",
        shopPlaceId: "p-osu",
        shopLat: 5.556,
        shopLng: -0.18,
        priceParityDeclared: true,
      },
    });
    await updatePartnerManagement(adminSession.token, {
      partnerId: vendorSession.account!.id,
      partnerKind: "vendor",
      status: "active",
    });
    const dish = await createVendorMenuItem(vendorSession.token, {
      vendorId: vendorSession.account!.id,
      name: "Special Jollof",
      pricePesewas: 4000,
    });

    const cPhone = `54${suffix}`;
    await requestSmsOtp({ role: "customer", fullName: "Ama Customer", phone: cPhone });
    const cOtpCode = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const custSession = await verifySmsOtp({
      role: "customer",
      fullName: "Ama Customer",
      phone: cPhone,
      code: cOtpCode,
    });

    const placed = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
    });

    // Pending courier CANNOT claim order!
    await expect(claimCourierOrder(courierTempA.token, placed.order.id)).rejects.toThrow(
      "awaiting Ghana Card verification and Admin approval",
    );

    // Approval requires Ghana Card / NIA verification, NOT a pre-deposited Security Bond.
    await expect(
      updatePartnerManagement(adminSession.token, {
        partnerId: courierTempA.account!.id,
        partnerKind: "courier",
        status: "active",
      }),
    ).rejects.toThrow("Ghana Card (NIA check)");
    await submitCourierIdentityVerification(courierTempA.token);
    await manageCourierSecurity(adminSession.token, {
      courierId: courierTempA.account!.id,
      action: "verify_liveness",
      note: "Ghana Card checked against NIA & courier briefed.",
    });

    // Admin can now approve Courier A BEFORE they post their Security Bond.
    await updatePartnerManagement(adminSession.token, {
      partnerId: courierTempA.account!.id,
      partnerKind: "courier",
      status: "active",
    });

    // Approved courier STILL cannot claim delivery runs until Security Bond is posted.
    await expect(claimCourierOrder(courierTempA.token, placed.order.id)).rejects.toThrow(
      "Security Bond required",
    );

    // Once Security Bond is deposited/confirmed, runs unlock.
    await manageCourierSecurity(adminSession.token, {
      courierId: courierTempA.account!.id,
      action: "confirm_bond",
      amountPesewas: 1500,
      reference: `bond-${suffix}`,
    });
    const officeOrder = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "momo",
      notes: "",
      deliveryType: "office",
      officeAddress: "Job 600, 4th Floor",
    });
    await notifyVendorAfterKorapayOrderPaid(officeOrder.order.id, `KPY-OFF-${suffix}`);
    await updateVendorConnectedOrder(vendorSession.token, {
      orderId: officeOrder.order.id,
      status: "ready",
    });
    await expect(claimCourierOrder(courierTempA.token, officeOrder.order.id)).rejects.toThrow(
      "verified gate handovers before claiming office deliveries",
    );
    expect(
      smsPayloads.some(
        (sms) =>
          sms.recipient.includes(courierTempA.account!.phone) &&
          sms.message.includes(officeOrder.order.orderNumber),
      ),
    ).toBe(false);

    const courierBPhone = `27${suffix}`;
    await requestSmsOtp({ role: "courier", fullName: "Pending Rider B", phone: courierBPhone });
    const otpCodeB = /\b(\d{6})\b/.exec(smsPayloads[smsPayloads.length - 1]!.message)![1]!;
    const courierTempB = await verifySmsOtp({
      role: "courier",
      fullName: "Pending Rider B",
      phone: courierBPhone,
      code: otpCodeB,
    });
    await saveAccountOnboarding(courierTempB.token, {
      email: `riderb+${suffix}@example.com`,
      newPassword: "RiderPassword!99",
      courierProfile: {
        vehicleType: "motorbike",
        plateNumber: "M-25-GR 9999",
        ghanaCardId: "GHA-555444333-2",
        momoNumber: `0${courierBPhone}`,
        guarantorName: "Kojo Guarantor",
        guarantorPhone: "0203334444",
        preferredZone: "Ridge",
        orientationAccepted: true,
      },
    });

    // 4. Offline courier MUST NOT receive ready-for-delivery SMS until marked Online
    //    (customer still receives their Ready status notification).
    const offlineOrder = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "Offline check",
      deliveryType: "handover_point",
    });
    const smsCountBeforeOfflineReady = smsPayloads.length;
    await updateVendorConnectedOrder(vendorSession.token, {
      orderId: offlineOrder.order.id,
      status: "ready",
    });
    const offlineReadyBatch = smsPayloads.slice(smsCountBeforeOfflineReady);
    expect(offlineReadyBatch.filter((p) => p.message.includes("READY FOR DELIVERY")).length).toBe(
      0,
    );
    expect(offlineReadyBatch.some((p) => p.message.includes("is ready for courier pickup"))).toBe(
      true,
    );

    // Toggle Courier A Online -> now marking placed ready dispatches SMS to Courier A ONLY (skipping pending Courier B)
    // plus the customer's Ready status alert.
    const onlineState = await setCourierOnlineStatus(courierTempA.token, { isOnline: true });
    expect(onlineState.isOnline).toBe(true);

    const smsCountBeforeReady = smsPayloads.length;
    await updateVendorConnectedOrder(vendorSession.token, {
      orderId: placed.order.id,
      status: "ready",
    });

    const readySmsBatch = smsPayloads.slice(smsCountBeforeReady);
    const courierDispatchBatch = readySmsBatch.filter((p) =>
      p.message.includes("READY FOR DELIVERY"),
    );
    expect(courierDispatchBatch.length).toBe(1);
    expect(courierDispatchBatch[0]!.message).toContain(placed.order.orderNumber);
    expect(courierDispatchBatch[0]!.recipient).toContain(`0${courierAPhone}`);
    expect(courierDispatchBatch[0]!.recipient).not.toContain(`0${courierBPhone}`);
    expect(readySmsBatch.some((p) => p.message.includes("is ready for courier pickup"))).toBe(true);

    // Courier A uploads a profile photo (valid PNG) -> converted to low-data WebP; invalid payloads are rejected
    const tinyPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    await expect(
      uploadCourierProfilePhoto(courierTempA.token, {
        fileName: "bad.svg",
        contentType: "image/svg+xml",
        base64Data: tinyPngBase64,
      }),
    ).rejects.toThrow("Upload a JPG, PNG, WebP, or GIF portrait photo.");

    await expect(
      uploadCourierProfilePhoto(courierTempA.token, {
        fileName: "spoof.png",
        contentType: "image/png",
        base64Data: Buffer.from("not-really-a-png-file").toString("base64"),
      }),
    ).rejects.toThrow("not a valid JPG, PNG, WebP, or GIF image");

    const uploadedPhoto = await uploadCourierProfilePhoto(courierTempA.token, {
      fileName: "rider-a.png",
      contentType: "image/png",
      base64Data: tinyPngBase64,
    });
    expect(uploadedPhoto.contentType).toBe("image/webp");
    expect(uploadedPhoto.photoUrl).toContain("data:image/webp;base64,");
    expect(uploadedPhoto.account?.courierProfile?.profilePhotoUrl).toBe(uploadedPhoto.photoUrl);

    // Approved Courier A can now see and claim the ready order (stays "ready" until picked up)
    const activePortalA = await getCourierPortalData(courierTempA.token);
    expect(activePortalA.courierStatus).toBe("active");
    expect(activePortalA.orders.some((o) => o.id === placed.order.id)).toBe(true);
    expect(activePortalA.orders.some((o) => o.id === officeOrder.order.id)).toBe(false);
    const availableOrder = activePortalA.orders.find((o) => o.id === placed.order.id)!;
    expect(availableOrder.handoverCode).toBe("");
    expect(availableOrder.customerPhone).toBe("");
    expect(availableOrder.dropPoint).toBe("Gate handover");
    expect(readySmsBatch[0]!.message).not.toContain(cPhone);
    expect(readySmsBatch[0]!.message).not.toContain("Job 600");

    const claimed = await claimCourierOrder(courierTempA.token, placed.order.id);
    expect(claimed.assignedCourierId).toBe(courierTempA.account!.id);
    expect(claimed.assignedCourierPhotoUrl).toBe(uploadedPhoto.photoUrl);
    expect(claimed.status).toBe("ready");
    const assignedOrder = (await getCourierPortalData(courierTempA.token)).orders.find(
      (o) => o.id === placed.order.id,
    );
    expect(assignedOrder?.handoverCode).toBe("");

    // Courier cannot tap Delivered before marking Package picked up
    await expect(
      markCourierOrderDelivered(courierTempA.token, { orderId: placed.order.id }),
    ).rejects.toThrow("Tap Package picked up first");

    // Courier taps "Package picked up"
    const picked = await advanceCourierOrderStatus(courierTempA.token, {
      orderId: placed.order.id,
      status: "picked_up",
    });
    expect(picked.order.status).toBe("picked_up");

    // Customer sees courier's face photo and picked_up status
    const customerOrdersInTransit = await getMyConnectedOrders(custSession.token);
    const trackedOrder = customerOrdersInTransit.find((o) => o.id === placed.order.id);
    expect(trackedOrder?.status).toBe("picked_up");
    expect(trackedOrder?.assignedCourierPhotoUrl).toBe(uploadedPhoto.photoUrl);

    // Courier taps "Delivered" with customer's 4-digit PIN
    const delivered = await markCourierOrderDelivered(courierTempA.token, {
      orderId: placed.order.id,
      code: placed.order.handoverCode,
    });
    expect(delivered.order.status).toBe("delivered");
    expect(delivered.order.deliveryProofMethod).toBe("pin");
  });

  it("charges GH¢5.00 for 12–1 PM break orders and recalculates pooled outside-break fees (8 -> 7 -> 6 GHS)", async () => {
    snapshotFiles();
    const adminSession = await signInAsTestAdmin();
    updateAdminSettings(adminSession.token, { deliveryFeePesewas: 500 });
    const suffix = String(Date.now()).slice(-7);

    const vPhone = `56${suffix}`;
    const vOtp = await requestSmsOtp({ role: "vendor", fullName: "Pool Kitchen", phone: vPhone });
    const vendorSession = await verifySmsOtp({
      role: "vendor",
      fullName: "Pool Kitchen",
      phone: vPhone,
      code: vOtp.previewCode!,
    });
    await saveAccountOnboarding(vendorSession.token, {
      email: `pool-vendor+${suffix}@example.com`,
      newPassword: "VendorPass!12",
      vendorProfile: {
        shopName: "Pool Kitchen",
        shopDescription: "Fresh lunch",
        cuisine: "Ghanaian",
        momoNumber: `0${vPhone}`,
        momoAccountName: "Pool Kitchen",
        menuMode: "daily",
        dailyCapacity: 50,
        openingHours: "08:00 - 16:00",
        ghanaCardId: "GHA-123456789-0",
        hygieneCertNumber: "FDA-55",
        hygieneCertExpiry: "2027-01-01",
        shopAddress: "Osu, Accra",
        shopPlaceId: "p-osu-2",
        shopLat: 5.556,
        shopLng: -0.18,
        priceParityDeclared: true,
      },
    });
    await updatePartnerManagement(adminSession.token, {
      partnerId: vendorSession.account!.id,
      partnerKind: "vendor",
      status: "active",
    });
    const dish = await createVendorMenuItem(vendorSession.token, {
      vendorId: vendorSession.account!.id,
      name: "Banku & Tilapia",
      pricePesewas: 4500,
    });

    const cPhone = `57${suffix}`;
    const cOtp = await requestSmsOtp({ role: "customer", fullName: "Kwame Tester", phone: cPhone });
    const custSession = await verifySmsOtp({
      role: "customer",
      fullName: "Kwame Tester",
      phone: cPhone,
      code: cOtp.previewCode!,
    });

    // Standard break order costs GH¢5.00 (500 pesewas)
    const breakOrder = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
      deliveryWindow: "break",
    });
    expect(breakOrder.order.deliveryFeePesewas).toBe(500);

    // Reject outside-break order with a time inside 12:00 PM - 1:00 PM
    await expect(
      placeConnectedOrderAndNotify(custSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
        deliveryWindow: "outside_break",
        requestedDeliveryTime: "12:30 PM",
      }),
    ).rejects.toThrow("12:00 PM – 1:00 PM break");

    // Orders 1..3 outside break -> GH¢8.00 each (800 pesewas)
    const outsideIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await placeConnectedOrderAndNotify(custSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
        deliveryWindow: "outside_break",
        requestedDeliveryTime: "2:00 PM",
      });
      outsideIds.push(res.order.id);
      expect(res.order.deliveryFeePesewas).toBe(800);
    }

    // 4th outside-break order drops pool to GH¢7.00 each (700 pesewas)
    const fourth = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 1 }],
      paymentMode: "cash",
      notes: "",
      deliveryType: "handover_point",
      deliveryWindow: "outside_break",
      requestedDeliveryTime: "2:30 PM",
    });
    outsideIds.push(fourth.order.id);
    expect(fourth.order.deliveryFeePesewas).toBe(700);

    const ordersAfterFour = await getMyConnectedOrders(custSession.token);
    for (const id of outsideIds) {
      expect(ordersAfterFour.find((o) => o.id === id)?.deliveryFeePesewas).toBe(700);
    }

    // Orders 5..7 drop pool to GH¢6.00 each (600 pesewas)
    for (let i = 4; i < 7; i++) {
      const res = await placeConnectedOrderAndNotify(custSession.token, {
        vendorId: vendorSession.account!.id,
        items: [{ id: dish.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
        deliveryWindow: "outside_break",
        requestedDeliveryTime: "3:00 PM",
      });
      outsideIds.push(res.order.id);
    }

    const ordersAfterSeven = await getMyConnectedOrders(custSession.token);
    for (const id of outsideIds) {
      expect(ordersAfterSeven.find((o) => o.id === id)?.deliveryFeePesewas).toBe(600);
    }
    expect(ordersAfterSeven.find((o) => o.id === breakOrder.order.id)?.deliveryFeePesewas).toBe(
      500,
    );
  });
});

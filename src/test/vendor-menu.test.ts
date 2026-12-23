import { createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getGhanaWeekdayKey,
  isItemScheduledForDay,
  resolveDishImage,
  type WeekdayKey,
} from "@/lib/catalog";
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
  deleteVendorMenuItem,
  getSyncedCatalog,
  placeConnectedOrderAndNotify,
  sendVendorA6TicketEmail,
  updatePartnerManagement,
  updateVendorMenuItem,
  updateVendorMenuSchedule,
  uploadVendorDishImage,
} from "@/lib/ops.server";

const AUTH_FILE = path.resolve(process.cwd(), ".data", "chopify-auth.json");
const OPS_FILE = path.resolve(process.cwd(), ".data", "chopify-ops.json");

let authSnapshot: string | null = null;
let hadAuthSnapshot = false;
let opsSnapshot: string | null = null;
let hadOpsSnapshot = false;

function snapshotFiles() {
  hadAuthSnapshot = fs.existsSync(AUTH_FILE);
  authSnapshot = hadAuthSnapshot ? fs.readFileSync(AUTH_FILE, "utf8") : null;
  hadOpsSnapshot = fs.existsSync(OPS_FILE);
  opsSnapshot = hadOpsSnapshot ? fs.readFileSync(OPS_FILE, "utf8") : null;
}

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

async function signInAsTestAdmin() {
  process.env["ADMIN_PASSCODE"] = "AdminMenuTest!99";
  const initialStatus = await getAdminTotpStatus();
  const status = initialStatus.enrolled
    ? await resetAdminTotpWithPasscode({
        username: "admin",
        passcode: "AdminMenuTest!99",
      })
    : initialStatus;
  const code = generateCurrentTotp(status.setup!.manualKey);
  return verifyAdminTotpLogin({ username: "admin", code });
}

describe("Vendor menu item management", () => {
  afterEach(() => {
    delete process.env["ADMIN_PASSCODE"];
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

  it("allows an authenticated vendor to create and update dishes on their own kitchen", async () => {
    snapshotFiles();
    const suffix = String(Date.now()).slice(-7);
    const phone = `24${suffix}`;

    const otp = await requestSmsOtp({
      role: "vendor",
      fullName: "Chef Ama",
      phone,
    });
    const session = await verifySmsOtp({
      role: "vendor",
      fullName: "Chef Ama",
      phone,
      code: otp.previewCode!,
    });

    const created = await createVendorMenuItem(session.token, {
      vendorId: session.account!.id,
      name: "Red-Red & Plantain",
      pricePesewas: 3800,
    });

    expect(created.vendor_id).toBe(session.account!.id);
    expect(created.name).toBe("Red-Red & Plantain");
    expect(created.price_pesewas).toBe(3800);

    await updateVendorMenuItem(session.token, {
      itemId: created.id,
      available: false,
      pricePesewas: 4200,
      stockLimit: 25,
    });

    const catalogPending = await getSyncedCatalog();
    expect(catalogPending.vendors.some((v) => v.id === session.account!.id)).toBe(false);

    const adminSession = await signInAsTestAdmin();
    await updatePartnerManagement(adminSession.token, {
      partnerId: session.account!.id,
      partnerKind: "vendor",
      status: "active",
    });

    const catalog = await getSyncedCatalog();
    expect(catalog.vendors.some((v) => v.id === session.account!.id)).toBe(true);
    const syncedItem = catalog.items.find((i) => i.id === created.id);
    expect(syncedItem?.available).toBe(false);
    expect(syncedItem?.price_pesewas).toBe(4200);
    expect(syncedItem?.stock_limit).toBe(25);

    const deleted = await deleteVendorMenuItem(session.token, created.id);
    expect(deleted.ok).toBe(true);
    const catalogAfterDelete = await getSyncedCatalog();
    expect(catalogAfterDelete.items.some((i) => i.id === created.id)).toBe(false);
  });

  it("blocks unauthenticated or cross-vendor menu item creation", async () => {
    snapshotFiles();
    await expect(
      createVendorMenuItem(null, {
        vendorId: "efua",
        name: "Unauthorized Dish",
        pricePesewas: 2500,
      }),
    ).rejects.toThrow("Sign in as a Vendor");

    const suffix = String(Date.now() + 31).slice(-7);
    const otp = await requestSmsOtp({
      role: "vendor",
      fullName: "Vendor One",
      phone: `55${suffix}`,
    });
    const session = await verifySmsOtp({
      role: "vendor",
      fullName: "Vendor One",
      phone: `55${suffix}`,
      code: otp.previewCode!,
    });

    await expect(
      createVendorMenuItem(session.token, {
        vendorId: "other-vendor-id",
        name: "Other Dish",
        pricePesewas: 2500,
      }),
    ).rejects.toThrow("your own kitchen");
  });

  it("enforces weekly day-of-week menus on catalog & checkout and resolves uploaded images", async () => {
    snapshotFiles();
    const suffix = String(Date.now() + 77).slice(-7);
    const otp = await requestSmsOtp({
      role: "vendor",
      fullName: "Mikeden Chef",
      phone: `20${suffix}`,
    });
    const session = await verifySmsOtp({
      role: "vendor",
      fullName: "Mikeden Chef",
      phone: `20${suffix}`,
      code: otp.previewCode!,
    });

    const vendorId = session.account!.id;
    await updateVendorMenuSchedule(session.token, { vendorId, menuMode: "weekly" });

    const todayKey = getGhanaWeekdayKey();
    const otherDayKey: WeekdayKey = todayKey === "mon" ? "tue" : "mon";

    // Upload a tiny 1x1 PNG
    const tinyPng =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const uploaded = await uploadVendorDishImage(session.token, {
      vendorId,
      fileName: "waakye-plate.png",
      contentType: "image/png",
      base64Data: tinyPng,
    });
    expect(uploaded.bucket).toBe("menu-images");
    expect(uploaded.contentType).toBe("image/webp");
    expect(uploaded.imageUrl).toContain("data:image/webp;base64,");
    expect(uploaded.imageUrl.length).toBeGreaterThan(10);
    expect(resolveDishImage(uploaded.imageUrl)).toBe(uploaded.imageUrl);
    expect(resolveDishImage("https://example.com/food.webp")).toBe("https://example.com/food.webp");

    const dishToday = await createVendorMenuItem(session.token, {
      vendorId,
      name: "Special Today Rice",
      pricePesewas: 4000,
      imageKey: uploaded.imageUrl,
      availableDays: [todayKey],
    });
    const dishOffDay = await createVendorMenuItem(session.token, {
      vendorId,
      name: "Tomorrow Only Banku",
      pricePesewas: 5000,
      availableDays: [otherDayKey],
    });

    const adminSession = await signInAsTestAdmin();
    await updatePartnerManagement(adminSession.token, {
      partnerId: vendorId,
      partnerKind: "vendor",
      status: "active",
    });

    const catalog = await getSyncedCatalog();
    expect(catalog.vendorSchedules[vendorId]).toBe("weekly");
    expect(
      isItemScheduledForDay({
        menuMode: "weekly",
        itemDays: catalog.itemDays[dishToday.id],
        dayKey: todayKey,
      }),
    ).toBe(true);
    expect(
      isItemScheduledForDay({
        menuMode: "weekly",
        itemDays: catalog.itemDays[dishOffDay.id],
        dayKey: todayKey,
      }),
    ).toBe(false);

    await expect(
      placeConnectedOrderAndNotify(null, {
        vendorId,
        items: [{ id: dishOffDay.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
      }),
    ).rejects.toThrow("Sign in to place an order.");

    const customerPhone = `55${String(Date.now() + 33).slice(-7)}`;
    const customerOtp = await requestSmsOtp({
      role: "customer",
      fullName: "Schedule Test Customer",
      phone: customerPhone,
    });
    const customerSession = await verifySmsOtp({
      role: "customer",
      fullName: "Schedule Test Customer",
      phone: customerPhone,
      code: customerOtp.previewCode!,
    });

    await expect(
      placeConnectedOrderAndNotify(customerSession.token, {
        vendorId,
        items: [{ id: dishOffDay.id, quantity: 1 }],
        paymentMode: "cash",
        notes: "",
        deliveryType: "handover_point",
      }),
    ).rejects.toThrow("not scheduled for today's");
  });

  it("emails compact A6 tickets to registered vendor and customer addresses", async () => {
    snapshotFiles();
    const baseSuffix = String(Date.now() + 91).slice(-7);
    const vendorPhone = `24${baseSuffix}`;
    const custPhone = `54${baseSuffix}`;

    const vendorOtp = await requestSmsOtp({
      role: "vendor",
      fullName: "Mikeden Owner",
      phone: vendorPhone,
    });
    const vendorSession = await verifySmsOtp({
      role: "vendor",
      fullName: "Mikeden Owner",
      phone: vendorPhone,
      code: vendorOtp.previewCode!,
    });
    await saveAccountOnboarding(vendorSession.token, {
      email: "mikeden@chopify.gh",
      newPassword: "Password123!",
      vendorProfile: {
        shopName: "Mikeden",
        shopDescription: "Fresh Ghanaian lunch",
        cuisine: "Local",
        momoNumber: `0${vendorPhone}`,
        momoAccountName: "Mikeden",
        menuMode: "daily",
        dailyCapacity: 40,
        openingHours: "08:00 - 15:00",
        ghanaCardId: "GHA-111111111-1",
        hygieneCertNumber: "FDA-100",
        hygieneCertExpiry: "2027-01-01",
        shopAddress: "Osu, Accra",
        shopPlaceId: "place-1",
        shopLat: 5.554,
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

    const custOtp = await requestSmsOtp({
      role: "customer",
      fullName: "Kofi Mensah",
      phone: custPhone,
    });
    const custSession = await verifySmsOtp({
      role: "customer",
      fullName: "Kofi Mensah",
      phone: custPhone,
      code: custOtp.previewCode!,
    });
    await saveAccountOnboarding(custSession.token, {
      email: "kofi@parliament.gh",
      newPassword: "Password123!",
    });

    const dish = await createVendorMenuItem(vendorSession.token, {
      vendorId: vendorSession.account!.id,
      name: "Mikeden Jollof",
      pricePesewas: 3500,
    });

    const placed = await placeConnectedOrderAndNotify(custSession.token, {
      vendorId: vendorSession.account!.id,
      items: [{ id: dish.id, quantity: 2 }],
      paymentMode: "momo",
      notes: "Extra shito",
      deliveryType: "handover_point",
    });

    const vendorEmailRes = await sendVendorA6TicketEmail(vendorSession.token, {
      vendorId: vendorSession.account!.id,
      recipientType: "vendor",
      orderId: placed.order.id,
    });
    expect(vendorEmailRes.to).toBe("mikeden@chopify.gh");

    const custEmailRes = await sendVendorA6TicketEmail(vendorSession.token, {
      vendorId: vendorSession.account!.id,
      recipientType: "customer",
      orderId: placed.order.id,
    });
    expect(custEmailRes.to).toBe("kofi@parliament.gh");
  });
});

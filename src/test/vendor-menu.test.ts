import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  getGhanaWeekdayKey,
  isItemScheduledForDay,
  resolveDishImage,
  type WeekdayKey,
} from "@/lib/catalog";
import { requestSmsOtp, saveAccountOnboarding, verifySmsOtp } from "@/lib/auth.server";
import {
  createVendorMenuItem,
  getSyncedCatalog,
  placeConnectedOrderAndNotify,
  sendVendorA6TicketEmail,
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

describe("Vendor menu item management", () => {
  afterEach(() => {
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

    const catalog = await getSyncedCatalog();
    expect(catalog.vendors.some((v) => v.id === session.account!.id)).toBe(true);
    const syncedItem = catalog.items.find((i) => i.id === created.id);
    expect(syncedItem?.available).toBe(false);
    expect(syncedItem?.price_pesewas).toBe(4200);
    expect(syncedItem?.stock_limit).toBe(25);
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

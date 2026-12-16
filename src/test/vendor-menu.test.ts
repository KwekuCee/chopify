import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { requestSmsOtp, verifySmsOtp } from "@/lib/auth.server";
import { createVendorMenuItem, getSyncedCatalog, updateVendorMenuItem } from "@/lib/ops.server";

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
});

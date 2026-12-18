import { describe, it, expect } from "vitest";
import {
  money,
  foodSubtotal,
  refundFee,
  canAcceptRun,
  commission,
  canPayCash,
  DELIVERY_FEE_PESEWAS,
  RIDER_MIN_ONLINE_PESEWAS,
  riderRunServiceCharge,
  riderRunDeliveryCash,
  riderNetEarnings,
  computeRiderLedgerBalance,
  canAssignCodRun,
  calculateVendorStatement,
  isPriceParityWarning,
  outsideBreakDeliveryFeePesewas,
  isTimeInBreakWindow,
} from "@/lib/money";
import { BRAND_NAME, getVendorMenuSchedule, splitBrandParts } from "@/lib/catalog";
import { resolveSubdomainRole } from "@/lib/portal";

describe("Chopify business rules", () => {
  it("uses Chopify as the centralized brand name and splits wordmark parts cleanly", () => {
    expect(BRAND_NAME).toBe("Chopify");
    expect(splitBrandParts("Chopify")).toEqual({ primary: "Chop", accent: "ify" });
  });
  it("shows Today's menu for daily kitchens and On the menu for weekly kitchens", () => {
    expect(getVendorMenuSchedule("efua").heading).toBe("Today's menu");
    expect(getVendorMenuSchedule("waakye").heading).toBe("On the menu");
  });
  it("resolves portal role from custom subdomains", () => {
    expect(resolveSubdomainRole("vendor.chopify.gh")).toBe("vendor");
    expect(resolveSubdomainRole("courier.chopify.gh")).toBe("courier");
    expect(resolveSubdomainRole("rider.chopify.gh")).toBe("courier");
    expect(resolveSubdomainRole("admin.chopify.gh")).toBe("admin");
    expect(resolveSubdomainRole("chopify.gh")).toBe("customer");
  });
  it("formats cedis with two decimals", () => expect(money(500)).toBe("GH¢5.00"));
  it("keeps the fixed delivery fee at GH¢5.00 (500 pesewas)", () =>
    expect(DELIVERY_FEE_PESEWAS).toBe(500));
  it("applies tiered outside-break delivery rates based on daily delivery count", () => {
    expect(outsideBreakDeliveryFeePesewas(1)).toBe(800);
    expect(outsideBreakDeliveryFeePesewas(3)).toBe(800);
    expect(outsideBreakDeliveryFeePesewas(4)).toBe(700);
    expect(outsideBreakDeliveryFeePesewas(6)).toBe(700);
    expect(outsideBreakDeliveryFeePesewas(7)).toBe(600);
    expect(outsideBreakDeliveryFeePesewas(12)).toBe(600);
  });
  it("detects whether a delivery time falls within the 12:00 PM – 1:00 PM break window", () => {
    expect(isTimeInBreakWindow("12:00 PM")).toBe(true);
    expect(isTimeInBreakWindow("12:30 PM")).toBe(true);
    expect(isTimeInBreakWindow("1:00 PM")).toBe(true);
    expect(isTimeInBreakWindow("11:30 AM")).toBe(false);
    expect(isTimeInBreakWindow("1:30 PM")).toBe(false);
  });
  it("keeps food subtotal separate from the cash delivery fee", () =>
    expect(
      foodSubtotal([
        { price_pesewas: 4000, quantity: 2 },
        { price_pesewas: 2500, quantity: 1 },
      ]),
    ).toBe(10500));
  it("requires GH¢15.00 (1500 pesewas) available to go online", () => {
    expect(RIDER_MIN_ONLINE_PESEWAS).toBe(1500);
    expect(canAcceptRun(1499, 1)).toBe(false);
    expect(canAcceptRun(1500, 1)).toBe(true);
  });
  it("also requires enough credit for GH¢1.50 per order reserve", () => {
    expect(canAcceptRun(1500, 20)).toBe(false);
    expect(canAcceptRun(3000, 20)).toBe(true);
  });
  it("calculates rider run service charges, delivery cash, and net earnings in pesewas", () => {
    expect(riderRunServiceCharge(12)).toBe(1800);
    expect(riderRunDeliveryCash(12)).toBe(6000);
    expect(riderNetEarnings(11)).toBe(3850);
  });
  it("computes immutable rider ledger balance without allowing negatives", () => {
    expect(
      computeRiderLedgerBalance([
        { amountPesewas: 5000 },
        { amountPesewas: -150 },
        { amountPesewas: -150 },
      ]),
    ).toBe(4700);
    expect(computeRiderLedgerBalance([{ amountPesewas: -500 }])).toBe(0);
  });
  it("enforces GH¢300 cumulative vendor COD cash cap per run", () => {
    expect(canAssignCodRun(20000, 10000)).toBe(true);
    expect(canAssignCodRun(25000, 5001)).toBe(false);
  });
  it("uses a minimum GH¢2 refund admin fee", () => expect(refundFee(1000)).toBe(200));
  it("uses a 5 percent refund admin fee", () => expect(refundFee(10000)).toBe(500));
  it("caps the refund admin fee at GH¢15", () => expect(refundFee(50000)).toBe(1500));
  it("calculates 10 percent commission on food only", () =>
    expect(commission(560000, 1000)).toBe(56000));
  it("supports 15 percent commission", () => expect(commission(560000, 1500)).toBe(84000));
  it("calculates vendor weekly statement using snapshotted rates and adjustments", () => {
    const stmt = calculateVendorStatement(
      [
        { foodTotalPesewas: 4000, commissionBps: 1000 },
        { foodTotalPesewas: 10000, commissionBps: 1500 },
      ],
      -200,
    );
    expect(stmt).toEqual({
      orderCount: 2,
      foodSubtotalPesewas: 14000,
      grossCommissionPesewas: 1900,
      adjustmentsPesewas: -200,
      netDuePesewas: 1700,
    });
  });
  it("flags price jumps above 10 percent for parity review", () => {
    expect(isPriceParityWarning(4000, 4400)).toBe(false);
    expect(isPriceParityWarning(4000, 4500)).toBe(true);
  });
  it("caps cash food orders at GH¢300", () => {
    expect(canPayCash(30000)).toBe(true);
    expect(canPayCash(30001)).toBe(false);
  });
});

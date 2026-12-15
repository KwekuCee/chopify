import { describe, it, expect } from "vitest";
import {
  money,
  foodSubtotal,
  refundFee,
  canAcceptRun,
  commission,
  canPayCash,
  DELIVERY_FEE_PESEWAS,
  riderRunServiceCharge,
  riderRunDeliveryCash,
  riderNetEarnings,
} from "@/lib/money";
import { BRAND_NAME, getVendorMenuSchedule, splitBrandParts } from "@/lib/catalog";

describe("Chopify business rules", () => {
  it("uses Chopify as the centralized brand name and splits wordmark parts cleanly", () => {
    expect(BRAND_NAME).toBe("Chopify");
    expect(splitBrandParts("Chopify")).toEqual({ primary: "Chop", accent: "ify" });
  });
  it("shows Today's menu for daily kitchens and On the menu for weekly kitchens", () => {
    expect(getVendorMenuSchedule("efua").heading).toBe("Today's menu");
    expect(getVendorMenuSchedule("waakye").heading).toBe("On the menu");
  });
  it("formats cedis with two decimals", () => expect(money(400)).toBe("GH¢4.00"));
  it("keeps the fixed delivery fee at GH¢4.00 (400 pesewas)", () =>
    expect(DELIVERY_FEE_PESEWAS).toBe(400));
  it("keeps food subtotal separate from the cash delivery fee", () =>
    expect(
      foodSubtotal([
        { price_pesewas: 4000, quantity: 2 },
        { price_pesewas: 2500, quantity: 1 },
      ]),
    ).toBe(10500));
  it("requires GH¢20 available to go online", () => {
    expect(canAcceptRun(1999, 1)).toBe(false);
    expect(canAcceptRun(2000, 1)).toBe(true);
  });
  it("also requires enough credit for GH¢1.50 per order reserve", () => {
    expect(canAcceptRun(2000, 20)).toBe(false);
    expect(canAcceptRun(3000, 20)).toBe(true);
  });
  it("calculates rider run service charges, delivery cash, and net earnings in pesewas", () => {
    expect(riderRunServiceCharge(12)).toBe(1800);
    expect(riderRunDeliveryCash(12)).toBe(4800);
    expect(riderNetEarnings(11)).toBe(2750);
  });
  it("uses a minimum GH¢2 refund admin fee", () => expect(refundFee(1000)).toBe(200));
  it("uses a 5 percent refund admin fee", () => expect(refundFee(10000)).toBe(500));
  it("caps the refund admin fee at GH¢15", () => expect(refundFee(50000)).toBe(1500));
  it("calculates 10 percent commission on food only", () =>
    expect(commission(560000, 1000)).toBe(56000));
  it("supports 15 percent commission", () => expect(commission(560000, 1500)).toBe(84000));
  it("caps cash food orders at GH¢300", () => {
    expect(canPayCash(30000)).toBe(true);
    expect(canPayCash(30001)).toBe(false);
  });
});

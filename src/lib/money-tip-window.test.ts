import { describe, expect, it } from "vitest";
import { COURIER_TIP_WINDOW_MS, isCourierTipWindowOpen } from "./money";

describe("isCourierTipWindowOpen", () => {
  const baseNow = Date.parse("2026-12-28T14:00:00.000Z");

  it("returns false for non-delivered orders", () => {
    const recentIso = new Date(baseNow - 10 * 60 * 1000).toISOString();
    expect(isCourierTipWindowOpen({ status: "placed", updatedAt: recentIso }, baseNow)).toBe(false);
    expect(isCourierTipWindowOpen({ status: "picked_up", updatedAt: recentIso }, baseNow)).toBe(
      false,
    );
    expect(isCourierTipWindowOpen({ status: "cancelled", updatedAt: recentIso }, baseNow)).toBe(
      false,
    );
  });

  it("returns true within 5 minutes of completion", () => {
    expect(COURIER_TIP_WINDOW_MS).toBe(5 * 60 * 1000);
    expect(
      isCourierTipWindowOpen(
        { status: "delivered", updatedAt: new Date(baseNow - 2 * 60 * 1000).toISOString() },
        baseNow,
      ),
    ).toBe(true);

    expect(
      isCourierTipWindowOpen(
        { status: "delivered", updatedAt: new Date(baseNow - COURIER_TIP_WINDOW_MS).toISOString() },
        baseNow,
      ),
    ).toBe(true);
  });

  it("returns false after 5 minutes have elapsed", () => {
    expect(
      isCourierTipWindowOpen(
        {
          status: "delivered",
          updatedAt: new Date(baseNow - COURIER_TIP_WINDOW_MS - 1000).toISOString(),
        },
        baseNow,
      ),
    ).toBe(false);
  });

  it("falls back to createdAt when updatedAt is missing and rejects invalid dates", () => {
    expect(
      isCourierTipWindowOpen(
        {
          status: "delivered",
          updatedAt: null,
          createdAt: new Date(baseNow - 3 * 60 * 1000).toISOString(),
        },
        baseNow,
      ),
    ).toBe(true);

    expect(
      isCourierTipWindowOpen({ status: "delivered", updatedAt: null, createdAt: null }, baseNow),
    ).toBe(false);

    expect(isCourierTipWindowOpen({ status: "delivered", updatedAt: "not-a-date" }, baseNow)).toBe(
      false,
    );
  });
});

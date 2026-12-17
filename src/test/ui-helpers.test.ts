import { describe, expect, it } from "vitest";
import {
  buildCustomerOrderNotifications,
  formatShortUserName,
  getUserInitial,
  matchesDishSearch,
} from "@/lib/ui-helpers";
import type { ConnectedOrder } from "@/lib/ops-types";

describe("Customer topbar & notification helpers", () => {
  it("formats first name and last initial with a period", () => {
    expect(formatShortUserName("Michael Kofi")).toBe("Michael K.");
    expect(formatShortUserName("  Ama   Serwaa   Boateng ")).toBe("Ama B.");
    expect(formatShortUserName("Kwame")).toBe("Kwame");
    expect(formatShortUserName("", "kofi.mensah@parliament.gh")).toBe("kofi.mensah");
    expect(formatShortUserName(null, null)).toBe("Account");
  });

  it("extracts uppercase initial with fallback", () => {
    expect(getUserInitial("michael kofi", "m@example.com")).toBe("M");
    expect(getUserInitial("", "ama@example.com")).toBe("A");
    expect(getUserInitial(undefined, undefined)).toBe("Y");
  });

  it("builds sorted customer order notifications distinguishing active vs completed orders", () => {
    const sampleBase: Omit<
      ConnectedOrder,
      "id" | "orderNumber" | "status" | "updatedAt" | "createdAt"
    > = {
      vendorId: "efua",
      vendorName: "Auntie Efua Kitchen",
      customerName: "Michael Kofi",
      customerPhone: "+233240000001",
      deliveryType: "handover_point",
      handoverPointId: "hp-main-gate",
      dropPoint: "Parliament House · Main gate",
      officeAddress: "",
      deliveryContactPhone: "+233240000001",
      items: [{ id: "1", name: "Jollof Rice", quantity: 1, price_pesewas: 4500 }],
      foodTotalPesewas: 4500,
      deliveryFeePesewas: 500,
      paymentMode: "momo",
      momoConfirmed: true,
      notes: "",
      handoverCode: "4829",
      assignedCourierId: "c1",
      assignedCourierName: "Kojo Mensah",
      assignedCourierPhone: "+233240000099",
      failedHandoverAttempts: 0,
    };

    const items = buildCustomerOrderNotifications([
      {
        ...sampleBase,
        id: "o1",
        orderNumber: "CH-1001",
        status: "delivered",
        createdAt: "2026-12-16T11:00:00Z",
        updatedAt: "2026-12-16T12:35:00Z",
      },
      {
        ...sampleBase,
        id: "o2",
        orderNumber: "CH-1002",
        status: "picked_up",
        createdAt: "2026-12-16T12:15:00Z",
        updatedAt: "2026-12-16T12:40:00Z",
      },
      {
        ...sampleBase,
        id: "o3",
        orderNumber: "CH-1003",
        status: "placed",
        createdAt: "2026-12-16T12:10:00Z",
        updatedAt: "2026-12-16T12:10:00Z",
      },
    ]);

    expect(items.map((i) => i.orderNumber)).toEqual(["CH-1002", "CH-1001", "CH-1003"]);
    expect(items[0]?.title).toContain("Delivery on the way");
    expect(items[0]?.isActive).toBe(true);
    expect(items[1]?.isActive).toBe(false);
    expect(items[2]?.title).toContain("Order CH-1003 placed");
    expect(items[2]?.isActive).toBe(true);
  });
});

describe("Dish browsing", () => {
  it("combines the selected category with case-insensitive dish or kitchen search", () => {
    const dish = { name: "Jollof rice", category: "Rice" };
    expect(matchesDishSearch(dish, "Ama Kitchen", " JOLLOF ", "Rice")).toBe(true);
    expect(matchesDishSearch(dish, "Ama Kitchen", "ama", "Rice")).toBe(true);
    expect(matchesDishSearch(dish, "Ama Kitchen", "jollof", "Soups")).toBe(false);
    expect(matchesDishSearch(dish, "Ama Kitchen", "banku", "Rice")).toBe(false);
    expect(matchesDishSearch(dish, "Ama Kitchen")).toBe(true);
  });
});

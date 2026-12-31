import { describe, expect, it } from "vitest";
import {
  buildVendorPrepTicketSummary,
  buildVendorReconciliationRows,
  computeCourierEarningsBreakdown,
  computeCourierWithdrawableSummary,
  computeCourierWithdrawalFeeAndNet,
  computeVendorInsights,
} from "./courier-withdrawal";

describe("courier Moolre withdrawal fee math (0% transfer fee, 100% net since 20% comes from Security Bond)", () => {
  it("pays out 100% of earned amount with zero MoMo transfer fee", () => {
    expect(computeCourierWithdrawalFeeAndNet(1000)).toEqual({
      grossPesewas: 1000,
      serviceChargeDeductedPesewas: 0,
      transferFeeBps: 0,
      transferFeePesewas: 0,
      netPayoutPesewas: 1000,
    });

    expect(computeCourierWithdrawalFeeAndNet(2550)).toEqual({
      grossPesewas: 2550,
      serviceChargeDeductedPesewas: 0,
      transferFeeBps: 0,
      transferFeePesewas: 0,
      netPayoutPesewas: 2550,
    });

    expect(computeCourierWithdrawalFeeAndNet(0)).toEqual({
      grossPesewas: 0,
      serviceChargeDeductedPesewas: 0,
      transferFeeBps: 0,
      transferFeePesewas: 0,
      netPayoutPesewas: 0,
    });
  });
});

describe("computeCourierWithdrawableSummary", () => {
  it("includes only delivered Moolre-prepaid delivery fees and paid Moolre tips with 20% courier commission", () => {
    const summary = computeCourierWithdrawableSummary({
      courierId: "courier-1",
      nowIso: "2026-12-27T18:30:00.000Z", // After 6:00 PM Ghana EOD unlock
      orders: [
        {
          id: "o1",
          orderNumber: "CH-101",
          vendorId: "v1",
          vendorName: "Honey World",
          assignedCourierId: "courier-1",
          status: "delivered",
          foodTotalPesewas: 4000,
          deliveryFeePesewas: 500,
          paymentProvider: "korapay",
          momoConfirmed: true,
          deliveryFeePrepaid: true,
          deliveryFeePaymentMode: "moolre",
          createdAt: "2026-12-27T10:00:00.000Z",
          deliveredAt: "2026-12-27T12:30:00.000Z",
        },
        {
          id: "o2",
          orderNumber: "CH-102",
          vendorId: "v1",
          vendorName: "Honey World",
          assignedCourierId: "courier-1",
          status: "picked_up", // NOT delivered yet -> held in pending
          foodTotalPesewas: 3500,
          deliveryFeePesewas: 600,
          paymentProvider: "korapay",
          momoConfirmed: true,
          deliveryFeePrepaid: true,
          deliveryFeePaymentMode: "moolre",
          createdAt: "2026-12-27T10:15:00.000Z",
        },
        {
          id: "o3",
          orderNumber: "CH-103",
          vendorId: "v1",
          vendorName: "Honey World",
          assignedCourierId: "courier-1",
          status: "delivered",
          foodTotalPesewas: 3000,
          deliveryFeePesewas: 500,
          paymentProvider: "korapay",
          momoConfirmed: true,
          deliveryFeePrepaid: false, // Paid cash at drop -> NOT withdrawable
          deliveryFeePaymentMode: "cash_on_delivery",
          createdAt: "2026-12-27T09:00:00.000Z",
        },
        {
          id: "o4",
          orderNumber: "CH-104",
          vendorId: "v1",
          vendorName: "Honey World",
          assignedCourierId: "courier-1",
          status: "delivered",
          foodTotalPesewas: 3000,
          deliveryFeePesewas: 500,
          paymentProvider: "korapay",
          momoConfirmed: true,
          deliveryFeePrepaid: true,
          deliveryFeePayoutStatus: "paid", // Already withdrawn -> excluded
          createdAt: "2026-12-26T09:00:00.000Z",
        },
      ],
      tips: [
        {
          id: "t1",
          orderId: "o1",
          orderNumber: "CH-101",
          courierAccountId: "courier-1",
          amountPesewas: 500,
          status: "paid_pending_payout",
          createdAt: "2026-12-27T12:30:00.000Z",
        },
        {
          id: "t2",
          orderId: "o3",
          orderNumber: "CH-103",
          courierAccountId: "courier-1",
          amountPesewas: 1000,
          status: "disbursed", // Already disbursed -> excluded
          createdAt: "2026-12-27T12:30:00.000Z",
        },
      ],
      payouts: [
        {
          id: "cp1",
          courierAccountId: "courier-1",
          grossPesewas: 1000,
          transferFeePesewas: 10,
          netPayoutPesewas: 990,
          status: "paid",
          createdAt: "2026-12-26T15:00:00.000Z",
        },
      ],
    });

    expect(summary.eligibleOrderIds).toEqual(["o1"]);
    expect(summary.eligibleDeliveryFeesPesewas).toBe(500);
    expect(summary.eligibleTipIds).toEqual(["t1"]);
    expect(summary.eligibleTipsPesewas).toBe(500);
    expect(summary.pendingInProgressDeliveryFeesPesewas).toBe(600);
    expect(summary.escrowInProgressPesewas).toBe(600);
    expect(summary.grossWithdrawablePesewas).toBe(1000);
    expect(summary.courierCommissionBps).toBe(2000);
    expect(summary.bondCommissionDeductedPesewas).toBe(100); // 20% of 500p already deducted from bond
    expect(summary.platformCommissionPesewas).toBe(100); // Informational bond deduction
    expect(summary.serviceChargeDeductedPesewas).toBe(0); // Not deducted again at withdrawal
    expect(summary.transferFeePesewas).toBe(0); // No 1% MoMo transfer fee
    expect(summary.netWithdrawablePesewas).toBe(1000); // 100% of earned delivery fee + tips
    expect(summary.canWithdraw).toBe(true);
    expect(summary.eodUnlockedForToday).toBe(true);
    expect(summary.totalAlreadyPaidPesewas).toBe(990);
  });

  it("enforces daily 6:00 PM – 12:00 AM GMT window and splits two-tier foot shares with 100% earned net payout", () => {
    const orders = [
      {
        id: "two-tier-today",
        orderNumber: "CH-201",
        vendorId: "v1",
        vendorName: "Honey World",
        assignedCourierId: "rider-outside",
        footCourierId: "foot-parliament",
        outsideRiderGrossPesewas: 1500, // GH¢15 rider share of GH¢20 total
        footCourierGrossPesewas: 500, // GH¢5 break foot share
        status: "delivered",
        foodTotalPesewas: 5000,
        deliveryFeePesewas: 2000,
        paymentProvider: "moolre",
        momoConfirmed: true,
        deliveryFeePrepaid: true,
        deliveryFeePaymentMode: "moolre",
        createdAt: "2026-12-27T11:30:00.000Z",
        deliveredAt: "2026-12-27T12:40:00.000Z",
      },
      {
        id: "yesterday-order",
        orderNumber: "CH-199",
        vendorId: "v1",
        vendorName: "Honey World",
        assignedCourierId: "rider-outside",
        footCourierId: "foot-parliament",
        outsideRiderGrossPesewas: 1300,
        footCourierGrossPesewas: 700, // GH¢7 off-break foot share
        status: "delivered",
        foodTotalPesewas: 4000,
        deliveryFeePesewas: 2000,
        paymentProvider: "moolre",
        momoConfirmed: true,
        deliveryFeePrepaid: true,
        deliveryFeePaymentMode: "moolre",
        createdAt: "2026-12-26T15:00:00.000Z",
        deliveredAt: "2026-12-26T16:10:00.000Z",
      },
    ];

    // At 2:00 PM GMT: outside 6 PM – midnight window -> locked for both orders
    const footAt2pm = computeCourierWithdrawableSummary({
      courierId: "foot-parliament",
      orders,
      tips: [],
      courierCommissionBps: 1500,
      nowIso: "2026-12-27T14:00:00.000Z",
    });

    expect(footAt2pm.eodUnlockedForToday).toBe(false);
    expect(footAt2pm.canWithdraw).toBe(false);
    expect(footAt2pm.eligibleOrderIds).toEqual([]);
    expect(footAt2pm.earnedTodayLockedUntilEodPesewas).toBe(1200); // 500 + 700 locked until 6 PM GMT

    // At 6:00 PM GMT: both orders unlock for 100% withdrawal (bond already paid 20%)
    const riderAt6pm = computeCourierWithdrawableSummary({
      courierId: "rider-outside",
      orders,
      tips: [],
      courierCommissionBps: 2000,
      nowIso: "2026-12-27T18:00:00.000Z",
    });
    expect(riderAt6pm.eodUnlockedForToday).toBe(true);
    expect(riderAt6pm.canWithdraw).toBe(true);
    expect(riderAt6pm.eligibleOrderIds).toEqual(["two-tier-today", "yesterday-order"]);
    expect(riderAt6pm.eligibleDeliveryFeesPesewas).toBe(2800); // 1500 + 1300
    expect(riderAt6pm.netWithdrawablePesewas).toBe(2800); // 100% earned
    expect(riderAt6pm.bondCommissionDeductedPesewas).toBe(560); // 20% of 2800p paid via bond
    expect(riderAt6pm.earnedTodayLockedUntilEodPesewas).toBe(0);

    // At 00:05 GMT next day: locks again!
    const riderAfterMidnight = computeCourierWithdrawableSummary({
      courierId: "rider-outside",
      orders,
      tips: [],
      courierCommissionBps: 2000,
      nowIso: "2026-12-28T00:05:00.000Z",
    });
    expect(riderAfterMidnight.eodUnlockedForToday).toBe(false);
    expect(riderAfterMidnight.canWithdraw).toBe(false);
  });
});

describe("computeCourierEarningsBreakdown", () => {
  it("tracks daily/weekly take-home, cash owed to vendors, and goal progress", () => {
    const res = computeCourierEarningsBreakdown({
      courierId: "c1",
      nowIso: "2026-12-27T14:00:00.000Z",
      dailyGoalPesewas: 2000,
      serviceChargePerDropPesewas: 150,
      orders: [
        {
          id: "a",
          orderNumber: "CH-1",
          vendorId: "v1",
          vendorName: "V1",
          assignedCourierId: "c1",
          status: "delivered",
          foodTotalPesewas: 3000,
          deliveryFeePesewas: 500,
          paymentMode: "cash",
          vendorCashSettled: false,
          createdAt: "2026-12-27T11:00:00.000Z",
          deliveredAt: "2026-12-27T12:30:00.000Z",
        },
        {
          id: "b",
          orderNumber: "CH-2",
          vendorId: "v2",
          vendorName: "V2",
          assignedCourierId: "c1",
          status: "delivered",
          foodTotalPesewas: 4000,
          deliveryFeePesewas: 700,
          paymentMode: "momo",
          createdAt: "2026-12-27T11:00:00.000Z",
          deliveredAt: "2026-12-27T12:45:00.000Z",
        },
      ],
      tips: [
        {
          id: "tip1",
          orderId: "b",
          orderNumber: "CH-2",
          courierAccountId: "c1",
          amountPesewas: 500,
          status: "paid_pending_payout",
          paidAt: "2026-12-27T13:00:00.000Z",
          createdAt: "2026-12-27T13:00:00.000Z",
        },
      ],
    });

    expect(res.today.dropsCount).toBe(2);
    expect(res.today.deliveryFeesPesewas).toBe(1200);
    expect(res.today.tipsPesewas).toBe(500);
    expect(res.today.serviceChargesPesewas).toBe(300);
    expect(res.today.netTakeHomePesewas).toBe(1400);
    expect(res.dailyGoalProgressPct).toBe(70);
    expect(res.cashOnHandOwedToVendorsPesewas).toBe(3000);
    expect(res.unsettledCashVendorCount).toBe(1);
  });
});

describe("vendor prep tickets, insights & reconciliation", () => {
  it("groups active kitchen orders by dish count", () => {
    const ticket = buildVendorPrepTicketSummary(
      [
        {
          id: "1",
          orderNumber: "CH-1",
          vendorId: "v1",
          status: "confirmed",
          foodTotalPesewas: 8000,
          createdAt: "2026-12-27T10:00:00.000Z",
          items: [
            { name: "Jollof", quantity: 2 },
            { name: "Waakye", quantity: 1 },
          ],
        },
        {
          id: "2",
          orderNumber: "CH-2",
          vendorId: "v1",
          status: "preparing",
          foodTotalPesewas: 4000,
          createdAt: "2026-12-27T10:05:00.000Z",
          items: [{ name: "Jollof", quantity: 3 }],
        },
        {
          id: "3",
          orderNumber: "CH-3",
          vendorId: "v1",
          status: "delivered",
          foodTotalPesewas: 4000,
          createdAt: "2026-12-27T08:00:00.000Z",
          items: [{ name: "Jollof", quantity: 5 }],
        },
      ],
      "Honey World",
    );

    expect(ticket.activeOrderCount).toBe(2);
    expect(ticket.totalPlates).toBe(6);
    expect(ticket.dishes[0]?.name).toBe("Jollof");
    expect(ticket.dishes[0]?.totalQuantity).toBe(5);
    expect(ticket.formattedText).toContain("5× Jollof");
  });

  it("computes repeat customers, cancellation rate, and reconciliation excluding delivery fee", () => {
    const orders = [
      {
        id: "1",
        orderNumber: "CH-1",
        vendorId: "v1",
        customerAccountId: "cust-1",
        status: "delivered",
        foodTotalPesewas: 5000,
        paymentProvider: "korapay",
        momoConfirmed: true,
        vendorPayoutStatus: "paid",
        vendorPayoutReference: "CHOPPAY1",
        createdAt: "2026-12-27T10:00:00.000Z",
        items: [{ menuItemId: "m1", name: "Jollof", quantity: 2, pricePesewas: 2500 }],
      },
      {
        id: "2",
        orderNumber: "CH-2",
        vendorId: "v1",
        customerAccountId: "cust-1",
        status: "delivered",
        foodTotalPesewas: 4000,
        paymentProvider: "korapay",
        momoConfirmed: true,
        createdAt: "2026-12-26T10:00:00.000Z",
        items: [{ menuItemId: "m1", name: "Jollof", quantity: 1, pricePesewas: 4000 }],
      },
      {
        id: "3",
        orderNumber: "CH-3",
        vendorId: "v1",
        customerAccountId: "cust-2",
        status: "cancelled",
        foodTotalPesewas: 3000,
        paymentProvider: "korapay",
        momoConfirmed: true,
        createdAt: "2026-12-27T11:00:00.000Z",
        items: [{ menuItemId: "m2", name: "Waakye", quantity: 1, pricePesewas: 3000 }],
      },
    ];

    const insights = computeVendorInsights({
      orders,
      dishRatings: [
        { menuItemId: "m1", rating: 5 },
        { menuItemId: "m1", rating: 4 },
      ],
    });
    expect(insights.repeatCustomerCount).toBe(1);
    expect(insights.cancellationRatePct).toBeCloseTo(33.3, 1);
    expect(insights.topDishes[0]?.avgRating).toBe(4.5);

    const recon = buildVendorReconciliationRows({ orders, defaultCommissionBps: 800 });
    expect(recon.totals.grossFoodPesewas).toBe(12000);
    expect(recon.totals.commissionPesewas).toBe(720); // 8% of 9000 non-cancelled
    expect(recon.totals.refundPesewas).toBe(3000);
    expect(recon.totals.netVendorPesewas).toBe(8280);
  });
});

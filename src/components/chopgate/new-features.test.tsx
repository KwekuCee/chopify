import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  CourierEarningsBreakdownCard,
  CourierMoolreWithdrawalCard,
  CourierRunOpsTools,
} from "./courier-earnings-and-ops-panels";
import {
  VendorInsightsCard,
  VendorKitchenControlBar,
  VendorKitchenPrepTicketCard,
  VendorReconciliationCard,
  VendorSoldOutQuickList,
} from "./vendor-ops-enhancements";
import type { ConnectedOrder } from "@/lib/ops-types";

vi.mock("@/lib/ops.functions", () => ({
  withdrawCourierMoolreEarningsFn: vi.fn(),
  retryCourierPayoutFn: vi.fn(),
  updateCourierOrderChecklistFn: vi.fn(),
  reportCourierOrderIncidentFn: vi.fn(),
  sendCourierQuickTemplateFn: vi.fn(),
  recordCourierCashSettlementFn: vi.fn(),
  updateVendorKitchenControlsFn: vi.fn(),
  toggleVendorSoldOutItemFn: vi.fn(),
}));

const sampleOrder: ConnectedOrder = {
  id: "o-101",
  orderNumber: "CH-101",
  vendorId: "v-1",
  vendorName: "Honey World",
  customerAccountId: "cust-1",
  customerName: "Ama Mensah",
  customerPhone: "+233240000001",
  deliveryType: "handover_point",
  handoverPointId: "hp-1",
  dropPoint: "Parliament House · Main gate",
  officeAddress: "",
  deliveryContactPhone: "+233240000001",
  items: [{ id: "m-1", name: "Jollof & Chicken", quantity: 2, price_pesewas: 4000 }],
  foodTotalPesewas: 8000,
  deliveryFeePesewas: 500,
  paymentMode: "momo",
  paymentProvider: "korapay",
  momoConfirmed: true,
  deliveryFeePrepaid: true,
  deliveryFeePaymentMode: "moolre",
  notes: "",
  handoverCode: "1234",
  status: "delivered",
  assignedCourierId: "c-1",
  assignedCourierName: "Kojo Rider",
  assignedCourierPhone: "+233240000002",
  failedHandoverAttempts: 0,
  createdAt: new Date().toISOString(),
  deliveredAt: new Date().toISOString(),
};

describe("Courier new earnings, withdrawal, and run ops panels", () => {
  it("renders Moolre withdrawal card with 0 service charge, 1% MoMo fee, receipt & retry", () => {
    render(
      <CourierMoolreWithdrawalCard
        courierId="c-1"
        orders={[sampleOrder]}
        tips={[
          {
            id: "t-1",
            orderId: "o-101",
            orderNumber: "CH-101",
            customerAccountId: "cust-1",
            courierAccountId: "c-1",
            courierName: "Kojo Rider",
            courierPhone: "+233240000002",
            courierNetwork: "mtn",
            amountPesewas: 500,
            korapayReference: "REF1",
            payoutReference: "",
            providerReference: "",
            status: "paid_pending_payout",
            failureReason: "",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]}
        payouts={[
          {
            id: "cp-failed",
            courierAccountId: "c-1",
            courierName: "Kojo Rider",
            reference: "CHOPCOURIERFAIL1",
            providerReference: "",
            orderIds: ["o-old"],
            orderNumbers: ["CH-099"],
            tipIds: [],
            deliveryFeesPesewas: 1000,
            tipsPesewas: 0,
            grossPesewas: 1000,
            serviceChargeDeductedPesewas: 0,
            transferFeeBps: 100,
            transferFeePesewas: 10,
            netPayoutPesewas: 990,
            destinationMomoNumber: "+233240000002",
            destinationNetwork: "mtn",
            status: "failed",
            failureReason: "Network timeout",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]}
        momoNumber="0240000002"
        momoNetwork="mtn"
        onMutated={vi.fn()}
      />,
    );

    expect(screen.getByText(/Withdraw Moolre earnings/i)).toBeInTheDocument();
    expect(screen.getByText(/Service charge deducted \(bond active\)/i)).toBeInTheDocument();
    expect(screen.getAllByText(/GH¢0\.00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/−GH¢0\.10/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Withdraw GH¢9\.90 to MoMo/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Receipt/i }));
    expect(screen.getByText(/Receipt · CHOPCOURIERFAIL1/i)).toBeInTheDocument();
  });

  it("renders earnings goal tracker and active run ops checklist/incidents/templates", () => {
    render(
      <>
        <CourierEarningsBreakdownCard
          courierId="c-1"
          orders={[sampleOrder]}
          tips={[]}
          ledger={[]}
          serviceChargePerDropPesewas={150}
        />
        <CourierRunOpsTools order={{ ...sampleOrder, status: "picked_up" }} onMutated={vi.fn()} />
      </>,
    );

    expect(screen.getByText(/Earnings & daily goal/i)).toBeInTheDocument();
    expect(screen.getByText(/Sealed bag intact/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Kitchen running late/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /I'm at the gate/i })).toBeInTheDocument();
  });
});

describe("Vendor new prep, ticket, insights & reconciliation panels", () => {
  it("renders all vendor operational enhancement cards", () => {
    render(
      <>
        <VendorKitchenControlBar
          controls={{
            prepMinutes: 25,
            ordersPaused: false,
            maxPlatesPerBatch: 50,
            soldOutItemIds: [],
            cutoffReminderMinutes: 15,
          }}
          orders={[sampleOrder]}
          cutoffLabel="10:30 AM"
          onMutated={vi.fn()}
        />
        <VendorSoldOutQuickList
          items={[
            {
              id: "m-1",
              vendor_id: "v-1",
              name: "Jollof & Chicken",
              description: "Fresh jollof",
              price_pesewas: 4000,
              available: true,
              image_key: "",
              stock_limit: null,
              created_at: new Date().toISOString(),
            } as never,
          ]}
          soldOutItemIds={[]}
          onMutated={vi.fn()}
        />
        <VendorKitchenPrepTicketCard
          vendorName="Honey World"
          orders={[{ ...sampleOrder, status: "preparing" }]}
        />
        <VendorInsightsCard
          orders={[sampleOrder]}
          dishRatings={[{ menuItemId: "m-1", rating: 5 }]}
        />
        <VendorReconciliationCard orders={[sampleOrder]} commissionBps={800} />
      </>,
    );

    expect(screen.getByText(/Prep time & batch capacity/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sold out/i })).toBeInTheDocument();
    expect(screen.getByText(/Kitchen prep ticket/i)).toBeInTheDocument();
    expect(screen.getByText(/Top dishes & repeat-customer insights/i)).toBeInTheDocument();
    expect(screen.getByText(/Automated Moolre payout reconciliation/i)).toBeInTheDocument();
  });
});

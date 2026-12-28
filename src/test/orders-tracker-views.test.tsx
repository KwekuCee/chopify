import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  DeliveryDetailsPanel,
  LiveRouteMapView,
  type TrackingOrderView,
} from "@/components/chopgate/delivery-tracker";

const baseOrder: TrackingOrderView = {
  id: "ord-1",
  orderNumber: "CH-7630-2A",
  status: "cancelled",
  vendorId: "v-1",
  vendorName: "Honey Rod Food Joint",
  customerName: "Steve Ampofo",
  dropPoint: "Office · ICT department",
  deliveryType: "office",
  handoverCode: "4829",
  requestedDeliveryTime: "1:30 PM",
  deliveryWindow: "lunch_break",
  items: [{ id: "item-1", name: "Banku and Okro Stew", quantity: 1, pricePesewas: 4000 }],
  foodTotalPesewas: 4000,
  deliveryFeePesewas: 800,
  paymentMode: "momo",
  momoConfirmed: true,
  assignedCourierName: "Mike Den",
  assignedCourierPhone: "0240000000",
  createdAt: "2026-12-28T11:00:00.000Z",
  updatedAt: "2026-12-28T11:30:00.000Z",
};

describe("Simplified order detail views", () => {
  it("shows only order summary, kitchen, receiver, and tracking ID card for cancelled orders", () => {
    const { container, queryByText } = render(
      <>
        <LiveRouteMapView order={baseOrder} />
        <DeliveryDetailsPanel order={baseOrder} extraActions={<div>Extra action sentinel</div>} />
      </>,
    );

    expect(queryByText("#CH-7630-2A")).toBeTruthy();
    expect(queryByText("Honey Rod Food Joint")).toBeTruthy();
    expect(queryByText("Office · ICT department")).toBeTruthy();
    expect(queryByText("Tracking ID")).toBeTruthy();
    expect(container.querySelectorAll(".cg-track-badge").length).toBeGreaterThanOrEqual(1);

    expect(queryByText("Assigned dispatch")).toBeNull();
    expect(queryByText("4-digit handover code")).toBeNull();
    expect(queryByText("4829")).toBeNull();
    expect(queryByText("Delivery details")).toBeNull();
    expect(queryByText("Extra action sentinel")).toBeNull();
    expect(container.querySelector(".cg-timeline-card")).toBeNull();
  });

  it("hides the handover code and vertical timeline for delivered orders while keeping extraActions", () => {
    const deliveredOrder: TrackingOrderView = {
      ...baseOrder,
      status: "delivered",
      deliveryProofMethod: "pin",
    };
    const { container, queryByText } = render(
      <>
        <LiveRouteMapView order={deliveredOrder} />
        <DeliveryDetailsPanel order={deliveredOrder} extraActions={<div>Reorder full order</div>} />
      </>,
    );

    expect(queryByText("4-digit handover code")).toBeNull();
    expect(queryByText("4829")).toBeNull();
    expect(container.querySelector(".cg-timeline-card")).toBeNull();
    expect(queryByText("Order delivered — you have been Chopified!")).toBeTruthy();
    expect(queryByText("Reorder full order")).toBeTruthy();
  });

  it("shows the 4-digit handover code for active orders without the vertical timeline", () => {
    const activeOrder: TrackingOrderView = {
      ...baseOrder,
      status: "picked_up",
    };
    const { container, queryByText } = render(<DeliveryDetailsPanel order={activeOrder} />);

    expect(queryByText("4-digit handover code")).toBeTruthy();
    expect(queryByText("4829")).toBeTruthy();
    expect(container.querySelector(".cg-timeline-card")).toBeNull();
  });
});

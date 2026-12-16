import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Smartphone,
  Banknote,
  ShieldCheck,
  CheckCircle2,
  MapPin,
  Building2,
  BellRing,
} from "lucide-react";
import { useChopGate } from "@/components/chopgate/provider";
import { Basket } from "@/components/chopgate/cart";
import {
  BRAND_NAME,
  catalogOptions,
  getLunchSlotOpen,
  getVendorMomoNumber,
  PILOT_SITE,
  pageHead,
  type PreviewOrder,
} from "@/lib/catalog";
import { supabase } from "@/integrations/supabase/client";
import { canPayCash, DELIVERY_FEE_PESEWAS, foodSubtotal, money } from "@/lib/money";
import { getPublicOpsConfigFn, placeConnectedOrderAndNotifyFn } from "@/lib/ops.functions";
import type { SmsDispatchAlert } from "@/lib/ops-types";
import { toast } from "sonner";

export const Route = createFileRoute("/checkout")({
  head: () =>
    pageHead(
      "Your lunch checkout",
      "Choose a handover point or enter your office floor and contact, review your lunch, and place your order.",
    ),
  component: Checkout,
});

function Checkout() {
  const { cart, notes, setNotes, user, account, openAuthForRole, clear } = useChopGate();
  const { data: catalog } = useQuery(catalogOptions);
  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
  });

  const activeHandoverPoints = useMemo(
    () => publicOps?.handoverPoints ?? [],
    [publicOps?.handoverPoints],
  );
  const allowOfficeDelivery = publicOps?.settings.allowOfficeDelivery ?? true;
  const slotOpen = publicOps ? publicOps.settings.slotOpen : getLunchSlotOpen();
  const deliveryFeePesewas = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;

  const maintenanceMode = publicOps?.settings.maintenanceMode ?? false;
  const maintenanceBanner =
    publicOps?.settings.maintenanceBanner || "Platform maintenance is in progress.";

  const [deliveryType, setDeliveryType] = useState<"handover_point" | "office">(
    account?.customerPreferences?.defaultDeliveryType ?? "handover_point",
  );
  const [selectedHandoverId, setSelectedHandoverId] = useState<string>(
    account?.customerPreferences?.defaultHandoverPointId ?? "",
  );
  const [officeAddress, setOfficeAddress] = useState(
    account?.customerPreferences?.savedOfficeAddress ?? "",
  );
  const [deliveryContactPhone, setDeliveryContactPhone] = useState(account?.phone ?? "");

  const [mode, setMode] = useState<"momo" | "cash">("momo");
  const [order, setOrder] = useState<PreviewOrder | null>(null);
  const [smsDispatchInfo, setSmsDispatchInfo] = useState<SmsDispatchAlert | null>(null);
  const [momoPaid, setMomoPaid] = useState(false);
  const [consent, setConsent] = useState(false);
  const qc = useQueryClient();
  const subtotal = foodSubtotal(cart);
  const vendorId = cart[0]?.vendor_id ?? "efua";
  const vendorName =
    catalog?.vendors.find((v) => v.id === vendorId)?.name ?? "your selected kitchen";
  const vendorMomo = getVendorMomoNumber(vendorId);
  const isSignedIn = Boolean(user || account);

  useEffect(() => {
    if (!selectedHandoverId && activeHandoverPoints.length > 0) {
      setSelectedHandoverId(activeHandoverPoints[0]!.id);
    }
  }, [activeHandoverPoints, selectedHandoverId]);

  useEffect(() => {
    if (account?.phone && !deliveryContactPhone) {
      setDeliveryContactPhone(account.phone);
    }
    if (account?.customerPreferences?.savedOfficeAddress && !officeAddress) {
      setOfficeAddress(account.customerPreferences.savedOfficeAddress);
    }
  }, [
    account?.phone,
    account?.customerPreferences?.savedOfficeAddress,
    deliveryContactPhone,
    officeAddress,
  ]);

  const selectedHandover =
    activeHandoverPoints.find((hp) => hp.id === selectedHandoverId) ?? activeHandoverPoints[0];

  const mutation = useMutation({
    mutationFn: async () => {
      if (deliveryType === "office") {
        if (officeAddress.trim().length < 4) {
          throw new Error("Enter your office building, floor, and room (e.g. Job 600, 4th Floor).");
        }
        if (deliveryContactPhone.replace(/\D/g, "").length < 9) {
          throw new Error("Enter your delivery contact phone number so the courier can reach you.");
        }
      }

      let previewOrder: PreviewOrder | null = null;
      if (user) {
        const { data, error } = await supabase.rpc("place_preview_order", {
          p_items: cart.map((i) => ({ id: i.id, quantity: i.quantity })),
          p_notes: notes,
          p_payment_mode: mode,
        });
        if (!error && data) {
          previewOrder = data;
        }
      }

      const connectedRes = await placeConnectedOrderAndNotifyFn({
        data: {
          vendorId,
          items: cart.map((i) => ({
            id: i.id,
            name: i.name,
            quantity: i.quantity,
            price_pesewas: i.price_pesewas,
          })),
          paymentMode: mode,
          notes,
          deliveryType,
          handoverPointId:
            deliveryType === "handover_point" ? (selectedHandover?.id ?? null) : null,
          officeAddress: deliveryType === "office" ? officeAddress.trim() : "",
          deliveryContactPhone: deliveryContactPhone.trim(),
          customerName: account?.fullName || user?.email || "Customer",
          ...(previewOrder?.order_number ? { orderNumber: previewOrder.order_number } : {}),
          ...(previewOrder?.handover_code ? { handoverCode: previewOrder.handover_code } : {}),
        },
      });

      const resolvedOrder: PreviewOrder = previewOrder
        ? {
            ...previewOrder,
            drop_point: connectedRes.order.dropPoint,
            delivery_fee_pesewas: connectedRes.order.deliveryFeePesewas,
          }
        : {
            id: connectedRes.order.id,
            user_id: account?.id ?? "connected-customer",
            vendor_id: connectedRes.order.vendorId,
            order_number: connectedRes.order.orderNumber,
            items: connectedRes.order.items,
            food_total_pesewas: connectedRes.order.foodTotalPesewas,
            delivery_fee_pesewas: connectedRes.order.deliveryFeePesewas,
            payment_mode: connectedRes.order.paymentMode,
            notes: connectedRes.order.notes,
            drop_point: connectedRes.order.dropPoint,
            handover_code: connectedRes.order.handoverCode,
            status: connectedRes.order.status,
            created_at: connectedRes.order.createdAt,
          };

      return {
        order: resolvedOrder,
        smsAlert: connectedRes.smsAlert,
      };
    },
    onSuccess: ({ order: placedOrder, smsAlert }) => {
      setOrder(placedOrder);
      setSmsDispatchInfo(smsAlert);
      clear();
      void qc.invalidateQueries({ queryKey: ["orders"] });
      void qc.invalidateQueries({ queryKey: ["connected-orders"] });
      void qc.invalidateQueries({ queryKey: ["courier-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      toast.success(
        `Order ${placedOrder.order_number} placed! ${smsAlert.recipientCount} registered courier(s) alerted.`,
      );
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not place order."),
  });

  if (order) {
    const totalPesewas = order.food_total_pesewas + order.delivery_fee_pesewas;
    const confirmedVendor =
      catalog?.vendors.find((v) => v.id === order.vendor_id)?.name ?? vendorName;
    return (
      <div className="simple-page confirmation">
        <span className="confirmation-icon">
          <CheckCircle2 size={42} />
        </span>
        <span className="eyebrow">ORDER DISPATCHED &amp; SAVED</span>
        <h1>Your lunch order is placed.</h1>
        <p>
          Your order is now visible to the vendor, admin operations, and all registered couriers on
          the dispatch network.
        </p>

        {smsDispatchInfo && (
          <div className="checkout-info w-full max-w-xl text-left">
            <BellRing size={19} />
            <span>
              <strong>Courier SMS Alert Sent:</strong> {smsDispatchInfo.recipientCount} registered
              courier mobile{smsDispatchInfo.recipientCount === 1 ? "" : "s"} notified via{" "}
              {smsDispatchInfo.channel === "notify" ? "Notify Bulk SMS" : "Dispatch Alert Queue"}.
            </span>
          </div>
        )}

        {order.payment_mode === "momo" ? (
          <div className="pay-vendor-card">
            <span className="eyebrow">PAY THE VENDOR DIRECTLY</span>
            <h2>{vendorMomo}</h2>
            <button
              className="outline-button"
              onClick={async () => {
                await navigator.clipboard?.writeText(vendorMomo.replace(/\s/g, ""));
                toast.success("Vendor MoMo number copied.");
              }}
            >
              Copy MoMo number
            </button>
            <p>
              Send {money(order.food_total_pesewas)} with reference{" "}
              <strong>{order.order_number}</strong>.
            </p>
            <button
              className={momoPaid ? "primary-button" : "outline-button"}
              onClick={() => {
                setMomoPaid(true);
                toast.success("Payment marked as sent. The vendor must confirm receipt.");
              }}
            >
              {momoPaid ? "I have paid · Awaiting vendor confirmation" : "I have paid"}
            </button>
          </div>
        ) : null}
        <div className="confirmation-card">
          <span>
            {order.order_number} · {confirmedVendor}
          </span>
          <h3>Handover code</h3>
          <strong className="handover-code">{order.handover_code}</strong>
          <p>
            <MapPin size={16} />
            {order.drop_point}
          </p>
          <span>
            Food {money(order.food_total_pesewas)} (
            {order.payment_mode === "momo" ? `MoMo to ${vendorMomo}` : "Cash to courier"}) ·
            Delivery {money(order.delivery_fee_pesewas)} cash to courier · Total{" "}
            {money(totalPesewas)}
          </span>
        </div>
        <Link to="/orders" className="primary-button">
          View my orders
          <ArrowRight size={18} />
        </Link>
      </div>
    );
  }

  if (!cart.length) {
    return (
      <div className="simple-page">
        <h1>Your lunch basket is empty.</h1>
        <p>Find something delicious before checking out.</p>
        <Link to="/" className="primary-button">
          Explore kitchens
          <ArrowRight size={18} />
        </Link>
      </div>
    );
  }

  return (
    <div className="customer-layout">
      <section className="home-content">
        <Link to="/" className="back-link">
          <ArrowLeft size={17} />
          Back to kitchens
        </Link>
        <span className="eyebrow">ONE LAST THING BEFORE LUNCH</span>
        <h1>Your lunch, your way.</h1>
        <p className="page-intro">
          Ordering from <strong>{vendorName}</strong>. Choose an active handover point or direct
          office delivery.
        </p>
        {!slotOpen && (
          <div className="preview-alert">
            <strong>Lunch slots are closed for Recess / Holiday.</strong>
            <p>
              Orders are paused by the coordinator. Re-open the sitting day slot in /admin to place
              an order.
            </p>
          </div>
        )}
        <section className="checkout-section">
          <h2>1. Where and when</h2>
          <label>
            Lunch slot
            <select defaultValue="12:30" disabled={!slotOpen}>
              <option value="12:30">
                {slotOpen
                  ? `Next open slot · ${publicOps?.settings.handoverLabel ?? "12:30 PM"} (order by ${publicOps?.settings.cutoffLabel ?? "11:30 AM"})`
                  : "Closed · Recess / Holiday"}
              </option>
            </select>
          </label>

          <div className="mt-4 space-y-2.5">
            <span className="auth-phone-label block">Delivery destination</span>
            <button
              type="button"
              className={`payment-choice ${deliveryType === "handover_point" ? "selected" : ""}`}
              onClick={() => setDeliveryType("handover_point")}
            >
              <MapPin size={22} />
              <span>
                <strong>Admin Handover Point</strong>
                <small>
                  Pick up from one of the official coordinator handover gates (
                  {activeHandoverPoints.length} active).
                </small>
              </span>
              <span className="radio-dot" />
            </button>

            {allowOfficeDelivery && (
              <button
                type="button"
                className={`payment-choice ${deliveryType === "office" ? "selected" : ""}`}
                onClick={() => setDeliveryType("office")}
              >
                <Building2 size={22} />
                <span>
                  <strong>Deliver directly to my office / desk</strong>
                  <small>
                    {publicOps?.settings.officeDeliveryNote ||
                      "Enter your building, floor, room, and mobile number for courier drop-off."}
                  </small>
                </span>
                <span className="radio-dot" />
              </button>
            )}
          </div>

          {deliveryType === "handover_point" ? (
            <div className="mt-4 space-y-2">
              <label htmlFor="checkout-handover-point">
                Select handover point
                <select
                  id="checkout-handover-point"
                  value={selectedHandover?.id ?? ""}
                  onChange={(e) => setSelectedHandoverId(e.target.value)}
                >
                  {activeHandoverPoints.length > 0 ? (
                    activeHandoverPoints.map((hp) => (
                      <option key={hp.id} value={hp.id}>
                        {hp.name} ({hp.area})
                      </option>
                    ))
                  ) : (
                    <option value="">{PILOT_SITE}</option>
                  )}
                </select>
              </label>
              {selectedHandover && <p className="small muted">{selectedHandover.instructions}</p>}
            </div>
          ) : (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="auth-phone-label" htmlFor="checkout-office-address">
                  Office building, floor &amp; room
                </label>
                <input
                  id="checkout-office-address"
                  className="auth-text-input mt-1.5"
                  placeholder="e.g. Job 600, 4th Floor, Room 412"
                  value={officeAddress}
                  onChange={(e) => setOfficeAddress(e.target.value)}
                />
              </div>
              <div className="md:col-span-2">
                <label className="auth-phone-label" htmlFor="checkout-delivery-phone">
                  Delivery contact phone (courier calls on arrival)
                </label>
                <input
                  id="checkout-delivery-phone"
                  className="auth-text-input mt-1.5"
                  type="tel"
                  placeholder="024 000 0000"
                  value={deliveryContactPhone}
                  onChange={(e) => setDeliveryContactPhone(e.target.value)}
                />
              </div>
            </div>
          )}
        </section>

        <section className="checkout-section">
          <h2>2. How you’ll pay for food</h2>
          <button
            type="button"
            className={`payment-choice ${mode === "momo" ? "selected" : ""}`}
            onClick={() => setMode("momo")}
          >
            <Smartphone size={22} />
            <span>
              <strong>MoMo, directly to {vendorName}</strong>
              <small>
                Send food {money(subtotal)} to {vendorMomo} with your order reference. Delivery{" "}
                {money(deliveryFeePesewas)} is cash to the courier.
              </small>
            </span>
            <span className="radio-dot" />
          </button>
          <button
            type="button"
            className={`payment-choice ${mode === "cash" ? "selected" : ""}`}
            disabled={!canPayCash(subtotal)}
            onClick={() => setMode("cash")}
          >
            <Banknote size={22} />
            <span>
              <strong>Cash at delivery</strong>
              <small>
                {canPayCash(subtotal)
                  ? `Pay ${money(subtotal + deliveryFeePesewas)} to your courier, including food and delivery.`
                  : "Food orders above GH¢300.00 cannot be paid in cash."}
              </small>
            </span>
            <span className="radio-dot" />
          </button>
          <div className="checkout-info">
            <ShieldCheck size={19} />
            <span>
              {BRAND_NAME} never collects your food or delivery money. Registered couriers receive
              an instant SMS dispatch alert as soon as your order is placed.
            </span>
          </div>
        </section>

        <section className="checkout-section">
          <h2>3. Anything for the kitchen?</h2>
          <label className="sr-only" htmlFor="notes">
            Notes for the kitchen
          </label>
          <textarea
            id="notes"
            maxLength={140}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="A little less pepper? Let the kitchen know."
          />
          <span className="notes-count">{notes.length}/140</span>
        </section>

        <div className="preview-alert">
          <strong>Instant courier SMS dispatch.</strong>
          <p>
            Confirming this order dispatches a live alert to registered couriers with your chosen{" "}
            {deliveryType === "office" ? "office floor and contact number" : "handover point"}.
          </p>
        </div>

        <label className="consent-line">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I confirm my handover point / office address and delivery details are accurate.
        </label>
        {maintenanceMode && (
          <div className="preview-alert">
            <strong>Maintenance in progress</strong>
            <p>{maintenanceBanner}</p>
          </div>
        )}
        <button
          className="primary-button place-order"
          disabled={!consent || !slotOpen || maintenanceMode || mutation.isPending}
          onClick={() => (isSignedIn ? mutation.mutate() : openAuthForRole("customer"))}
        >
          {mutation.isPending
            ? "Placing order & alerting couriers…"
            : maintenanceMode
              ? "Paused for maintenance"
              : !slotOpen
                ? "Slot closed"
                : isSignedIn
                  ? "Place lunch order"
                  : "Sign in to place lunch order"}
          <ArrowRight size={18} />
        </button>
      </section>
      <Basket checkout />
    </div>
  );
}

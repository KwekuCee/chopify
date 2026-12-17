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
  Clock3,
} from "lucide-react";
import { useChopGate } from "@/components/chopgate/provider";
import { Basket } from "@/components/chopgate/cart";
import { ActiveDeliveryCard } from "@/components/chopgate/delivery-tracker";
import {
  BRAND_NAME,
  catalogOptions,
  getLunchSlotOpen,
  getVendorMomoNumber,
  PILOT_SITE,
  pageHead,
  type PreviewOrder,
} from "@/lib/catalog";
import {
  canPayCash,
  DELIVERY_FEE_PESEWAS,
  foodSubtotal,
  isTimeInBreakWindow,
  money,
  outsideBreakDeliveryFeePesewas,
  type DeliveryWindow,
} from "@/lib/money";
import {
  getPublicOpsConfigFn,
  placeConnectedOrderAndNotifyFn,
  submitCustomerMomoReferenceFn,
} from "@/lib/ops.functions";
import type { SmsDispatchAlert } from "@/lib/ops-types";
import { toast } from "sonner";
import { z } from "zod";

const trackingItemsSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    quantity: z.number(),
    price_pesewas: z.number(),
  }),
);

export const Route = createFileRoute("/checkout")({
  head: () =>
    pageHead(
      "Your lunch checkout",
      "Choose a handover point or enter your office floor and contact, review your lunch, and place your order.",
    ),
  component: Checkout,
});

function Checkout() {
  const { cart, notes, setNotes, user, account, openAuthForRole, signOutSession, clear } =
    useChopGate();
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
  const standardBreakFeePesewas = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const outsideBreakOrdersToday = publicOps?.outsideBreakOrdersToday ?? 0;
  const outsideBreakFeePesewas =
    publicOps?.outsideBreakFeePesewas ??
    outsideBreakDeliveryFeePesewas(outsideBreakOrdersToday + 1);

  const [deliveryWindow, setDeliveryWindow] = useState<DeliveryWindow>("break");
  const [requestedDeliveryTime, setRequestedDeliveryTime] = useState("1:30 PM");
  const deliveryFeePesewas =
    deliveryWindow === "outside_break" ? outsideBreakFeePesewas : standardBreakFeePesewas;
  const outsideBreakTimeInvalid =
    deliveryWindow === "outside_break" &&
    Boolean(requestedDeliveryTime.trim()) &&
    isTimeInBreakWindow(requestedDeliveryTime);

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
  const [momoReference, setMomoReference] = useState("");
  const [momoReferenceSubmitted, setMomoReferenceSubmitted] = useState(false);
  const [consent, setConsent] = useState(false);
  const qc = useQueryClient();
  const subtotal = foodSubtotal(cart);
  const vendorId = cart[0]?.vendor_id ?? "";
  const vendorName =
    catalog?.vendors.find((v) => v.id === vendorId)?.name ?? "your selected kitchen";
  const vendorMomo = getVendorMomoNumber(vendorId);
  const isSignedIn = account?.role === "customer" || (!account && Boolean(user));
  const isWrongRole = Boolean(account && account.role !== "customer");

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
      if (outsideBreakTimeInvalid) {
        throw new Error(
          "Selected time is inside the 12:00 PM – 1:00 PM break. Choose the standard break slot instead.",
        );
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
          deliveryWindow,
          requestedDeliveryTime:
            deliveryWindow === "outside_break"
              ? requestedDeliveryTime.trim()
              : (publicOps?.settings.handoverLabel ?? "12:30 PM"),
          handoverPointId:
            deliveryType === "handover_point" ? (selectedHandover?.id ?? null) : null,
          officeAddress: deliveryType === "office" ? officeAddress.trim() : "",
          deliveryContactPhone: deliveryContactPhone.trim(),
          customerName: account?.fullName || user?.email || "Customer",
        },
      });

      const resolvedOrder: PreviewOrder = {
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
      void qc.invalidateQueries({ queryKey: ["public-ops-config"] });
      void qc.invalidateQueries({ queryKey: ["courier-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      toast.success(`Order ${placedOrder.order_number} placed. The kitchen has been notified.`);
      if (smsAlert.channel !== "notify") {
        toast.warning(
          `Kitchen SMS delivery could not be confirmed: ${smsAlert.providerMessage || "Check the SMS configuration."}`,
        );
      }
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : "Could not place order."),
  });

  const momoReferenceMutation = useMutation({
    mutationFn: async () => {
      if (!order) throw new Error("Place the order before submitting a payment reference.");
      return submitCustomerMomoReferenceFn({
        data: { orderId: order.id, reference: momoReference },
      });
    },
    onSuccess: ({ reference }) => {
      setMomoReference(reference);
      setMomoReferenceSubmitted(true);
      toast.success("Payment reference sent to the vendor for confirmation.");
      void qc.invalidateQueries({ queryKey: ["vendor-portal-data"] });
      void qc.invalidateQueries({ queryKey: ["connected-orders"] });
    },
    onError: (error) =>
      toast.error(
        error instanceof Error ? error.message : "Could not submit the payment reference.",
      ),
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
        <span className="eyebrow">ORDER SAVED · KITCHEN NOTIFIED</span>
        <h1>Your lunch order is placed.</h1>
        <p>
          The kitchen has received your order. Eligible couriers are alerted when it is marked ready
          for pickup.
        </p>

        {smsDispatchInfo && (
          <div className="checkout-info w-full max-w-xl text-left">
            <BellRing size={19} />
            <span>
              <strong>Kitchen SMS:</strong>{" "}
              {smsDispatchInfo.channel === "notify"
                ? `Sent to the kitchen SMS provider for ${smsDispatchInfo.recipientCount} number(s).`
                : `Delivery could not be confirmed. ${smsDispatchInfo.providerMessage || "Check the SMS configuration."}`}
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
            <label className="sr-only" htmlFor="momo-payment-reference">
              MoMo transaction reference
            </label>
            <input
              id="momo-payment-reference"
              className="auth-text-input mt-2"
              value={momoReference}
              onChange={(event) => {
                setMomoReference(event.target.value);
                setMomoReferenceSubmitted(false);
              }}
              placeholder="Enter your MoMo transaction reference"
              maxLength={80}
              disabled={momoReferenceSubmitted}
            />
            <button
              className={momoReferenceSubmitted ? "primary-button" : "outline-button"}
              disabled={momoReferenceSubmitted || momoReferenceMutation.isPending}
              onClick={() => momoReferenceMutation.mutate()}
            >
              {momoReferenceSubmitted
                ? "Reference sent · Awaiting vendor confirmation"
                : momoReferenceMutation.isPending
                  ? "Sending reference…"
                  : "Submit payment reference"}
            </button>
          </div>
        ) : null}
        <div className="confirmation-card">
          <span>
            {order.order_number} · {confirmedVendor}
          </span>
          <h3>Handover code</h3>
          <strong className="handover-code tabular-nums">{order.handover_code}</strong>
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
        <div className="w-full max-w-xl text-left">
          <ActiveDeliveryCard
            order={{
              id: order.id,
              orderNumber: order.order_number,
              vendorId: order.vendor_id,
              vendorName: confirmedVendor,
              items: trackingItemsSchema.safeParse(order.items).data ?? [],
              foodTotalPesewas: order.food_total_pesewas,
              deliveryFeePesewas: order.delivery_fee_pesewas,
              paymentMode: order.payment_mode,
              dropPoint: order.drop_point,
              handoverCode: order.handover_code,
              status: order.status,
              createdAt: order.created_at,
            }}
            catalogItems={catalog?.items}
          />
        </div>
        <Link to="/orders" search={{ order: order.order_number }} className="primary-button">
          Track live delivery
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
          <div className="space-y-2.5">
            <span className="auth-phone-label block">Delivery window &amp; rate</span>
            <button
              type="button"
              className={`payment-choice ${deliveryWindow === "break" ? "selected" : ""}`}
              onClick={() => setDeliveryWindow("break")}
              disabled={!slotOpen}
            >
              <Clock3 size={22} />
              <span>
                <strong>Break time (12:00 PM – 1:00 PM) · {money(standardBreakFeePesewas)}</strong>
                <small>
                  {slotOpen
                    ? `Standard ${publicOps?.settings.handoverLabel ?? "12:30 PM"} lunch run (order by ${publicOps?.settings.cutoffLabel ?? "11:30 AM"}).`
                    : "Closed · Recess / Holiday"}
                </small>
              </span>
              <span className="radio-dot" />
            </button>

            <button
              type="button"
              className={`payment-choice ${deliveryWindow === "outside_break" ? "selected" : ""}`}
              onClick={() => setDeliveryWindow("outside_break")}
              disabled={!slotOpen}
            >
              <Clock3 size={22} />
              <span>
                <strong>Outside break time · {money(outsideBreakFeePesewas)} each right now</strong>
                <small>
                  Pooled rate for deliveries outside 12:00 PM – 1:00 PM ({outsideBreakOrdersToday}{" "}
                  active today): 1–3 orders GH¢8.00 each · 4–6 orders GH¢7.00 each · 7+ orders
                  GH¢6.00 each.
                </small>
              </span>
              <span className="radio-dot" />
            </button>
          </div>

          {deliveryWindow === "outside_break" && (
            <div className="mt-4 space-y-2">
              <label htmlFor="checkout-outside-break-time">
                Preferred delivery time (outside 12:00 PM – 1:00 PM)
                <select
                  id="checkout-outside-break-time"
                  value={requestedDeliveryTime}
                  onChange={(e) => setRequestedDeliveryTime(e.target.value)}
                >
                  <option value="10:30 AM">10:30 AM (Before break)</option>
                  <option value="11:00 AM">11:00 AM (Before break)</option>
                  <option value="11:30 AM">11:30 AM (Before break)</option>
                  <option value="1:30 PM">1:30 PM (After break)</option>
                  <option value="2:00 PM">2:00 PM (After break)</option>
                  <option value="2:30 PM">2:30 PM (After break)</option>
                  <option value="3:00 PM">3:00 PM (After break)</option>
                  <option value="4:00 PM">4:00 PM (After break)</option>
                </select>
              </label>
              <p className="small muted">
                As more outside-break orders come in today, everyone in today&apos;s outside-break
                pool drops to the lower per-person tier automatically.
              </p>
              {outsideBreakTimeInvalid && (
                <p className="small text-destructive">
                  Please choose a time before 12:00 PM or after 1:00 PM.
                </p>
              )}
            </div>
          )}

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
          disabled={
            !consent ||
            !slotOpen ||
            maintenanceMode ||
            outsideBreakTimeInvalid ||
            mutation.isPending
          }
          onClick={async () => {
            if (isSignedIn) {
              mutation.mutate();
              return;
            }
            if (isWrongRole) {
              await signOutSession();
            }
            openAuthForRole("customer");
          }}
        >
          {mutation.isPending
            ? "Placing order & alerting couriers…"
            : maintenanceMode
              ? "Paused for maintenance"
              : !slotOpen
                ? "Slot closed"
                : isSignedIn
                  ? "Place lunch order"
                  : isWrongRole
                    ? "Switch to Customer account to order"
                    : "Sign in to place lunch order"}
          <ArrowRight size={18} />
        </button>
      </section>
      <Basket
        checkout
        deliveryFeePesewas={deliveryFeePesewas}
        isOutsideBreak={deliveryWindow === "outside_break"}
        handoverLabel={
          deliveryWindow === "outside_break"
            ? requestedDeliveryTime
            : (publicOps?.settings.handoverLabel ?? "12:30 PM")
        }
      />
    </div>
  );
}

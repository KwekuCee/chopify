import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bike,
  CreditCard,
  MapPin,
  PackageCheck,
  Phone,
  Smartphone,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useChopGate } from "@/components/chopgate/provider";
import { DirectMomoStkBox } from "@/components/chopgate/direct-momo-stk-box";
import { BLUE_GATE_PICKUP_FEE_PESEWAS, money } from "@/lib/money";
import {
  beginBlueGateFeeKorapayFn,
  cancelBlueGatePickupFn,
  createBlueGatePickupFn,
  getCustomerWalletFn,
  listMyBlueGatePickupsFn,
} from "@/lib/ops.functions";
import type { BlueGateItemPaymentStatus } from "@/lib/ops-types";
import { clearFormDraft, loadFormDraft, useFormDraftPersistence } from "@/lib/form-draft";
import { useIdempotencyKey } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";

const BLUE_GATE_DRAFT_ID = "blue_gate_draft_v1";

type BlueGateDraft = {
  outsideVendorName: string;
  outsideRiderName: string;
  outsideRiderPhone: string;
  itemDescription: string;
  itemCostGhs: string;
  itemPaymentStatus: BlueGateItemPaymentStatus;
  deliveryDestination: string;
  customerPhone: string;
  feePaymentMode: "cash_on_delivery" | "korapay" | "wallet";
  notes: string;
  outsideRiderEtaMinutes: number;
};

type BlueGateFieldErrors = Partial<
  Record<
    | "outsideRiderName"
    | "outsideRiderPhone"
    | "itemDescription"
    | "customerPhone"
    | "deliveryDestination",
    string
  >
>;

const STATUS_LABEL: Record<string, string> = {
  open: "Waiting for courier",
  accepted: "Courier heading to Blue Gate",
  picked_up: "Picked up — on the way to you",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

const PAYMENT_STATUS_LABEL: Record<BlueGateItemPaymentStatus, string> = {
  prepaid: "Already paid to outside vendor",
  pay_on_arrival: "I'll pay the outside rider directly",
  cod_paid_by_courier: "Courier pays at Blue Gate (reimburse on handover)",
};

export function BlueGateBookingSection({
  accountId,
  defaultPhone,
  defaultDestination,
}: {
  accountId: string;
  defaultPhone?: string;
  defaultDestination?: string;
}) {
  const queryClient = useQueryClient();
  const { account } = useChopGate();
  const initialDraft = useMemo(() => loadFormDraft<BlueGateDraft>(BLUE_GATE_DRAFT_ID), []);
  const [outsideVendorName, setOutsideVendorName] = useState(initialDraft?.outsideVendorName ?? "");
  const [outsideRiderName, setOutsideRiderName] = useState(initialDraft?.outsideRiderName ?? "");
  const [outsideRiderPhone, setOutsideRiderPhone] = useState(initialDraft?.outsideRiderPhone ?? "");
  const [itemDescription, setItemDescription] = useState(initialDraft?.itemDescription ?? "");
  const [itemCostGhs, setItemCostGhs] = useState(initialDraft?.itemCostGhs ?? "");
  const [itemPaymentStatus, setItemPaymentStatus] = useState<BlueGateItemPaymentStatus>(
    initialDraft?.itemPaymentStatus ?? "prepaid",
  );
  const [deliveryDestination, setDeliveryDestination] = useState(
    initialDraft?.deliveryDestination || defaultDestination || "",
  );
  const [customerPhone, setCustomerPhone] = useState(
    initialDraft?.customerPhone || defaultPhone || "",
  );
  const [feePaymentMode, setFeePaymentMode] = useState<"cash_on_delivery" | "korapay" | "wallet">(
    initialDraft?.feePaymentMode ?? "cash_on_delivery",
  );
  const [payingPickupId, setPayingPickupId] = useState<string | null>(null);
  const [cancellingPickupId, setCancellingPickupId] = useState<string | null>(null);
  const [openStkPickupId, setOpenStkPickupId] = useState<string | null>(null);
  const [notes, setNotes] = useState(initialDraft?.notes ?? "");
  const [outsideRiderEtaMinutes, setOutsideRiderEtaMinutes] = useState(
    typeof initialDraft?.outsideRiderEtaMinutes === "number"
      ? initialDraft.outsideRiderEtaMinutes
      : 15,
  );
  const [fieldErrors, setFieldErrors] = useState<BlueGateFieldErrors>({});
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const bookingIdempotency = useIdempotencyKey("blue_gate_pickup");

  const draftPayload = useMemo<BlueGateDraft>(
    () => ({
      outsideVendorName,
      outsideRiderName,
      outsideRiderPhone,
      itemDescription,
      itemCostGhs,
      itemPaymentStatus,
      deliveryDestination,
      customerPhone,
      feePaymentMode,
      notes,
      outsideRiderEtaMinutes,
    }),
    [
      outsideVendorName,
      outsideRiderName,
      outsideRiderPhone,
      itemDescription,
      itemCostGhs,
      itemPaymentStatus,
      deliveryDestination,
      customerPhone,
      feePaymentMode,
      notes,
      outsideRiderEtaMinutes,
    ],
  );
  useFormDraftPersistence(BLUE_GATE_DRAFT_ID, draftPayload, true);

  useEffect(() => {
    if (!deliveryDestination && defaultDestination) {
      setDeliveryDestination(defaultDestination);
    }
  }, [defaultDestination, deliveryDestination]);

  useEffect(() => {
    if (!customerPhone && defaultPhone) {
      setCustomerPhone(defaultPhone);
    }
  }, [defaultPhone, customerPhone]);

  const { data: bookings = [] } = useQuery({
    queryKey: ["my-blue-gate-pickups", accountId],
    queryFn: () => listMyBlueGatePickupsFn(),
    refetchInterval: 10_000,
  });

  const { data: customerWallet } = useQuery({
    queryKey: ["customer-wallet", accountId],
    queryFn: () => getCustomerWalletFn(),
    enabled: Boolean(accountId),
    staleTime: 10_000,
  });
  const walletBalancePesewas = customerWallet?.balancePesewas ?? 0;
  const canPayWithWallet = walletBalancePesewas >= BLUE_GATE_PICKUP_FEE_PESEWAS;

  const bookMutation = useMutation({
    mutationFn: () => {
      const parsedCost = Number(itemCostGhs);
      const itemCostPesewas =
        Number.isFinite(parsedCost) && parsedCost > 0 ? Math.round(parsedCost * 100) : 0;
      return createBlueGatePickupFn({
        data: {
          outsideVendorName: outsideVendorName.trim(),
          outsideRiderName: outsideRiderName.trim(),
          outsideRiderPhone: outsideRiderPhone.trim(),
          itemDescription: itemDescription.trim(),
          itemCostPesewas,
          itemPaymentStatus,
          deliveryDestination: deliveryDestination.trim(),
          customerPhone: customerPhone.trim(),
          notes: notes.trim(),
          feePaymentMode,
          outsideRiderEtaMinutes,
          idempotencyKey: bookingIdempotency.getKey(),
        },
      });
    },
    onSuccess: (created) => {
      bookingIdempotency.rotateKey();
      clearFormDraft(BLUE_GATE_DRAFT_ID);
      setFieldErrors({});
      setBookingError(null);
      toast.success(
        `Blue Gate courier booked (${created.bookingNumber}). Share handover PIN ${created.handoverCode} upon delivery.`,
      );
      setOutsideVendorName("");
      setOutsideRiderName("");
      setOutsideRiderPhone("");
      setItemDescription("");
      setItemCostGhs("");
      setNotes("");
      void queryClient.invalidateQueries({ queryKey: ["my-blue-gate-pickups", accountId] });
      void queryClient.invalidateQueries({ queryKey: ["customer-wallet", accountId] });
    },
    onError: (err) => {
      const msg = reportAndFormatError(
        "blue-gate.book",
        err,
        "We couldn't book your Blue Gate courier right now. Check the details and try again.",
        "order",
      );
      setBookingError(msg);
      toast.error(msg);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (pickupId: string) => {
      setCancellingPickupId(pickupId);
      return cancelBlueGatePickupFn({ data: { pickupId } });
    },
    onSuccess: () => {
      toast.success("Blue Gate pickup cancelled.");
      void queryClient.invalidateQueries({ queryKey: ["my-blue-gate-pickups", accountId] });
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError(
          "blue-gate.cancel",
          err,
          "We couldn't cancel this booking right now. Please try again.",
          "order",
        ),
      );
    },
    onSettled: () => {
      setCancellingPickupId(null);
    },
  });

  const handleBookSubmit = () => {
    if (bookMutation.isPending) return;
    const nextErrors: BlueGateFieldErrors = {};
    if (outsideRiderName.trim().length < 2) {
      nextErrors.outsideRiderName = "Enter the outside rider's name.";
    }
    if (outsideRiderPhone.replace(/\D/g, "").length < 9) {
      nextErrors.outsideRiderPhone = "Enter a valid phone number for the outside rider.";
    }
    if (itemDescription.trim().length < 3) {
      nextErrors.itemDescription = "Briefly describe what is being delivered.";
    }
    if (customerPhone.replace(/\D/g, "").length < 9) {
      nextErrors.customerPhone = "Enter a phone number our courier can reach you on.";
    }
    if (deliveryDestination.trim().length < 3) {
      nextErrors.deliveryDestination = "Enter your building, floor, or room number.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setBookingError(null);
      return;
    }
    setFieldErrors({});
    setBookingError(null);
    bookMutation.mutate();
  };

  return (
    <section
      id="blue-gate-pickup"
      className="account-card space-y-4"
      aria-labelledby="blue-gate-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="eyebrow">OUTSIDE DELIVERY PICKUP</span>
          <h2 id="blue-gate-heading" className="mt-0.5 flex items-center gap-2">
            <Bike size={20} /> Book a Courier from Blue Gate
          </h2>
        </div>
        <div className="rounded-xl bg-muted px-3 py-2 text-right">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Flat fee
          </div>
          <div className="text-lg font-extrabold tabular-nums text-foreground">
            {money(BLUE_GATE_PICKUP_FEE_PESEWAS)}
          </div>
        </div>
      </div>

      <form
        noValidate
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          handleBookSubmit();
        }}
      >
        <label className="text-xs font-semibold text-foreground">
          Outside rider&apos;s name *
          <input
            required
            className="auth-text-input mt-1"
            placeholder="e.g. Kwame Boateng"
            value={outsideRiderName}
            aria-invalid={Boolean(fieldErrors.outsideRiderName)}
            onChange={(e) => {
              setOutsideRiderName(e.target.value);
              setFieldErrors((prev) =>
                prev.outsideRiderName
                  ? (() => {
                      const next = { ...prev };
                      delete next.outsideRiderName;
                      return next;
                    })()
                  : prev,
              );
            }}
          />
          {fieldErrors.outsideRiderName && (
            <p className="cg-field-error" role="alert">
              {fieldErrors.outsideRiderName}
            </p>
          )}
        </label>
        <label className="text-xs font-semibold text-foreground">
          Outside rider&apos;s phone *
          <input
            required
            inputMode="tel"
            className="auth-text-input mt-1"
            placeholder="024 000 0000"
            value={outsideRiderPhone}
            aria-invalid={Boolean(fieldErrors.outsideRiderPhone)}
            onChange={(e) => {
              setOutsideRiderPhone(e.target.value);
              setFieldErrors((prev) =>
                prev.outsideRiderPhone
                  ? (() => {
                      const next = { ...prev };
                      delete next.outsideRiderPhone;
                      return next;
                    })()
                  : prev,
              );
            }}
          />
          {fieldErrors.outsideRiderPhone && (
            <p className="cg-field-error" role="alert">
              {fieldErrors.outsideRiderPhone}
            </p>
          )}
        </label>
        <label className="text-xs font-semibold text-foreground">
          Outside vendor / restaurant (optional)
          <input
            className="auth-text-input mt-1"
            placeholder="e.g. Osu Food Hub"
            value={outsideVendorName}
            onChange={(e) => setOutsideVendorName(e.target.value)}
          />
        </label>
        <label className="text-xs font-semibold text-foreground">
          Item cost (GH¢, optional)
          <input
            type="number"
            min={0}
            step="0.5"
            className="auth-text-input mt-1 tabular-nums"
            placeholder="e.g. 60.00"
            value={itemCostGhs}
            onChange={(e) => setItemCostGhs(e.target.value)}
          />
        </label>
        <label className="text-xs font-semibold text-foreground sm:col-span-2">
          What is being delivered? *
          <input
            required
            className="auth-text-input mt-1"
            placeholder="e.g. 2 packs fried rice and grilled chicken in a brown bag"
            value={itemDescription}
            aria-invalid={Boolean(fieldErrors.itemDescription)}
            onChange={(e) => {
              setItemDescription(e.target.value);
              setFieldErrors((prev) =>
                prev.itemDescription
                  ? (() => {
                      const next = { ...prev };
                      delete next.itemDescription;
                      return next;
                    })()
                  : prev,
              );
            }}
          />
          {fieldErrors.itemDescription && (
            <p className="cg-field-error" role="alert">
              {fieldErrors.itemDescription}
            </p>
          )}
        </label>
        <label className="text-xs font-semibold text-foreground">
          Item payment status
          <select
            className="auth-text-input mt-1"
            value={itemPaymentStatus}
            onChange={(e) => setItemPaymentStatus(e.target.value as BlueGateItemPaymentStatus)}
          >
            <option value="prepaid">Already paid to outside vendor</option>
            <option value="pay_on_arrival">Pay outside rider on arrival</option>
            <option value="cod_paid_by_courier">Courier pays at Blue Gate</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-foreground">
          Your contact phone *
          <input
            required
            inputMode="tel"
            className="auth-text-input mt-1"
            placeholder="024 000 0000"
            value={customerPhone}
            aria-invalid={Boolean(fieldErrors.customerPhone)}
            onChange={(e) => {
              setCustomerPhone(e.target.value);
              setFieldErrors((prev) =>
                prev.customerPhone
                  ? (() => {
                      const next = { ...prev };
                      delete next.customerPhone;
                      return next;
                    })()
                  : prev,
              );
            }}
          />
          {fieldErrors.customerPhone && (
            <p className="cg-field-error" role="alert">
              {fieldErrors.customerPhone}
            </p>
          )}
        </label>
        <label className="text-xs font-semibold text-foreground sm:col-span-2">
          Deliver to (office building, floor, room) *
          <input
            required
            className="auth-text-input mt-1"
            placeholder="e.g. Job 600, 4th Floor, Room 408"
            value={deliveryDestination}
            aria-invalid={Boolean(fieldErrors.deliveryDestination)}
            onChange={(e) => {
              setDeliveryDestination(e.target.value);
              setFieldErrors((prev) =>
                prev.deliveryDestination
                  ? (() => {
                      const next = { ...prev };
                      delete next.deliveryDestination;
                      return next;
                    })()
                  : prev,
              );
            }}
          />
          {fieldErrors.deliveryDestination && (
            <p className="cg-field-error" role="alert">
              {fieldErrors.deliveryDestination}
            </p>
          )}
        </label>
        <label className="text-xs font-semibold text-foreground sm:col-span-2">
          Extra notes (optional)
          <input
            className="auth-text-input mt-1"
            placeholder="e.g. Call me once you reach Blue Gate"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <label className="text-xs font-semibold text-foreground">
          Outside rider ETA to Blue Gate
          <select
            className="auth-text-input mt-1"
            value={outsideRiderEtaMinutes}
            onChange={(e) => setOutsideRiderEtaMinutes(Number(e.target.value))}
          >
            <option value={0}>At Blue Gate now</option>
            <option value={5}>~5 min away</option>
            <option value={10}>~10 min away</option>
            <option value={15}>~15 min away</option>
            <option value={25}>~25 min away</option>
            <option value={35}>~35 min away</option>
            <option value={45}>~45+ min away</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-foreground">
          GH¢7.00 courier fee payment
          <select
            className="auth-text-input mt-1"
            value={feePaymentMode}
            onChange={(e) => {
              const v = e.target.value;
              setFeePaymentMode(
                v === "wallet" ? "wallet" : v === "korapay" ? "korapay" : "cash_on_delivery",
              );
            }}
          >
            <option value="cash_on_delivery">Pay GH¢7.00 cash on delivery</option>
            <option value="wallet" disabled={!canPayWithWallet}>
              Pay GH¢7.00 with Chopify Wallet (Bal: {money(walletBalancePesewas)}
              {!canPayWithWallet ? " · deposit needed" : ""})
            </option>
            <option value="korapay">Prepay GH¢7.00 online (MoMo / Card)</option>
          </select>
        </label>
        {bookingError && (
          <div className="sm:col-span-2 cg-payment-error-banner" role="alert">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <div>
              <strong>Booking could not be submitted</strong>
              <p className="mt-0.5">{bookingError}</p>
            </div>
          </div>
        )}
        <div className="sm:col-span-2 flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="submit"
            className="primary-button min-h-[44px]"
            disabled={bookMutation.isPending}
          >
            <Bike size={16} />
            {bookMutation.isPending ? "Booking courier…" : "Book Blue Gate pickup · GH¢7.00"}
          </button>
        </div>
      </form>

      {bookings.length > 0 && (
        <div className="space-y-2.5 border-t border-border pt-4">
          <h3 className="text-sm font-bold text-foreground">Your Blue Gate pickups</h3>
          {bookings.map((booking) => (
            <div
              key={booking.id}
              className="rounded-xl border border-border bg-background p-3.5 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <strong className="tabular-nums">{booking.bookingNumber}</strong>{" "}
                  <span className="text-xs font-semibold text-muted-foreground">
                    · {STATUS_LABEL[booking.status] ?? booking.status}
                  </span>
                  <p className="mt-1 font-medium text-foreground">{booking.itemDescription}</p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Handover PIN</div>
                  <div className="text-base font-extrabold tabular-nums tracking-wider text-foreground">
                    {booking.handoverCode}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} /> Blue Gate → {booking.deliveryDestination}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Phone size={12} /> Rider: {booking.outsideRiderName} ({booking.outsideRiderPhone}
                  )
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <PackageCheck size={12} /> Fee: {money(booking.deliveryFeePesewas)}
                  {booking.itemCostPesewas > 0 ? ` · Item: ${money(booking.itemCostPesewas)}` : ""}
                </span>
                {typeof booking.outsideRiderEtaMinutes === "number" && (
                  <span className="tabular-nums font-medium text-foreground">
                    ETA ~{booking.outsideRiderEtaMinutes} min
                  </span>
                )}
              </div>
              {booking.status === "open" && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  {!booking.initialAlertSentAt && booking.alertScheduledAt && (
                    <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-muted-foreground tabular-nums">
                      Alerts at{" "}
                      {new Date(booking.alertScheduledAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  )}
                  {booking.initialAlertSentAt && !booking.realertSentAt && (
                    <span className="rounded-md border border-emerald-500/40 bg-emerald-50 px-2 py-0.5 text-emerald-800">
                      Couriers alerted
                    </span>
                  )}
                  {booking.realertSentAt && !booking.backupAlertSentAt && (
                    <span className="rounded-md border border-amber-500/40 bg-amber-50 px-2 py-0.5 text-amber-800">
                      Re-alerted (3m)
                    </span>
                  )}
                  {booking.backupAlertSentAt && (
                    <span className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-0.5 text-destructive">
                      Backup called (7m)
                      {booking.backupEscalatedToCourierName
                        ? ` · ${booking.backupEscalatedToCourierName}`
                        : ""}
                    </span>
                  )}
                </div>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {PAYMENT_STATUS_LABEL[booking.itemPaymentStatus]} ·{" "}
                <strong className="text-foreground">
                  {booking.feePaymentStatus === "paid"
                    ? booking.feePaymentMode === "wallet"
                      ? "GH¢7.00 paid via Chopify Wallet"
                      : "GH¢7.00 fee paid"
                    : booking.feePaymentMode === "korapay"
                      ? "GH¢7.00 fee awaiting payment"
                      : "GH¢7.00 fee due on delivery"}
                </strong>
              </p>
              {booking.pickupProofPhotoUrl && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-border bg-muted/40 p-2 text-xs text-muted-foreground">
                  <img
                    src={booking.pickupProofPhotoUrl}
                    alt={`Blue Gate pickup proof for ${booking.bookingNumber}`}
                    className="h-12 w-12 rounded object-cover"
                  />
                  <span>Pickup proof</span>
                </div>
              )}
              {booking.assignedCourierName && (
                <p className="mt-1 text-xs font-medium text-foreground">
                  Chopify courier: {booking.assignedCourierName}
                  {booking.assignedCourierPhone ? ` · ${booking.assignedCourierPhone}` : ""}
                </p>
              )}
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                {booking.status !== "cancelled" &&
                  booking.status !== "delivered" &&
                  booking.feePaymentStatus !== "paid" && (
                    <>
                      <button
                        type="button"
                        className="outline-button min-h-[42px] text-xs"
                        onClick={() =>
                          setOpenStkPickupId((curr) => (curr === booking.id ? null : booking.id))
                        }
                      >
                        <Smartphone size={13} />
                        {openStkPickupId === booking.id
                          ? "Hide MoMo PIN prompt"
                          : "Pay GH¢7.00 with MoMo PIN"}
                      </button>
                      <button
                        type="button"
                        className="primary-button min-h-[42px] text-xs"
                        disabled={payingPickupId === booking.id}
                        onClick={async () => {
                          if (payingPickupId === booking.id) return;
                          setPayingPickupId(booking.id);
                          setPaymentErrors((prev) => {
                            if (!prev[booking.id]) return prev;
                            const next = { ...prev };
                            delete next[booking.id];
                            return next;
                          });
                          try {
                            const res = await beginBlueGateFeeKorapayFn({
                              data: { pickupId: booking.id },
                            });
                            window.location.assign(res.checkoutUrl);
                          } catch (err) {
                            const msg = reportAndFormatError(
                              "blue-gate.moolre-checkout",
                              err,
                              "We couldn't open online checkout right now. Try again or use the MoMo PIN prompt.",
                              "payment",
                            );
                            setPaymentErrors((prev) => ({ ...prev, [booking.id]: msg }));
                            setPayingPickupId(null);
                          }
                        }}
                      >
                        <CreditCard size={13} />
                        {payingPickupId === booking.id ? "Opening checkout…" : "Pay GH¢7.00 online"}
                      </button>
                    </>
                  )}
                {booking.status === "open" && (
                  <button
                    type="button"
                    className="outline-button min-h-[42px] text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
                    disabled={cancellingPickupId === booking.id || cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate(booking.id)}
                  >
                    <Trash2 size={13} />
                    {cancellingPickupId === booking.id ? "Cancelling…" : "Cancel booking"}
                  </button>
                )}
              </div>
              {paymentErrors[booking.id] && (
                <div className="cg-payment-error-banner mt-2" role="alert">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <strong>Payment didn&apos;t start</strong>
                    <p className="mt-0.5">{paymentErrors[booking.id]}</p>
                  </div>
                </div>
              )}
              {openStkPickupId === booking.id &&
                booking.status !== "cancelled" &&
                booking.status !== "delivered" &&
                booking.feePaymentStatus !== "paid" && (
                  <DirectMomoStkBox
                    purpose="blue_gate_fee"
                    targetId={booking.id}
                    amountPesewas={BLUE_GATE_PICKUP_FEE_PESEWAS}
                    defaultName={account?.fullName ?? ""}
                    defaultPhone={booking.customerPhone || defaultPhone || ""}
                    defaultEmail={account?.email ?? ""}
                    showEmailInput={!account?.email}
                    fallbackPending={payingPickupId === booking.id}
                    fallbackLabel="Pay GH¢7.00 online"
                    korapayError={paymentErrors[booking.id] ?? null}
                    onFallbackCheckout={async (email) => {
                      if (payingPickupId === booking.id) return;
                      setPayingPickupId(booking.id);
                      setPaymentErrors((prev) => {
                        if (!prev[booking.id]) return prev;
                        const next = { ...prev };
                        delete next[booking.id];
                        return next;
                      });
                      try {
                        const res = await beginBlueGateFeeKorapayFn({
                          data: {
                            pickupId: booking.id,
                            ...(email ? { customerEmail: email } : {}),
                          },
                        });
                        window.location.assign(res.checkoutUrl);
                      } catch (err) {
                        const msg = reportAndFormatError(
                          "blue-gate.moolre-fallback",
                          err,
                          "We couldn't open online checkout right now. Please try again.",
                          "payment",
                        );
                        setPaymentErrors((prev) => ({ ...prev, [booking.id]: msg }));
                        setPayingPickupId(null);
                      }
                    }}
                    onSettled={async () => {
                      setOpenStkPickupId(null);
                      setPaymentErrors((prev) => {
                        if (!prev[booking.id]) return prev;
                        const next = { ...prev };
                        delete next[booking.id];
                        return next;
                      });
                      await queryClient.invalidateQueries({
                        queryKey: ["my-blue-gate-pickups", accountId],
                      });
                    }}
                  />
                )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

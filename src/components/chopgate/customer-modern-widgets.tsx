import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Heart,
  Navigation,
  RotateCcw,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import { computeLunchCutoffCountdown } from "@/lib/portal-modernization";
import {
  loadFavouriteDishes,
  saveFavouriteDishes,
  type CustomerFavouriteDish,
} from "@/lib/customer-favourites";
import { getMyConnectedOrdersFn, submitSupportTicketFn } from "@/lib/ops.functions";
import { useChopGate } from "./provider";

/**
 * Live Accra 11:30 AM batch cutoff countdown bar.
 * Answers: "Will my food actually reach Parliament before my 1:00 PM meeting?"
 */
export function LunchCutoffStrip({ handoverLabel = "12:30 PM" }: { handoverLabel?: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const info = useMemo(
    () => computeLunchCutoffCountdown(now, 11, 30, handoverLabel),
    [now, handoverLabel],
  );

  const toneClass =
    info.phase === "closing_soon"
      ? "cg-cutoff-bar cg-cutoff-bar--closing"
      : info.phase === "cutoff_passed"
        ? "cg-cutoff-bar cg-cutoff-bar--closed"
        : "cg-cutoff-bar";

  return (
    <div className={toneClass} role="status" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2 text-foreground">
        <Clock size={15} className="text-primary shrink-0" />
        <strong className="tabular-nums text-[13px] font-bold tracking-tight">{info.label}</strong>
        <span className="text-muted-foreground" aria-hidden="true">
          ·
        </span>
        <span className="text-muted-foreground">{info.detail}</span>
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>Accra (GMT)</span>
        {pathname === "/orders" ? (
          <Link
            to="/"
            className="font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
          >
            Browse kitchens
          </Link>
        ) : (
          <Link
            to="/orders"
            className="font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
          >
            Track live drop
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * Customer Account Favourite Dishes panel with 1-tap reorder into basket.
 * Answers: "Can I reorder Tuesday's Jollof in 2 taps without hunting through menus?"
 */
export function CustomerFavouritesPanel({ accountId }: { accountId: string }) {
  const { add, clear } = useChopGate();
  const navigate = useNavigate();
  const [favourites, setFavourites] = useState<CustomerFavouriteDish[]>(() =>
    loadFavouriteDishes(accountId),
  );

  useEffect(() => {
    setFavourites(loadFavouriteDishes(accountId));
  }, [accountId]);

  const handleReorderDish = (dish: CustomerFavouriteDish) => {
    clear();
    add({
      id: dish.dishId,
      vendor_id: dish.vendorId,
      name: dish.dishName,
      description: `Reordered from ${dish.vendorName}`,
      price_pesewas: dish.pricePesewas,
      category: "Favourite",
      image_key: dish.imageKey || "jollof",
      available: true,
    });
    toast.success(`${dish.dishName} added to your lunch basket.`);
    void navigate({ to: "/checkout" });
  };

  const handleRemove = (dishId: string) => {
    const next = favourites.filter((d) => d.dishId !== dishId);
    saveFavouriteDishes(accountId, next);
    setFavourites(next);
    toast.success("Removed from your lunch favourites.");
  };

  return (
    <section className="account-card space-y-4" aria-labelledby="fav-dishes-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="eyebrow">ONE-TAP REORDER</span>
          <h2 id="fav-dishes-heading" className="mt-0.5 flex items-center gap-2">
            <Heart size={17} className="text-primary" /> Saved lunch favourites
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Reorder your go-to dishes in one tap straight into checkout.
          </p>
        </div>
        {favourites.length > 0 && (
          <span className="cg-mono-num text-xs text-muted-foreground">
            {favourites.length} saved
          </span>
        )}
      </div>

      {favourites.length === 0 ? (
        <div className="rounded-xl border border-border bg-muted/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-foreground">No saved dishes yet</p>
            <p className="text-xs text-muted-foreground">
              Save any dish from your recent orders on the Orders page to reorder it in one tap.
            </p>
          </div>
          <Link to="/" className="outline-button min-h-[40px] whitespace-nowrap shrink-0">
            <ShoppingBag size={15} />
            Browse kitchens
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {favourites.map((dish) => (
            <div
              key={dish.dishId}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{dish.dishName}</p>
                <p className="text-xs text-muted-foreground">
                  {dish.vendorName} ·{" "}
                  <span className="cg-mono-num font-semibold text-foreground">
                    {money(dish.pricePesewas)}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  className="primary-button min-h-[40px] px-3.5 text-xs whitespace-nowrap"
                  onClick={() => handleReorderDish(dish)}
                >
                  <RotateCcw size={14} />
                  Order again
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${dish.dishName} from favourites`}
                  className="outline-button min-h-[40px] px-2.5"
                  onClick={() => handleRemove(dish.dishId)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const ISSUE_OPTIONS = [
  { key: "missing_item", label: "Missing item or side" },
  { key: "spilled_pack", label: "Spilled or damaged pack" },
  { key: "wrong_meal", label: "Wrong meal received" },
  { key: "late_delivery", label: "Arrived past lunch window" },
  { key: "other", label: "Other delivery issue" },
] as const;

type IssueCategoryKey = (typeof ISSUE_OPTIONS)[number]["key"];

/**
 * Self-serve 3-tap order issue report drawer wired straight into Admin Support Tickets.
 * Answers: "Why was my order missing plantain, and how do I get it fixed fast?"
 */
export function OrderIssueReportModal({
  open,
  onClose,
  orderNumber,
  orderId,
  vendorName,
  customerName,
  customerPhone,
  customerEmail,
}: {
  open: boolean;
  onClose: () => void;
  orderNumber: string;
  orderId?: string | undefined;
  vendorName: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
}) {
  const [selectedCategory, setSelectedCategory] = useState<IssueCategoryKey>("missing_item");
  const [details, setDetails] = useState("");
  const [emailInput, setEmailInput] = useState(customerEmail);

  const submitMutation = useMutation({
    mutationFn: async () => {
      const selectedLabel =
        ISSUE_OPTIONS.find((opt) => opt.key === selectedCategory)?.label ?? "Order issue";
      const safeEmail = emailInput.trim() || customerEmail.trim() || "support@chopify.shop";
      return submitSupportTicketFn({
        data: {
          senderName: customerName || "Chopify customer",
          senderPhone: customerPhone || undefined,
          senderEmail: safeEmail,
          category: "customer",
          subject: `${selectedLabel} · ${orderNumber} (${vendorName})`,
          message:
            details.trim() ||
            `Customer reported "${selectedLabel}" on order ${orderNumber} from ${vendorName}.`,
          orderNumber,
          ...(orderId ? { orderId } : {}),
        },
      });
    },
    onSuccess: (res) => {
      toast.success(
        `Issue logged (${res.ticket.ticketNumber}). Our Accra ops team will follow up shortly.`,
      );
      setDetails("");
      onClose();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not submit issue report.");
    },
  });

  if (!open) return null;

  return (
    <div
      className="cg-cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="issue-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cg-cmdk-dialog max-w-lg p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="eyebrow">FAST RESOLUTION</span>
            <h2 id="issue-drawer-title" className="flex items-center gap-2 mt-0.5">
              <AlertTriangle size={18} className="text-primary" />
              Report an issue · <span className="cg-mono-num">{orderNumber}</span>
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {vendorName} · Creates a priority support ticket for our coordinator desk.
            </p>
          </div>
          <button
            type="button"
            className="outline-button min-h-[40px] px-2.5"
            aria-label="Close issue drawer"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-semibold text-foreground">What went wrong?</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {ISSUE_OPTIONS.map((option) => {
              const active = selectedCategory === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setSelectedCategory(option.key)}
                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-foreground hover:bg-muted/60"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {!customerEmail && (
          <label className="block text-xs font-semibold text-foreground">
            Contact email for follow-up *
            <input
              type="email"
              required
              className="auth-text-input mt-1"
              placeholder="you@example.com"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
            />
          </label>
        )}

        <label className="block text-xs font-semibold text-foreground">
          Quick note (optional)
          <textarea
            rows={3}
            className="auth-text-input mt-1 resize-none"
            placeholder="e.g. Fried plantain was missing from the Jollof pack..."
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </label>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button type="button" className="outline-button min-h-[44px]" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-button min-h-[44px]"
            disabled={submitMutation.isPending}
            onClick={() => submitMutation.mutate()}
          >
            {submitMutation.isPending ? "Submitting…" : "Submit issue report"}
          </button>
        </div>
      </div>
    </div>
  );
}

const ACTIVE_TRACKER_STATUS_LABEL: Record<string, string> = {
  awaiting_payment: "Awaiting MoMo",
  placed: "Order received",
  accepted: "Kitchen confirmed",
  preparing: "Cooking now",
  ready: "Ready for pickup",
  picked_up: "Courier on the way",
  at_gate: "Courier at drop point",
};

/**
 * Compact floating mini-tracker rendered on customer pages whenever an active
 * order is in progress (hidden on /orders and on partner/admin portals).
 */
export function FloatingActiveOrderBar() {
  const { account, user } = useChopGate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [dismissedOrderId, setDismissedOrderId] = useState("");

  const isCustomerView =
    !pathname.startsWith("/vendor") &&
    !pathname.startsWith("/courier") &&
    !pathname.startsWith("/admin") &&
    pathname !== "/orders";

  const enabled = Boolean(
    isCustomerView &&
    (user || account) &&
    account?.role !== "vendor" &&
    account?.role !== "courier",
  );

  const { data: myOrders = [] } = useQuery({
    queryKey: ["my-connected-orders-floating", account?.id ?? user?.id ?? "guest"],
    queryFn: () => getMyConnectedOrdersFn(),
    enabled,
    staleTime: 20_000,
    refetchInterval: enabled ? 30_000 : false,
  });

  const activeOrder = useMemo(
    () =>
      myOrders.find(
        (order) =>
          order.status !== "delivered" &&
          order.status !== "cancelled" &&
          order.status !== "locked" &&
          order.id !== dismissedOrderId,
      ) ?? null,
    [myOrders, dismissedOrderId],
  );

  if (!enabled || !activeOrder) return null;

  const statusText = ACTIVE_TRACKER_STATUS_LABEL[activeOrder.status] ?? "In progress";

  return (
    <aside className="cg-floating-tracker" aria-label="Active lunch order tracker">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
        <Navigation size={16} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-white truncate">
          {statusText} · <span className="cg-mono-num">{activeOrder.orderNumber}</span>
        </p>
        <p className="text-[11px] text-white/75 truncate">
          {activeOrder.vendorName} · PIN{" "}
          <strong className="cg-mono-num text-amber-300">{activeOrder.handoverCode}</strong>
        </p>
      </div>
      <Link
        to="/orders"
        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-white px-2.5 text-xs font-bold text-slate-900 whitespace-nowrap shrink-0 hover:bg-slate-100"
      >
        Track
        <ArrowRight size={13} />
      </Link>
      <button
        type="button"
        aria-label="Hide active order bar"
        className="p-1 text-white/60 hover:text-white"
        onClick={() => setDismissedOrderId(activeOrder.id)}
      >
        <X size={14} />
      </button>
    </aside>
  );
}

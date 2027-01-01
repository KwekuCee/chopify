import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Clock3,
  History as HistoryIcon,
  MapPin,
  Navigation,
  RotateCcw,
  ShoppingBag,
  Utensils,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { catalogOptions, pageHead, PILOT_SITE } from "@/lib/catalog";
import { money } from "@/lib/money";
import { supabase } from "@/lib/supabase-client";
import { useChopGate } from "@/components/chopgate/provider";
import { getMyConnectedOrdersFn } from "@/lib/ops.functions";
import { DataLoadGate, PageFieldsBlurPlaceholder } from "@/components/chopgate/loading-veil";

type OrderLineItem = {
  id: string;
  name: string;
  quantity: number;
  price_pesewas: number;
};

type HistoryOrderItem = {
  id: string;
  orderNumber: string;
  vendorId: string;
  vendorName: string;
  items: OrderLineItem[];
  foodTotalPesewas: number;
  deliveryFeePesewas: number;
  dropPoint: string;
  status: string;
  createdAt: string;
  deliveryMode?: "institutional_two_tier" | "direct_one_tier" | "direct_outside" | undefined;
  deliveryGate?: string | undefined;
};

type HistoryFilter = "all" | "active" | "completed" | "cancelled";

export const Route = createFileRoute("/history")({
  head: () =>
    pageHead(
      "Order History",
      "View all your active, completed, and past Chopify orders.",
      undefined,
      "/history",
      { noindex: true },
    ),
  component: OrderHistoryPage,
});

function isCompletedStatus(status: string): boolean {
  return status === "delivered" || status === "completed";
}

function isCancelledStatus(status: string): boolean {
  return status === "cancelled" || status === "rejected" || status === "refunded";
}

function isActiveStatus(status: string): boolean {
  return !isCompletedStatus(status) && !isCancelledStatus(status);
}

function formatStatusLabel(status: string): string {
  switch (status) {
    case "delivered":
    case "completed":
      return "Completed";
    case "cancelled":
    case "rejected":
    case "refunded":
      return "Cancelled";
    case "awaiting_payment":
      return "Awaiting payment";
    case "placed":
      return "Order placed";
    case "accepted":
    case "preparing":
      return "Preparing";
    case "ready":
      return "Ready for pickup";
    case "picked_up":
      return "On the way";
    case "at_gate":
      return "At gate";
    default:
      return status.replace(/_/g, " ");
  }
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-GH", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function OrderHistoryPage() {
  const navigate = useNavigate();
  const { user, account, ready, openAuthForRole, add } = useChopGate();
  const isCustomerSession = account?.role === "customer" || (!account && Boolean(user));
  const [filter, setFilter] = useState<HistoryFilter>("all");

  const { data: catalog } = useQuery(catalogOptions);

  const { data: connectedOrders, isPending: connectedPending } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerSession,
    queryFn: () => getMyConnectedOrdersFn(),
    staleTime: 15_000,
  });

  const { data: previewOrders, isPending: previewPending } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: Boolean(user) && isCustomerSession,
    queryFn: async () => {
      const result = await supabase
        .from("preview_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(80);
      if (result.error) throw result.error;
      return result.data;
    },
  });

  const allOrders = useMemo<HistoryOrderItem[]>(() => {
    const byNumber = new Map<string, HistoryOrderItem>();
    const connectedByNumber = new Map((connectedOrders ?? []).map((co) => [co.orderNumber, co]));

    for (const o of previewOrders ?? []) {
      const connected = connectedByNumber.get(o.order_number);
      const items = Array.isArray(o.items) ? (o.items as unknown as OrderLineItem[]) : [];
      const vendorName =
        connected?.vendorName ||
        catalog?.vendors.find((v) => v.id === o.vendor_id)?.name ||
        o.vendor_id;

      byNumber.set(o.order_number, {
        id: o.id,
        orderNumber: o.order_number,
        vendorId: o.vendor_id,
        vendorName,
        items,
        foodTotalPesewas: o.food_total_pesewas,
        deliveryFeePesewas: connected?.deliveryFeePesewas ?? o.delivery_fee_pesewas,
        dropPoint: connected?.dropPoint || o.drop_point || PILOT_SITE,
        status: connected?.status ?? o.status,
        createdAt: o.created_at,
        deliveryMode: connected?.dispatchTier,
        deliveryGate: connected?.gateName ?? undefined,
      });
    }

    for (const co of connectedOrders ?? []) {
      if (!byNumber.has(co.orderNumber)) {
        byNumber.set(co.orderNumber, {
          id: co.id,
          orderNumber: co.orderNumber,
          vendorId: co.vendorId,
          vendorName: co.vendorName,
          items: co.items.map((it) => ({
            id: it.id,
            name: it.name,
            quantity: it.quantity,
            price_pesewas: it.price_pesewas,
          })),
          foodTotalPesewas: co.foodTotalPesewas,
          deliveryFeePesewas: co.deliveryFeePesewas,
          dropPoint: co.dropPoint || PILOT_SITE,
          status: co.status,
          createdAt: co.createdAt,
          deliveryMode: co.dispatchTier,
          deliveryGate: co.gateName ?? undefined,
        });
      }
    }

    return Array.from(byNumber.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [connectedOrders, previewOrders, catalog?.vendors]);

  const counts = useMemo(() => {
    let active = 0;
    let completed = 0;
    let cancelled = 0;
    for (const order of allOrders) {
      if (isCompletedStatus(order.status)) completed += 1;
      else if (isCancelledStatus(order.status)) cancelled += 1;
      else active += 1;
    }
    return { all: allOrders.length, active, completed, cancelled };
  }, [allOrders]);

  const filteredOrders = useMemo(() => {
    if (filter === "active") return allOrders.filter((o) => isActiveStatus(o.status));
    if (filter === "completed") return allOrders.filter((o) => isCompletedStatus(o.status));
    if (filter === "cancelled") return allOrders.filter((o) => isCancelledStatus(o.status));
    return allOrders;
  }, [allOrders, filter]);

  function handleReorder(order: HistoryOrderItem) {
    const dishes = catalog?.items ?? [];
    let addedCount = 0;
    for (const line of order.items) {
      const match =
        dishes.find((d) => d.id === line.id) ??
        dishes.find(
          (d) => d.vendor_id === order.vendorId && d.name.toLowerCase() === line.name.toLowerCase(),
        );
      if (match) {
        for (let i = 0; i < Math.max(1, line.quantity); i += 1) {
          add(match);
        }
        addedCount += line.quantity;
      }
    }
    if (addedCount > 0) {
      toast.success(`Added ${addedCount} ${addedCount === 1 ? "item" : "items"} to basket`);
      void navigate({ to: "/checkout" });
    } else {
      toast.info("Opening kitchen menu");
      void navigate({ to: "/" });
    }
  }

  const filterTabs: Array<{ key: HistoryFilter; label: string; count: number }> = [
    { key: "all", label: "All", count: counts.all },
    { key: "active", label: "Active", count: counts.active },
    { key: "completed", label: "Completed", count: counts.completed },
    { key: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  const isLoadingOrders =
    isCustomerSession && (connectedPending || (Boolean(user) && previewPending));

  return (
    <div className="simple-page mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <HistoryIcon size={20} />
          </span>
          <div>
            <h1 className="m-0 text-xl font-black tracking-tight sm:text-2xl">Order History</h1>
          </div>
        </div>
        {isCustomerSession && counts.all > 0 && (
          <div className="flex items-center gap-1.5 text-xs font-bold tabular-nums">
            <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-700 dark:text-amber-300">
              {counts.active} Active
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">
              {counts.completed} Done
            </span>
          </div>
        )}
      </div>

      {!ready ? (
        <PageFieldsBlurPlaceholder />
      ) : !isCustomerSession ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl border border-border bg-card p-8 text-center shadow-sm"
        >
          <span className="mx-auto mb-3 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <HistoryIcon size={26} />
          </span>
          <h2 className="text-lg font-extrabold tracking-tight">Sign in to view your orders</h2>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <motion.button
              whileTap={{ scale: 0.97 }}
              type="button"
              className="primary-button rounded-full px-6"
              onClick={() => openAuthForRole("customer", "signin")}
            >
              Sign in
            </motion.button>
            <Link to="/" className="outline-button rounded-full px-5">
              Browse kitchens
            </Link>
          </div>
        </motion.div>
      ) : (
        <>
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-1"
            role="tablist"
            aria-label="Filter order history"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold transition-colors ${
                    active
                      ? "text-primary-foreground"
                      : "bg-muted/70 text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="history-filter-pill"
                      transition={{ type: "spring", stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-primary shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                  <span
                    className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                      active
                        ? "bg-white/20 text-primary-foreground"
                        : "bg-background/80 text-foreground"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <DataLoadGate loading={isLoadingOrders} label="Loading order history…">
            {filteredOrders.length === 0 ? (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-3xl border border-dashed border-border bg-card/60 p-8 text-center"
              >
                <span className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                  <ShoppingBag size={22} />
                </span>
                <h2 className="text-base font-extrabold">
                  {filter === "all" ? "No orders yet" : `No ${filter} orders`}
                </h2>
                <div className="mt-4 flex justify-center gap-2">
                  {filter !== "all" ? (
                    <button
                      type="button"
                      className="outline-button rounded-full px-5 text-xs"
                      onClick={() => setFilter("all")}
                    >
                      Show all orders
                    </button>
                  ) : (
                    <Link to="/" className="primary-button rounded-full px-6 text-xs">
                      <Utensils size={14} /> Order now
                    </Link>
                  )}
                </div>
              </motion.div>
            ) : (
              <div className="space-y-3">
                <AnimatePresence mode="popLayout">
                  {filteredOrders.map((order, idx) => {
                    const completed = isCompletedStatus(order.status);
                    const cancelled = isCancelledStatus(order.status);
                    const totalPesewas = order.foodTotalPesewas + order.deliveryFeePesewas;
                    const itemSummary = order.items
                      .map((item) => `${item.quantity}× ${item.name}`)
                      .join(", ");

                    return (
                      <motion.article
                        key={order.orderNumber}
                        layout
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.97 }}
                        transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.18) }}
                        className="rounded-3xl border border-border bg-card p-4 shadow-xs transition-shadow hover:shadow-md"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="m-0 truncate text-sm font-black tracking-tight sm:text-base">
                                {order.vendorName}
                              </h2>
                              <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                                #{order.orderNumber}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                              <span>{formatShortDate(order.createdAt)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin size={11} />
                                {order.deliveryGate || order.dropPoint}
                              </span>
                            </div>
                          </div>

                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              completed
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : cancelled
                                  ? "bg-destructive/15 text-destructive"
                                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {completed ? (
                              <CheckCircle2 size={12} />
                            ) : cancelled ? (
                              <XCircle size={12} />
                            ) : (
                              <Clock3 size={12} />
                            )}
                            {formatStatusLabel(order.status)}
                          </span>
                        </div>

                        {itemSummary && (
                          <p className="mt-2.5 truncate text-xs font-medium text-muted-foreground">
                            {itemSummary}
                          </p>
                        )}

                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                          <span className="text-sm font-black tabular-nums">
                            {money(totalPesewas)}
                          </span>

                          <div className="flex items-center gap-2">
                            <motion.button
                              whileTap={{ scale: 0.96 }}
                              type="button"
                              className="outline-button inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                              onClick={() => handleReorder(order)}
                            >
                              <RotateCcw size={13} />
                              Reorder
                            </motion.button>
                            <motion.button
                              whileTap={{ scale: 0.96 }}
                              type="button"
                              className="primary-button inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                              onClick={() =>
                                void navigate({
                                  to: "/orders",
                                  search: { order: order.orderNumber },
                                })
                              }
                            >
                              <Navigation size={13} />
                              {completed || cancelled ? "Details" : "Track"}
                            </motion.button>
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </DataLoadGate>
        </>
      )}
    </div>
  );
}

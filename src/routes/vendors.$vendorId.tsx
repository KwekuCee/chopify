import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Star, Clock3, Plus, ShieldCheck, PencilLine, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  catalogOptions,
  EMPTY_CATALOG,
  getGhanaWeekdayKey,
  getVendorMenuMode,
  getVendorMenuSchedule,
  getWeekdayLabel,
  isItemScheduledForDay,
  resolveDishImage,
  vendorImage,
  pageHead,
  getCutOffCountdown,
} from "@/lib/catalog";
import { Basket } from "@/components/chopgate/cart";
import { DataLoadGate, KitchenMenuBlurPlaceholder } from "@/components/chopgate/loading-veil";
import { useChopGate } from "@/components/chopgate/provider";
import { getMenuItemCartQuantity } from "@/lib/cart-utils";
import { DELIVERY_FEE_PESEWAS, money, validateCustomOrderRequest } from "@/lib/money";
import { getPublicOpsConfigFn } from "@/lib/ops.functions";
import { buildBreadcrumbJsonLd, buildVendorJsonLd } from "@/lib/seo";
export const Route = createFileRoute("/vendors/$vendorId")({
  loader: async ({ context, params }) => {
    // On client navigation, transition immediately without waiting on network round-trips.
    if (typeof window !== "undefined") {
      const cachedCatalog = context.queryClient.getQueryData(catalogOptions.queryKey);
      const cachedOps = context.queryClient.getQueryData<
        Awaited<ReturnType<typeof getPublicOpsConfigFn>>
      >(["public-ops-config"]);
      void context.queryClient.prefetchQuery(catalogOptions).catch(() => EMPTY_CATALOG);
      void context.queryClient
        .prefetchQuery({
          queryKey: ["public-ops-config"],
          queryFn: () => getPublicOpsConfigFn(),
          staleTime: 10_000,
        })
        .catch(() => null);
      return {
        vendor: cachedCatalog?.vendors.find((v) => v.id === params.vendorId),
        catalog: cachedCatalog,
        publicOps: cachedOps,
      };
    }

    const [initialData, publicOps] = await Promise.all([
      context.queryClient.ensureQueryData(catalogOptions).catch(() => EMPTY_CATALOG),
      context.queryClient
        .ensureQueryData({
          queryKey: ["public-ops-config"],
          queryFn: () => getPublicOpsConfigFn(),
          staleTime: 10_000,
        })
        .catch(() => null),
    ]);
    let data = initialData;
    if (!data.vendors.some((v) => v.id === params.vendorId)) {
      data = await context.queryClient
        .fetchQuery({ ...catalogOptions, staleTime: 0 })
        .catch(() => data);
    }
    if (!data.vendors.some((v) => v.id === params.vendorId)) throw notFound();
    return {
      vendor: data.vendors.find((v) => v.id === params.vendorId),
      catalog: data,
      publicOps,
    };
  },
  head: ({ loaderData, params }) => {
    const vendor = loaderData?.vendor;
    const heroImage = vendor ? vendorImage(vendor.id) : undefined;
    const vendorPath = `/vendors/${vendor?.id ?? params.vendorId}`;
    const vendorName = vendor?.name ?? "Kitchen menu";
    const description = vendor
      ? `Pre-order ${vendor.cuisine} lunch from ${vendor.name} at walk-in shop prices for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge.`
      : "Explore fresh Ghanaian lunch dishes at local kitchen prices delivered to Parliament House and central Accra offices.";
    const jsonLd = vendor
      ? [
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: vendor.name, path: vendorPath },
          ]),
          buildVendorJsonLd({
            id: vendor.id,
            name: vendor.name,
            cuisine: vendor.cuisine,
            description: vendor.description || description,
            image: heroImage,
            rating: vendor.rating ? Number(vendor.rating) : undefined,
            reviewCount: vendor.review_count,
          }),
        ]
      : undefined;

    return pageHead(vendorName, description, heroImage, vendorPath, {
      ...(jsonLd ? { jsonLd } : {}),
    });
  },
  component: Menu,
  errorComponent: ({ reset }) => (
    <div className="simple-page">
      <h1>Could not load this kitchen right now.</h1>
      <button type="button" className="primary-button" onClick={() => reset()}>
        Try again
      </button>
    </div>
  ),
  notFoundComponent: () => (
    <div className="simple-page">
      <h1>This kitchen is not available.</h1>
      <Link to="/">See open kitchens</Link>
    </div>
  ),
});
function Menu() {
  const { vendorId } = Route.useParams();
  const loaderData = Route.useLoaderData();
  const loaderVendor = loaderData?.vendor;
  const {
    data: catalogData,
    isPending: catalogPending,
    isFetching: catalogFetching,
  } = useQuery({
    ...catalogOptions,
    ...(loaderData?.catalog ? { initialData: loaderData.catalog } : {}),
  });
  const data = catalogData ?? EMPTY_CATALOG;
  const {
    data: publicOps,
    isPending: opsPending,
    isFetching: opsFetching,
  } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
    ...(loaderData?.publicOps ? { initialData: loaderData.publicOps } : {}),
  });
  const deliveryFee = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  const [selectedItem, setSelectedItem] = useState<(typeof data.items)[number] | null>(null);
  const [pepper, setPepper] = useState("Normal");
  const [extraProtein, setExtraProtein] = useState("");
  const [itemNotes, setItemNotes] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [customDesc, setCustomDesc] = useState("");
  const [customBudgetGhs, setCustomBudgetGhs] = useState("35");
  const [customQty, setCustomQty] = useState(1);
  const [customError, setCustomError] = useState("");
  const [initialVisitSettled, setInitialVisitSettled] = useState(
    () => !catalogFetching && !opsFetching,
  );
  useEffect(() => {
    if (!catalogFetching && !opsFetching) {
      setInitialVisitSettled(true);
    }
  }, [catalogFetching, opsFetching]);
  useEffect(() => {
    const timer = window.setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const vendor = data.vendors.find((v) => v.id === vendorId) ?? loaderVendor;
  const { add, cart, remove } = useChopGate();

  if (!vendor && (catalogPending || catalogFetching)) {
    return (
      <DataLoadGate loading={true} label="Loading kitchen menu…">
        <KitchenMenuBlurPlaceholder />
      </DataLoadGate>
    );
  }
  if (!vendor) {
    return (
      <div className="simple-page">
        <h1>This kitchen is not available.</h1>
        <Link to="/" className="primary-button mt-4">
          See open kitchens
        </Link>
      </div>
    );
  }

  const todayKey = getGhanaWeekdayKey();
  const resolvedMode = getVendorMenuMode(vendor.id, data.vendorSchedules);
  const menuSchedule = getVendorMenuSchedule(vendor.id, resolvedMode);
  const visibleItems = data.items.filter(
    (i) =>
      i.vendor_id === vendorId &&
      isItemScheduledForDay({
        menuMode: resolvedMode,
        itemDays: data.itemDays?.[i.id],
        dayKey: todayKey,
      }),
  );
  const isRefreshingFreshMenu =
    (opsPending && !publicOps) ||
    (!initialVisitSettled && (catalogFetching || opsFetching) && visibleItems.length === 0);
  return (
    <DataLoadGate loading={isRefreshingFreshMenu} label="Updating kitchen details…">
      <div className="customer-layout">
        <section className="home-content">
          <Link to="/" className="back-link">
            <ArrowLeft size={17} />
            All kitchens
          </Link>
          <div className="menu-cover">
            <img
              src={vendorImage(vendor.id)}
              alt={`Lunch from ${vendor.name}`}
              fetchPriority="high"
              decoding="async"
            />
            <span className="vendor-open">Open for lunch</span>
          </div>
          <div className="menu-heading">
            <span className="eyebrow">FRESH FROM YOUR NEIGHBOURHOOD</span>
            <h1>{vendor.name}</h1>
            <p>{vendor.description}</p>
            <div className="menu-details">
              <span>
                <Star size={16} fill={vendor.review_count > 0 ? "currentColor" : "none"} />
                {vendor.review_count > 0
                  ? `${Number(vendor.rating).toFixed(1)} (${vendor.review_count} ${vendor.review_count === 1 ? "rating" : "ratings"})`
                  : "New kitchen"}
              </span>
              <span>
                <Clock3 size={16} />
                12:30 PM handover
              </span>
              <span>
                <ShieldCheck size={16} />
                Shop-price promise
              </span>
            </div>
          </div>
          <div className="slot-strip">
            <strong>{countdown.label}</strong>
            <span className="cutoff-pill">{money(deliveryFee)} cash to your rider</span>
          </div>
          <div className="section-heading">
            <div>
              <h2>{menuSchedule.heading}</h2>
            </div>
            <span className="subtle-tag">{menuSchedule.badge}</span>
          </div>

          <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                Want something not on {vendor.name}&apos;s menu?
              </p>
            </div>
            <button
              type="button"
              className="add-button shrink-0"
              onClick={() => {
                setCustomError("");
                setCustomOpen(true);
              }}
            >
              <PencilLine size={16} />
              Custom order
            </button>
          </div>
          <div className="menu-items">
            {visibleItems.length === 0 ? (
              <div className="empty-results">
                <h3>
                  {resolvedMode === "weekly"
                    ? `No dishes scheduled for ${getWeekdayLabel(todayKey)}.`
                    : "No dishes listed on today's menu yet."}
                </h3>
              </div>
            ) : (
              visibleItems.map((item) => (
                <article className="menu-item" key={item.id}>
                  <img
                    src={resolveDishImage(item.image_key)}
                    alt={item.name}
                    loading="lazy"
                    decoding="async"
                  />
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="eyebrow">{item.category}</span>
                      {(() => {
                        const dishStat = publicOps?.dishRatings?.[item.id];
                        if (!dishStat || dishStat.count <= 0) return null;
                        return (
                          <span className="courier-rating-inline text-[11px] tabular-nums">
                            <Star size={11} fill="currentColor" />
                            {dishStat.average.toFixed(1)} ({dishStat.count})
                          </span>
                        );
                      })()}
                    </div>
                    <h3>{item.name}</h3>
                    <p>{item.description}</p>
                    <div className="menu-item-bottom">
                      <b>{money(item.price_pesewas)}</b>
                      {(() => {
                        const inCartQty = getMenuItemCartQuantity(cart, item.id);
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            {inCartQty > 0 && (
                              <button
                                type="button"
                                className="cart-remove-btn"
                                aria-label={`Remove ${item.name} from basket`}
                                onClick={() => remove(item.id)}
                              >
                                <Trash2 size={13} />
                                Remove ({inCartQty})
                              </button>
                            )}
                            <button
                              type="button"
                              className="add-button"
                              disabled={!item.available}
                              onClick={() => {
                                setSelectedItem(item);
                                setPepper("Normal");
                                setExtraProtein("");
                                setItemNotes("");
                              }}
                            >
                              {item.available
                                ? inCartQty > 0
                                  ? "Add another"
                                  : "Add to basket"
                                : "Sold out"}
                              <Plus size={17} />
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
          {(() => {
            const summary = publicOps?.vendorRatings?.[vendorId];
            const reviews = summary?.recentReviews ?? [];
            if (!summary || reviews.length === 0) return null;
            return (
              <section className="mt-8 space-y-3" aria-label="Recent customer reviews">
                <div className="section-heading mb-1">
                  <div>
                    <h2>Recent customer reviews</h2>
                    <p className="tabular-nums">
                      {summary.average.toFixed(1)} average from {summary.count} verified{" "}
                      {summary.count === 1 ? "delivery" : "deliveries"}
                    </p>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {reviews.map((review) => (
                    <article key={review.id} className="cg-review-card">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-sm">{review.customerName}</strong>
                        <span className="courier-rating-inline text-xs tabular-nums">
                          <Star size={12} fill="currentColor" />
                          {review.rating}.0
                        </span>
                      </div>
                      {review.comment ? (
                        <p className="mt-1.5 text-sm text-foreground/90">“{review.comment}”</p>
                      ) : (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          Verified delivery rating
                        </p>
                      )}
                      <span className="mt-2 block text-[11px] text-muted-foreground">
                        {new Date(review.createdAt).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </article>
                  ))}
                </div>
              </section>
            );
          })()}
        </section>
        <Basket />
        <Dialog open={!!selectedItem} onOpenChange={(open) => !open && setSelectedItem(null)}>
          <DialogContent className="item-option-dialog">
            {selectedItem && (
              <>
                <DialogTitle>{selectedItem.name}</DialogTitle>
                <DialogDescription>{selectedItem.description}</DialogDescription>
                <label>
                  Pepper level
                  <select value={pepper} onChange={(event) => setPepper(event.target.value)}>
                    <option>Normal</option>
                    <option>Less pepper</option>
                    <option>No pepper</option>
                    <option>Extra pepper</option>
                  </select>
                </label>
                <label>
                  Extra protein
                  <select
                    value={extraProtein}
                    onChange={(event) => setExtraProtein(event.target.value)}
                  >
                    <option value="">None</option>
                    <option value="Extra egg">Extra egg</option>
                    <option value="Extra chicken">Extra chicken</option>
                    <option value="Extra fish">Extra fish</option>
                  </select>
                </label>
                <label>
                  Notes for this item
                  <textarea
                    maxLength={80}
                    value={itemNotes}
                    onChange={(event) => setItemNotes(event.target.value)}
                    placeholder="e.g. sauce on the side"
                  />
                </label>
                <button
                  className="primary-button"
                  onClick={() => {
                    const options = [pepper, extraProtein].filter(Boolean);
                    add({ ...selectedItem, options, itemNotes });
                    setSelectedItem(null);
                  }}
                >
                  Add to basket · {money(selectedItem.price_pesewas)}
                </button>
              </>
            )}
          </DialogContent>
        </Dialog>

        <Dialog open={customOpen} onOpenChange={(open) => !open && setCustomOpen(false)}>
          <DialogContent className="item-option-dialog">
            <DialogTitle>Custom order · {vendor.name}</DialogTitle>
            <label>
              What would you like?
              <textarea
                maxLength={240}
                rows={3}
                value={customDesc}
                onChange={(event) => setCustomDesc(event.target.value)}
                placeholder="e.g. Plain rice with kontomire stew, fried plantain and grilled tilapia"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Budget per pack (GH¢)
                <input
                  type="number"
                  min={5}
                  max={1000}
                  step={1}
                  value={customBudgetGhs}
                  onChange={(event) => setCustomBudgetGhs(event.target.value)}
                />
              </label>
              <label>
                Quantity
                <input
                  type="number"
                  min={1}
                  max={20}
                  step={1}
                  value={customQty}
                  onChange={(event) =>
                    setCustomQty(Math.max(1, Math.min(20, Number(event.target.value) || 1)))
                  }
                />
              </label>
            </div>
            {customError && <p className="text-xs font-medium text-destructive">{customError}</p>}
            <button
              type="button"
              className="primary-button tabular-nums"
              onClick={() => {
                const budgetPesewas = Math.round(Number(customBudgetGhs) * 100);
                const validated = validateCustomOrderRequest({
                  description: customDesc,
                  quantity: customQty,
                  estimatedBudgetPesewas: budgetPesewas,
                });
                if (!validated.ok) {
                  setCustomError(validated.reason);
                  return;
                }
                const customId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                for (let i = 0; i < validated.quantity; i += 1) {
                  add({
                    id: customId,
                    vendor_id: vendor.id,
                    name: validated.description,
                    description: "Custom off-menu request",
                    category: "Custom order",
                    price_pesewas: validated.estimatedBudgetPesewas,
                    image_key: "jollof",
                    available: true,
                    stock_limit: null,
                    isCustom: true,
                    options: ["Custom order"],
                    itemNotes: validated.description,
                  });
                }
                setCustomDesc("");
                setCustomQty(1);
                setCustomError("");
                setCustomOpen(false);
              }}
            >
              Add custom order ·{" "}
              {money(Math.max(0, Math.round(Number(customBudgetGhs || 0) * 100)) * customQty)}
            </button>
          </DialogContent>
        </Dialog>
      </div>
    </DataLoadGate>
  );
}

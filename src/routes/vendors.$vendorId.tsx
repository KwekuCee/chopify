import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Star, Clock3, Plus, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  catalogOptions,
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
import { useChopGate } from "@/components/chopgate/provider";
import { DELIVERY_FEE_PESEWAS, money } from "@/lib/money";
import { getPublicOpsConfigFn } from "@/lib/ops.functions";
import { buildBreadcrumbJsonLd, buildVendorJsonLd } from "@/lib/seo";
export const Route = createFileRoute("/vendors/$vendorId")({
  loader: async ({ context, params }) => {
    const [data] = await Promise.all([
      context.queryClient.ensureQueryData(catalogOptions),
      context.queryClient.ensureQueryData({
        queryKey: ["public-ops-config"],
        queryFn: () => getPublicOpsConfigFn(),
        staleTime: 10_000,
      }),
    ]);
    if (!data.vendors.some((v) => v.id === params.vendorId)) throw notFound();
    return data.vendors.find((v) => v.id === params.vendorId);
  },
  head: ({ loaderData, params }) => {
    const heroImage = loaderData ? vendorImage(loaderData.id) : undefined;
    const vendorPath = `/vendors/${loaderData?.id ?? params.vendorId}`;
    const vendorName = loaderData?.name ?? "Kitchen menu";
    const description = loaderData
      ? `Pre-order ${loaderData.cuisine} lunch from ${loaderData.name} at walk-in shop prices for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge.`
      : "Explore fresh Ghanaian lunch dishes at local kitchen prices delivered to Parliament House and central Accra offices.";
    const jsonLd = loaderData
      ? [
          buildBreadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: loaderData.name, path: vendorPath },
          ]),
          buildVendorJsonLd({
            id: loaderData.id,
            name: loaderData.name,
            cuisine: loaderData.cuisine,
            description: loaderData.description || description,
            image: heroImage,
            rating: loaderData.rating ? Number(loaderData.rating) : undefined,
            reviewCount: loaderData.review_count,
          }),
        ]
      : undefined;

    return pageHead(vendorName, description, heroImage, vendorPath, {
      ...(jsonLd ? { jsonLd } : {}),
    });
  },
  component: Menu,
  errorComponent: () => (
    <div className="simple-page">This menu could not load. Please refresh.</div>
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
  const { data } = useSuspenseQuery(catalogOptions);
  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
  });
  const deliveryFee = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  const [selectedItem, setSelectedItem] = useState<(typeof data.items)[number] | null>(null);
  const [pepper, setPepper] = useState("Normal");
  const [extraProtein, setExtraProtein] = useState("");
  const [itemNotes, setItemNotes] = useState("");
  useEffect(() => {
    const timer = window.setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const vendor = data.vendors.find((v) => v.id === vendorId);
  const { add } = useChopGate();
  if (!vendor) return null;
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
  return (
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
          <span className="vendor-open">
            <span />
            Open for lunch
          </span>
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
            <p>{menuSchedule.subtitle}</p>
          </div>
          <span className="subtle-tag">{menuSchedule.badge}</span>
        </div>
        <div className="menu-items">
          {visibleItems.length === 0 ? (
            <div className="empty-results">
              <h3>
                {resolvedMode === "weekly"
                  ? `No dishes scheduled for ${getWeekdayLabel(todayKey)}.`
                  : "No dishes listed on today's menu yet."}
              </h3>
              <p className="small muted">Check back shortly or browse another open kitchen.</p>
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
                    <button
                      className="add-button"
                      disabled={!item.available}
                      onClick={() => {
                        setSelectedItem(item);
                        setPepper("Normal");
                        setExtraProtein("");
                        setItemNotes("");
                      }}
                    >
                      {item.available ? "Add to basket" : "Sold out"}
                      <Plus size={17} />
                    </button>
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
        <div className="home-preview-note">
          Shop-price guarantee. Orders go directly to this kitchen for today&apos;s lunch run.
        </div>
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
    </div>
  );
}

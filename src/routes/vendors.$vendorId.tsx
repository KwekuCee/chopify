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
export const Route = createFileRoute("/vendors/$vendorId")({
  loader: async ({ context, params }) => {
    const data = await context.queryClient.ensureQueryData(catalogOptions);
    if (!data.vendors.some((v) => v.id === params.vendorId)) throw notFound();
    return data.vendors.find((v) => v.id === params.vendorId);
  },
  head: ({ loaderData }) =>
    pageHead(
      loaderData?.name ?? "Kitchen menu",
      "Explore fresh local lunch dishes at the same prices as the shop.",
      loaderData ? vendorImage(loaderData.id) : undefined,
    ),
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
              <Star size={16} />
              {vendor.rating} ({vendor.review_count} ratings)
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
                  <span className="eyebrow">{item.category}</span>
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

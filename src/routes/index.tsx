import { createFileRoute, Link, useNavigate as useRouterNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Search,
  ArrowRight,
  Star,
  Clock3,
  ShieldCheck,
  Bike,
  Utensils,
  Leaf,
  ChevronRight,
  Flame,
  Sun,
  MapPin,
  Bell,
  Navigation,
} from "lucide-react";
import {
  catalogOptions,
  foodImages,
  getGhanaWeekdayKey,
  getVendorMenuMode,
  getVendorMenuSchedule,
  isItemScheduledForDay,
  resolveDishImage,
  vendorImage,
  pageHead,
  getCutOffCountdown,
} from "@/lib/catalog";
import { Basket } from "@/components/chopgate/cart";
import { useChopGate } from "@/components/chopgate/provider";
import {
  ActiveDeliveryCard,
  connectedToTrackingOrder,
} from "@/components/chopgate/delivery-tracker";
import { DELIVERY_FEE_PESEWAS, money } from "@/lib/money";
import { getMyConnectedOrdersFn, getPublicOpsConfigFn } from "@/lib/ops.functions";
import { z } from "zod";

export const Route = createFileRoute("/")({
  validateSearch: z.object({ q: z.string().optional(), category: z.string().optional() }),
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogOptions),
  head: () =>
    pageHead(
      "Lunch, without the long walk",
      "Pre-order local Ghanaian favourites at shop prices and collect your lunch at Parliament House main gate or your office floor.",
      foodImages["jollof"],
    ),
  component: Home,
  errorComponent: ({ reset }) => (
    <div className="simple-page">
      <h1>The kitchens could not load.</h1>
      <button
        className="primary-button"
        onClick={() => {
          window.location.reload();
          reset();
        }}
      >
        Try again
      </button>
    </div>
  ),
  notFoundComponent: () => <div className="simple-page">This menu is not available.</div>,
});

function Home() {
  const { data } = useSuspenseQuery(catalogOptions);
  const { user, account, add } = useChopGate();
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  useEffect(() => {
    const timer = window.setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const routerNavigate = useRouterNavigate();

  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
  });

  const isCustomerSignedIn = account?.role === "customer" || (!account && Boolean(user));
  const { data: connectedOrders } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerSignedIn,
    queryFn: () => getMyConnectedOrdersFn(),
    refetchInterval: 15_000,
  });

  const pausedVendorIds = new Set(publicOps?.pausedVendorIds ?? []);
  const primaryHandover = publicOps?.handoverPoints[0]?.name ?? "Parliament House · Main gate";
  const deliveryFee = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const activeLunchOrders = (connectedOrders ?? []).filter(
    (o) => !["delivered", "cancelled", "locked"].includes(o.status),
  );
  const firstName = account?.fullName?.trim().split(/\s+/)[0] || "";

  const categories = [
    { name: "All kitchens", icon: Utensils },
    { name: "Rice dishes", icon: Flame },
    { name: "Local dishes", icon: Leaf },
    { name: "Grills", icon: Flame },
    { name: "Waakye", icon: Sun },
  ];

  const todayKey = getGhanaWeekdayKey();
  const openVendors = data.vendors.filter((v) => !pausedVendorIds.has(v.id));

  const getVendorTodayItems = (vendorId: string) => {
    const mode = getVendorMenuMode(vendorId, data.vendorSchedules);
    return data.items.filter(
      (i) =>
        i.vendor_id === vendorId &&
        isItemScheduledForDay({
          menuMode: mode,
          itemDays: data.itemDays?.[i.id],
          dayKey: todayKey,
        }),
    );
  };

  const filtered = openVendors.filter((v) => {
    const todayItems = getVendorTodayItems(v.id);
    const matches =
      !search.q ||
      `${v.name} ${v.cuisine} ${todayItems.map((i) => i.name).join(" ")}`
        .toLowerCase()
        .includes(search.q.toLowerCase());
    return (
      matches &&
      (!search.category ||
        search.category === "All kitchens" ||
        todayItems.some((i) => i.category === search.category))
    );
  });

  const usual = openVendors.length
    ? data.items.find((i) => i.available && openVendors.some((v) => v.id === i.vendor_id))
    : undefined;
  const usualVendor = usual ? openVendors.find((v) => v.id === usual.vendor_id) : undefined;

  return (
    <div className="customer-layout">
      <section className="home-content">
        {/* Hero Command Card tailored to first reference UX with Chopify palette */}
        <section className="cg-home-hero" aria-label="Lunch ordering and live tracking overview">
          <div className="cg-hero-left">
            <div className="cg-hero-user-row">
              <div className="flex min-w-0 items-center gap-3">
                <span className="cg-hero-avatar">
                  {firstName ? firstName.slice(0, 1).toUpperCase() : <Sun size={18} />}
                </span>
                <div className="min-w-0">
                  <span className="cg-hero-kicker">
                    {firstName ? `Hello, ${firstName}` : "Good lunch starts here"}
                  </span>
                  <h1>
                    Lunch, without the long walk<span>.</span>
                  </h1>
                </div>
              </div>
              <Link
                to="/orders"
                className="cg-hero-bell"
                aria-label="Open order notifications and tracking"
              >
                <Bell size={18} />
                {activeLunchOrders.length > 0 && <span className="cg-hero-bell-dot" />}
              </Link>
            </div>

            <form
              className="cg-hero-search"
              onSubmit={(e) => {
                e.preventDefault();
                const q = (search.q ?? "").trim();
                if (/^#?ch-/i.test(q)) {
                  void routerNavigate({
                    to: "/orders",
                    search: { q: q.replace(/^#/, "") },
                  });
                } else {
                  document.getElementById("kitchens")?.scrollIntoView({ behavior: "smooth" });
                }
              }}
            >
              <Search size={17} className="shrink-0 text-muted-foreground" />
              <input
                aria-label="Search kitchens, dishes, or order number"
                placeholder="Search kitchens, dishes, or #CH- order..."
                value={search.q ?? ""}
                onChange={(e) =>
                  navigate({
                    to: ".",
                    search: (prev) => ({ ...prev, q: e.target.value || undefined }),
                    replace: true,
                  })
                }
              />
              {search.q && /^#?ch-/i.test(search.q.trim()) && (
                <button type="submit" className="cg-hero-search-go">
                  Track
                </button>
              )}
            </form>

            <div className="cg-hero-actions">
              <a href="#kitchens" className="cg-hero-action-tile">
                <span className="cg-hero-tile-icon">
                  <Utensils size={16} />
                </span>
                <div>
                  <strong>Order lunch</strong>
                  <small>{openVendors.length} kitchens open</small>
                </div>
              </a>
              <Link to="/orders" className="cg-hero-action-tile">
                <span className="cg-hero-tile-icon alt">
                  <Navigation size={16} />
                </span>
                <div>
                  <strong>Track order</strong>
                  <small>
                    {activeLunchOrders.length > 0
                      ? `${activeLunchOrders.length} active run`
                      : "Live courier route"}
                  </small>
                </div>
              </Link>
            </div>
          </div>

          <div className="cg-hero-media">
            <img
              src={foodImages["jollof"]}
              className="cg-hero-photo"
              alt="Ghanaian jollof rice with grilled chicken and golden plantain"
              fetchPriority="high"
            />
            <div className="cg-hero-media-scrim" />
            <div className="cg-hero-media-caption">
              <div className="cg-hero-media-meta">
                <ShieldCheck size={14} />
                <span>Same shop prices</span>
                <span>·</span>
                <Bike size={14} />
                <span className="tabular-nums">{money(deliveryFee)} delivery</span>
              </div>
              <strong>
                Made fresh · Meet you at{" "}
                <span>{publicOps?.settings.handoverLabel ?? "12:30"}.</span>
              </strong>
              <small>
                Order before {publicOps?.settings.cutoffLabel ?? "11:30 AM"} · {primaryHandover}
              </small>
            </div>
          </div>
        </section>

        {/* Active Delivery Section (Reference Image 1 pattern) */}
        {activeLunchOrders.length > 0 && (
          <section className="mb-6" aria-label="Active deliveries">
            <div className="section-heading mb-3">
              <h2>Active delivery</h2>
              <Link to="/orders" className="text-button inline-flex items-center gap-1">
                Open live map <ArrowRight size={14} />
              </Link>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {activeLunchOrders.slice(0, 2).map((order) => (
                <ActiveDeliveryCard
                  key={order.id}
                  order={connectedToTrackingOrder(order)}
                  catalogItems={data.items}
                  onSelect={() => {
                    void routerNavigate({
                      to: "/orders",
                      search: { order: order.orderNumber },
                    });
                  }}
                />
              ))}
            </div>
          </section>
        )}

        <div className="slot-strip">
          <div>
            <span className="soft-icon">
              <MapPin size={20} />
            </span>
            <span>
              <strong>
                {publicOps?.settings.handoverLabel ?? "12:30 PM"} handover ·{" "}
                {publicOps?.handoverPoints.length ?? 3} active point(s)
              </strong>
              <small>
                {primaryHandover}
                {publicOps?.settings.allowOfficeDelivery !== false
                  ? " · or direct office delivery"
                  : ""}
              </small>
            </span>
          </div>
          <span className="cutoff-pill">
            <Clock3 size={14} />
            {publicOps?.settings.slotOpen === false ? "Slot closed" : countdown.label}
          </span>
        </div>

        {usual && usualVendor && (
          <section className="usual-section">
            <div className="section-heading">
              <h2>Your usual, one tap away</h2>
              <span className="subtle-tag">A LITTLE INSPIRATION</span>
            </div>
            <div className="usual-card">
              <img src={resolveDishImage(usual.image_key)} alt={usual.name} loading="lazy" />
              <div>
                <span className="usual-label">THE LUNCH-BREAK FAVOURITE</span>
                <h3>{usual.name}</h3>
                <p>
                  {usualVendor.name} <span>·</span> {money(usual.price_pesewas)}
                </p>
              </div>
              <button className="usual-button" onClick={() => add(usual)}>
                Add to basket
                <PlusIcon />
              </button>
            </div>
          </section>
        )}

        <section id="kitchens" className="kitchens-section">
          <div className="section-heading">
            <div>
              <h2>Good kitchens, close by</h2>
              <p>Local favourites worth looking forward to.</p>
            </div>
            <span className="open-count">
              <span />
              {openVendors.length} kitchens open
            </span>
          </div>
          <div className="category-chips">
            {categories.map(({ name, icon: Icon }) => (
              <button
                key={name}
                className={(search.category ?? "All kitchens") === name ? "selected" : ""}
                onClick={() =>
                  navigate({
                    to: ".",
                    search: (prev) => ({
                      ...prev,
                      category: name === "All kitchens" ? undefined : name,
                    }),
                  })
                }
              >
                <Icon size={16} />
                {name}
              </button>
            ))}
          </div>
          <div className="vendor-grid">
            {filtered.map((v) => {
              const vendorMode = getVendorMenuMode(v.id, data.vendorSchedules);
              const items = getVendorTodayItems(v.id);
              const min = items.length ? Math.min(...items.map((i) => i.price_pesewas)) : 3000;
              const schedule = getVendorMenuSchedule(v.id, vendorMode);
              const customHeroItem = items.find(
                (i) =>
                  i.image_key &&
                  (i.image_key.startsWith("http") || i.image_key.startsWith("data:")),
              );
              const cardImg = customHeroItem
                ? resolveDishImage(customHeroItem.image_key)
                : vendorImage(v.id);
              return (
                <Link
                  to="/vendors/$vendorId"
                  params={{ vendorId: v.id }}
                  key={v.id}
                  className="vendor-card"
                >
                  <div className="vendor-photo">
                    <img src={cardImg} alt={`Fresh lunch from ${v.name}`} loading="lazy" />
                    <span className="vendor-open">
                      <span />
                      Open for lunch
                    </span>
                  </div>
                  <div className="vendor-info">
                    <div className="vendor-name">
                      <h3>{v.name}</h3>
                      <span className="rating">
                        <Star size={13} fill="currentColor" />
                        {v.rating}
                      </span>
                    </div>
                    <p>
                      {v.cuisine} · {schedule.mode === "daily" ? "Today's menu" : schedule.badge}
                    </p>
                    <div className="vendor-meta">
                      <span>
                        From <b>{money(min)}</b>
                      </span>
                      <span>
                        <Clock3 size={13} />
                        {publicOps?.settings.handoverLabel ?? "12:30 PM"}
                        <ChevronRight size={16} />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
          {filtered.length === 0 && (
            <div className="empty-results">
              <Search size={26} />
              <h3>
                {openVendors.length === 0
                  ? "No kitchens are open yet."
                  : "No kitchens match that craving."}
              </h3>
              {openVendors.length === 0 ? (
                <p className="small muted">
                  Approved kitchens and their live daily or weekly menus appear here as soon as
                  vendors register and add dishes.
                </p>
              ) : (
                <button className="text-button" onClick={() => navigate({ to: ".", search: {} })}>
                  Show all kitchens
                </button>
              )}
            </div>
          )}
        </section>
      </section>
      <Basket />
    </div>
  );
}

function PlusIcon() {
  return <span className="plus-icon">+</span>;
}

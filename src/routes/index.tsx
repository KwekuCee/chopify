import { createFileRoute, Link, useNavigate as useRouterNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { MotionConfig, motion } from "framer-motion";
import {
  Search,
  ArrowRight,
  Star,
  Clock3,
  Utensils,
  ChevronRight,
  Navigation,
  Plus,
  SlidersHorizontal,
  ShieldCheck,
  X,
  Headphones,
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
} from "@/lib/catalog";
import { useChopGate } from "@/components/chopgate/provider";
import {
  ActiveDeliveryCard,
  connectedToTrackingOrder,
} from "@/components/chopgate/delivery-tracker";
import { money } from "@/lib/money";
import { getMyConnectedOrdersFn, getPublicOpsConfigFn } from "@/lib/ops.functions";
import { z } from "zod";
import { matchesDishSearch } from "@/lib/ui-helpers";
import { buildHomeJsonLd } from "@/lib/seo";

export const Route = createFileRoute("/")({
  validateSearch: z.object({ q: z.string().optional(), category: z.string().optional() }),
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogOptions),
  head: () =>
    pageHead(
      "Accra Lunch Delivery · Parliament House, Ministries, Osu & Ridge",
      "Pre-order Ghanaian lunch favourites at local kitchen prices by 11:30 AM for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge.",
      foodImages["jollof"],
      "/",
      { jsonLd: [buildHomeJsonLd(foodImages["jollof"])] },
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
  const { user, account, add, openSupportModal } = useChopGate();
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
    refetchInterval: 5_000,
  });

  const pausedVendorIds = new Set(publicOps?.pausedVendorIds ?? []);
  const activeLunchOrders = (connectedOrders ?? []).filter(
    (o) => !["delivered", "cancelled", "locked"].includes(o.status),
  );
  const firstName = account?.fullName?.trim().split(/\s+/)[0] || "";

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
    return (
      !search.q ||
      `${v.name} ${v.cuisine} ${todayItems.map((i) => i.name).join(" ")}`
        .toLowerCase()
        .includes(search.q.toLowerCase())
    );
  });

  const todayDishes = openVendors.flatMap((vendor) =>
    getVendorTodayItems(vendor.id)
      .filter((item) => item.available)
      .map((item) => ({ item, vendor })),
  );
  const categories = [...new Set(todayDishes.map(({ item }) => item.category))].filter(Boolean);
  const selectedCategory = categories.includes(search.category ?? "")
    ? (search.category ?? "")
    : "";
  const matchingDishes = todayDishes.filter(({ item, vendor }) =>
    matchesDishSearch(item, vendor.name, search.q, selectedCategory),
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="customer-layout customer-layout-single cg-polished-home">
        <section className="home-content">
          <div className="cg-welcome-row">
            <div>
              <span className="eyebrow">YOUR LUNCH BREAK, UPGRADED</span>
              <h2>
                {firstName
                  ? `Hi, ${firstName}. What's cooking?`
                  : "A little craving. A lot of flavour."}
              </h2>
            </div>
            <span className="cg-welcome-note">
              <Utensils size={16} /> Local kitchens. Real flavour.
            </span>
          </div>
          <form
            className="cg-standalone-search"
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
            <Search size={18} className="shrink-0 text-muted-foreground" />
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
            <a
              href={todayDishes.length ? "#dish-discovery" : "#kitchens"}
              className="cg-discovery-jump"
              aria-label="Browse dish categories"
            >
              <SlidersHorizontal size={19} />
            </a>
            {search.q && /^#?ch-/i.test(search.q.trim()) && (
              <button type="submit" className="cg-hero-search-go">
                Track
              </button>
            )}
            {search.q && (
              <button
                type="button"
                className="cg-search-clear"
                aria-label="Clear search"
                onClick={() =>
                  navigate({
                    to: ".",
                    search: (prev) => ({ ...prev, q: undefined }),
                    replace: true,
                  })
                }
              >
                <X size={15} />
              </button>
            )}
          </form>

          <motion.section
            className="cg-home-hero"
            aria-label="Lunch ordering and live tracking overview"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="cg-hero-left">
              <div className="cg-hero-user-row">
                <div className="min-w-0">
                  <span className="cg-hero-kicker">
                    {firstName ? `Hello, ${firstName}` : "Good lunch starts here"}
                  </span>
                  <h1>
                    Lunch, without the long walk<span>.</span>
                  </h1>
                </div>
              </div>

              <p className="cg-hero-description">
                Fresh Ghanaian favourites, straight from nearby kitchens. Make your lunch break the
                best part of your day.
              </p>
              <div className="cg-hero-actions">
                <motion.a
                  href="#kitchens"
                  className="cg-hero-action-tile primary"
                  whileTap={{ scale: 0.98 }}
                >
                  <span className="cg-hero-tile-icon alt">
                    <Utensils size={16} />
                  </span>
                  <div>
                    <strong>Order lunch</strong>
                    <small>{openVendors.length} kitchens open</small>
                  </div>
                </motion.a>
                <motion.div whileTap={{ scale: 0.98 }}>
                  <Link to="/orders" className="cg-hero-action-tile">
                    <span className="cg-hero-tile-icon">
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
                </motion.div>
              </div>
            </div>

            <div className="cg-hero-media">
              <img
                src={foodImages["jollof"]}
                className="cg-hero-photo"
                alt="Ghanaian jollof rice with grilled chicken and golden plantain"
                fetchPriority="high"
                decoding="async"
                width={1024}
                height={1024}
              />
              <div className="cg-hero-media-scrim" />
              <div className="cg-hero-media-caption">
                <span className="cg-hero-glass-tag">
                  <strong>Made fresh</strong>
                </span>
              </div>
            </div>
          </motion.section>

          {activeLunchOrders.length > 0 && (
            <motion.section
              className="mb-6"
              aria-label="Active deliveries"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: 0.05 }}
            >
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
            </motion.section>
          )}

          <div className="cg-lunch-perks" aria-label="Ordering benefits">
            <span>
              <Utensils size={16} /> Shop-price food
            </span>
            <span>
              <ShieldCheck size={16} /> No platform fee
            </span>
            <span>
              <Clock3 size={16} /> Scheduled lunch drops
            </span>
            <button
              type="button"
              className="text-button inline-flex items-center gap-1.5 text-xs font-semibold p-0"
              onClick={() => openSupportModal("customer")}
            >
              <Headphones size={15} />
              Contact Support
            </button>
          </div>

          {todayDishes.length > 0 && (
            <section
              id="dish-discovery"
              className="cg-dish-discovery"
              aria-label="Discover lunch dishes"
            >
              <div className="cg-food-categories" aria-label="Dish categories">
                <button
                  type="button"
                  aria-pressed={!selectedCategory}
                  onClick={() =>
                    navigate({
                      to: ".",
                      search: (prev) => ({ ...prev, category: undefined }),
                      replace: true,
                    })
                  }
                >
                  <span className="cg-category-photo">
                    <Utensils size={28} />
                  </span>
                  <strong>All dishes</strong>
                </button>
                {categories.map((category) => {
                  const sample = todayDishes.find(({ item }) => item.category === category);
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={selectedCategory === category}
                      onClick={() =>
                        navigate({
                          to: ".",
                          search: (prev) => ({ ...prev, category }),
                          replace: true,
                        })
                      }
                    >
                      <span className="cg-category-photo">
                        <img
                          src={resolveDishImage(sample?.item.image_key)}
                          alt=""
                          width={72}
                          height={72}
                          loading="lazy"
                        />
                      </span>
                      <strong>{category}</strong>
                    </button>
                  );
                })}
              </div>
              <div className="section-heading">
                <div>
                  <span className="eyebrow">FIND YOUR NEXT FAVOURITE</span>
                  <h2>{selectedCategory || "On the menu today"}</h2>
                  <p>Made by local kitchens. Priced just like in the shop.</p>
                </div>
                <span className="subtle-tag" role="status">
                  {matchingDishes.length} dishes
                </span>
              </div>
              <div className="cg-dish-grid">
                {matchingDishes.slice(0, 8).map(({ item, vendor }) => (
                  <article className="cg-dish-card" key={item.id}>
                    <Link
                      to="/vendors/$vendorId"
                      params={{ vendorId: vendor.id }}
                      className="cg-dish-image-link"
                      aria-label={`View ${item.name} at ${vendor.name}`}
                    >
                      <img
                        src={resolveDishImage(item.image_key)}
                        alt={item.name}
                        width={400}
                        height={300}
                        loading="lazy"
                      />
                      <span className="cg-dish-badge">{item.category}</span>
                    </Link>
                    <div className="cg-dish-card-body">
                      <h3>{item.name}</h3>
                      <p>{vendor.name}</p>
                      <div className="cg-dish-card-bottom">
                        <strong>{money(item.price_pesewas)}</strong>
                        <button
                          type="button"
                          onClick={() => add(item)}
                          aria-label={`Add ${item.name} to basket`}
                        >
                          <Plus size={19} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              {matchingDishes.length === 0 && (
                <div className="empty-results">
                  <Search size={24} />
                  <h3>No dishes match this craving.</h3>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => navigate({ to: ".", search: {}, replace: true })}
                  >
                    Clear dish filters
                  </button>
                </div>
              )}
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
            <div className="vendor-grid">
              {filtered.map((v, idx) => {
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
                  <motion.div
                    key={v.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, delay: Math.min(idx * 0.04, 0.24) }}
                    whileTap={{ scale: 0.99 }}
                  >
                    <Link
                      to="/vendors/$vendorId"
                      params={{ vendorId: v.id }}
                      className="vendor-card block h-full"
                    >
                      <div className="vendor-photo">
                        <img src={cardImg} alt={`Fresh lunch from ${v.name}`} loading="lazy" />
                        <span className="vendor-open">
                          <span />
                          Open for lunch
                        </span>
                        <span className="vendor-handover-pill">
                          <Clock3 size={12} />
                          {publicOps?.settings.handoverLabel ?? "12:30 PM"}
                        </span>
                      </div>
                      <div className="vendor-info">
                        <div className="vendor-name">
                          <h3>{v.name}</h3>
                          <span className="rating tabular-nums">
                            <Star size={13} fill={v.review_count > 0 ? "currentColor" : "none"} />
                            {v.review_count > 0 ? Number(v.rating).toFixed(1) : "New"}
                          </span>
                        </div>
                        <p>
                          {v.cuisine} ·{" "}
                          {schedule.mode === "daily" ? "Today's menu" : schedule.badge}
                        </p>
                        <div className="vendor-meta">
                          <span className="vendor-price-pill">From {money(min)}</span>
                          <span className="vendor-menu-link">
                            Menu
                            <ChevronRight size={15} />
                          </span>
                        </div>
                      </div>
                    </Link>
                  </motion.div>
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
      </div>
    </MotionConfig>
  );
}

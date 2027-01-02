import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate as useRouterNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { CHOPIFY_SPRING, MotionStagger, MotionStaggerItem } from "@/components/chopgate/motion";
import { DataLoadGate, HomeKitchensBlurPlaceholder } from "@/components/chopgate/loading-veil";
import {
  Search,
  ArrowRight,
  Star,
  Clock3,
  ChevronRight,
  X,
  Heart,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import {
  catalogOptions,
  EMPTY_CATALOG,
  foodImages,
  getGhanaWeekdayKey,
  getVendorMenuMode,
  isItemScheduledForDay,
  resolveDishImage,
  vendorImage,
  pageHead,
  type MenuItem,
  type Vendor,
} from "@/lib/catalog";
import { useChopGate } from "@/components/chopgate/provider";
import {
  ActiveDeliveryCard,
  connectedToTrackingOrder,
} from "@/components/chopgate/delivery-tracker";
import { DishDetailSheet } from "@/components/chopgate/dish-detail-sheet";
import {
  filterVendorsByQueryAndCategory,
  getDishBadgeMeta,
  HOME_FOOD_CATEGORIES,
  selectHomeTopPicks,
  type HomeSortMode,
} from "@/lib/home-discovery";
import { loadFavouriteDishes, toggleFavouriteDish } from "@/lib/customer-favourites";
import { DELIVERY_FEE_PESEWAS, money } from "@/lib/money";
import { getMyConnectedOrdersFn, getPublicOpsConfigFn } from "@/lib/ops.functions";
import { z } from "zod";
import { buildHomeJsonLd, CHOPIFY_FAQ_ITEMS } from "@/lib/seo";
import {
  getRoleDashboardLoadingLabel,
  resolveAuthenticatedRole,
  resolveLandingRedirect,
  shouldHoldRootWhileRestoringRole,
} from "@/lib/role-routing";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  validateSearch: z.object({ q: z.string().optional() }),
  loader: ({ context }) => {
    if (typeof window !== "undefined") {
      void context.queryClient.prefetchQuery(catalogOptions).catch(() => EMPTY_CATALOG);
      return context.queryClient.getQueryData(catalogOptions.queryKey);
    }
    return context.queryClient.ensureQueryData(catalogOptions).catch(() => EMPTY_CATALOG);
  },
  head: () =>
    pageHead(
      "Ghanaian Lunch Delivery in Accra",
      "Order Ghanaian meals from partner kitchens for scheduled lunch delivery to Parliament House in Accra. Explore menus, delivery fees and order tracking.",
      foodImages["jollof"],
      "/",
      { jsonLd: [buildHomeJsonLd(foodImages["jollof"])] },
    ),
  component: Home,
  errorComponent: ({ reset }) => (
    <div className="simple-page">
      <h1>The kitchens are loading slowly.</h1>
      <button
        className="primary-button"
        onClick={() => {
          reset();
        }}
      >
        Try again
      </button>
    </div>
  ),
  notFoundComponent: () => <div className="simple-page">This menu is not available.</div>,
});

const HERO_SLIDES = [
  {
    id: "fresh",
    pill: "LIMITED TIME",
    line1: "FRESH",
    line2: "SHOP PRICES",
    accent: "Always Delicious",
    sub: "100% fresh Ghanaian meals made to order.",
    imageKey: "jollof" as const,
    imageAlt: "Ghanaian jollof rice feast with grilled chicken and golden plantain",
  },
  {
    id: "lunch-run",
    pill: "12:30 PM DROP",
    line1: "HOT",
    line2: "OFFICE LUNCH",
    accent: "Right To Your Gate",
    sub: "Pre-order by 11:30 AM from trusted Osu & Ridge kitchens.",
    imageKey: "waakye" as const,
    imageAlt: "Authentic Ghanaian waakye platter with shito, egg, and plantain",
  },
  {
    id: "local-kitchens",
    pill: "ZERO MARKUP",
    line1: "LOCAL",
    line2: "FAVOURITES",
    accent: "Cooked Fresh Daily",
    sub: "Walk-in kitchen menu prices delivered hot at lunch.",
    imageKey: "fufu" as const,
    imageAlt: "Freshly pounded fufu and rich Ghanaian soup served hot",
  },
];

function Home() {
  const loaderCatalog = Route.useLoaderData();
  const { data: catalogData, isPending: catalogPending } = useQuery({
    ...catalogOptions,
    ...(loaderCatalog ? { initialData: loaderCatalog } : {}),
  });
  const data = catalogData ?? EMPTY_CATALOG;
  const { user, account, adminAuthenticated, activeRole, ready, add } = useChopGate();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const routerNavigate = useRouterNavigate();

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [sortMode, setSortMode] = useState<HomeSortMode>("recommended");
  const [under45Only, setUnder45Only] = useState<boolean>(false);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState<boolean>(false);
  const [heroSlideIdx, setHeroSlideIdx] = useState<number>(0);

  const [activeDish, setActiveDish] = useState<{
    item: MenuItem;
    vendor: Vendor;
    rating: number | null;
    ratingCount: number;
  } | null>(null);
  const [favDishIds, setFavDishIds] = useState<string[]>(() =>
    loadFavouriteDishes(account?.id ?? user?.id).map((d) => d.dishId),
  );

  useEffect(() => {
    setFavDishIds(loadFavouriteDishes(account?.id ?? user?.id).map((d) => d.dishId));
  }, [account?.id, user?.id]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroSlideIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, []);

  const landingRedirect = resolveLandingRedirect({
    pathname: "/",
    ready,
    accountRole: account?.role,
    adminAuthenticated,
  });
  const holdingForPartnerRole = shouldHoldRootWhileRestoringRole({
    pathname: "/",
    ready,
    storedRole: activeRole,
  });

  useEffect(() => {
    if (!landingRedirect) return;
    void routerNavigate({ to: landingRedirect, replace: true });
  }, [landingRedirect, routerNavigate]);

  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
    enabled: !holdingForPartnerRole && !landingRedirect,
  });

  const isCustomerSignedIn =
    !holdingForPartnerRole &&
    !landingRedirect &&
    (account?.role === "customer" || (!account && Boolean(user)));
  const { data: connectedOrders } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerSignedIn,
    queryFn: () => getMyConnectedOrdersFn(),
    refetchInterval: 5_000,
  });

  const pausedVendorIds = useMemo(
    () => new Set(publicOps?.pausedVendorIds ?? []),
    [publicOps?.pausedVendorIds],
  );
  const todayKey = getGhanaWeekdayKey();
  const openVendors = useMemo(
    () => data.vendors.filter((v) => !pausedVendorIds.has(v.id)),
    [data.vendors, pausedVendorIds],
  );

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

  if (holdingForPartnerRole || landingRedirect) {
    const resolvedRole =
      resolveAuthenticatedRole({ accountRole: account?.role, adminAuthenticated }) ?? activeRole;
    return (
      <div className="flex min-h-[65dvh] items-center justify-center px-4">
        <div className="text-center" role="status" aria-live="polite">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm font-semibold text-muted-foreground">
            {getRoleDashboardLoadingLabel(resolvedRole)}
          </p>
        </div>
      </div>
    );
  }

  const activeLunchOrders = (connectedOrders ?? []).filter(
    (o) => !["delivered", "cancelled", "locked"].includes(o.status),
  );
  const handoverLabel = publicOps?.settings.handoverLabel ?? "12:30 PM";
  const deliveryFeePesewas = publicOps?.settings.deliveryFeePesewas ?? DELIVERY_FEE_PESEWAS;
  const activeSlide = HERO_SLIDES[heroSlideIdx] ?? HERO_SLIDES[0]!;

  const filteredVendors = filterVendorsByQueryAndCategory({
    vendors: openVendors,
    getVendorItems: getVendorTodayItems,
    query: search.q,
    categoryId: selectedCategory,
  });

  const topPicks = selectHomeTopPicks({
    vendors: openVendors,
    getVendorItems: getVendorTodayItems,
    dishRatings: publicOps?.dishRatings,
    query: search.q,
    categoryId: selectedCategory,
    sortMode,
    maxPricePesewas: under45Only ? 4500 : null,
    limit: 8,
  });

  const activeFilterCount = (sortMode !== "recommended" ? 1 : 0) + (under45Only ? 1 : 0);

  const handleToggleFav = (item: MenuItem, vendor: Vendor) => {
    const next = toggleFavouriteDish(account?.id ?? user?.id, {
      dishId: item.id,
      dishName: item.name,
      vendorId: vendor.id,
      vendorName: vendor.name,
      pricePesewas: item.price_pesewas,
      imageKey: item.image_key,
    });
    const isNowSaved = next.saved;
    setFavDishIds(next.list.map((d) => d.dishId));
    toast.success(isNowSaved ? `Saved ${item.name}` : `Removed ${item.name} from favourites`);
  };

  return (
    <div className="customer-layout customer-layout-single cg-polished-home cg-ref-home">
      <section className="home-content">
        {/* 1. Search Input Pill + Detached Filter Square Button */}
        <div className="cg-ref-search-row">
          <form
            className="cg-ref-search-pill"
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
            <Search size={18} className="shrink-0 text-foreground/75" />
            <input
              aria-label="Search your favorite meal or order number"
              placeholder="Search your favorite meal..."
              value={search.q ?? ""}
              onChange={(e) =>
                navigate({
                  to: ".",
                  search: (prev) => ({ ...prev, q: e.target.value || undefined }),
                  replace: true,
                })
              }
            />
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

          <button
            type="button"
            className={`cg-ref-filter-btn ${filterDrawerOpen || activeFilterCount > 0 ? "is-active" : ""}`}
            aria-label="Filter and sort meals"
            aria-expanded={filterDrawerOpen}
            onClick={() => setFilterDrawerOpen((v) => !v)}
          >
            <SlidersHorizontal size={18} />
            {activeFilterCount > 0 && (
              <span className="cg-ref-filter-dot tabular-nums">{activeFilterCount}</span>
            )}
          </button>
        </div>

        {/* Inline Expandable Quick-Filter Strip when Filter Square is Tapped */}
        {filterDrawerOpen && (
          <div className="cg-ref-filter-strip" role="region" aria-label="Meal filters">
            <button
              type="button"
              className={`cg-pill-tab ${sortMode === "recommended" ? "is-active" : ""}`}
              onClick={() => setSortMode("recommended")}
            >
              Recommended
            </button>
            <button
              type="button"
              className={`cg-pill-tab ${sortMode === "rating_desc" ? "is-active" : ""}`}
              onClick={() => setSortMode("rating_desc")}
            >
              Top Rated
            </button>
            <button
              type="button"
              className={`cg-pill-tab ${sortMode === "price_asc" ? "is-active" : ""}`}
              onClick={() => setSortMode("price_asc")}
            >
              Lowest Price
            </button>
            <button
              type="button"
              className={`cg-pill-tab ${under45Only ? "is-active" : ""}`}
              onClick={() => setUnder45Only((v) => !v)}
            >
              Under GH¢45
            </button>
            {(activeFilterCount > 0 || selectedCategory !== "all") && (
              <button
                type="button"
                className="text-xs font-bold text-primary px-2 py-1 cursor-pointer"
                onClick={() => {
                  setSortMode("recommended");
                  setUnder45Only(false);
                  setSelectedCategory("all");
                }}
              >
                Reset
              </button>
            )}
          </div>
        )}

        {/* 2. Full-Width Deep Crimson Hero Promo Carousel Banner */}
        <section className="cg-ref-hero-banner" aria-label="Chopify lunch spotlight">
          <div className="cg-ref-hero-media" aria-hidden="true">
            <img
              src={foodImages[activeSlide.imageKey]}
              alt={activeSlide.imageAlt}
              referrerPolicy="no-referrer"
              fetchPriority="high"
              decoding="async"
            />
            <div className="cg-ref-hero-scrim" />
          </div>

          <div className="cg-ref-hero-content">
            <span className="cg-ref-hero-pill">{activeSlide.pill}</span>
            <h1 className="cg-ref-hero-title">
              <span className="cg-ref-hero-line1">{activeSlide.line1}</span>
              <span className="cg-ref-hero-line2">{activeSlide.line2}</span>
              <em className="cg-ref-hero-accent">{activeSlide.accent}</em>
            </h1>
            <p className="cg-ref-hero-sub">{activeSlide.sub}</p>

            <motion.a href="#popular-picks" className="cg-ref-order-btn" whileTap={{ scale: 0.97 }}>
              <span>Order Now</span>
              <span className="cg-ref-order-arrow" aria-hidden="true">
                <ArrowRight size={13} />
              </span>
            </motion.a>
          </div>

          <div className="cg-ref-hero-dots" role="tablist" aria-label="Spotlight slides">
            {HERO_SLIDES.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={idx === heroSlideIdx}
                aria-label={`Show highlight ${idx + 1}`}
                className={`cg-ref-hero-dot ${idx === heroSlideIdx ? "is-active" : ""}`}
                onClick={() => setHeroSlideIdx(idx)}
              />
            ))}
          </div>
        </section>

        {/* 3. Circular Food Category Avatar Row */}
        <section className="cg-ref-cat-section" aria-label="Browse by category">
          <div className="cg-ref-cat-row" role="tablist" aria-label="Food categories">
            {HOME_FOOD_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`cg-ref-cat-item ${active ? "is-active" : ""}`}
                >
                  <span className="cg-ref-cat-circle">
                    {cat.useBrandEmblem ? (
                      <img
                        src="/images/chopify-logo.png"
                        alt=""
                        className="cg-ref-cat-emblem"
                        decoding="async"
                      />
                    ) : (
                      <img
                        src={foodImages[cat.imageKey]}
                        alt=""
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                      />
                    )}
                  </span>
                  <span className="cg-ref-cat-label">{cat.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Live Orders (only shown when customer has an ongoing lunch delivery) */}
        {activeLunchOrders.length > 0 && (
          <section className="mb-5" aria-label="Active deliveries">
            <div className="cg-ref-sec-head">
              <h2>Active delivery</h2>
              <Link to="/orders" className="cg-ref-view-all">
                Track live <ArrowRight size={14} />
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

        {/* 4. Popular Picks Section (Reference Card Anatomy: Badge + Heart, Dish Photo, Name, Kitchen, Star Rating, Price + Circular + CTA) */}
        {topPicks.length > 0 && (
          <section id="popular-picks" className="cg-ref-popular-section" aria-label="Popular Picks">
            <div className="cg-ref-sec-head">
              <h2>Popular Picks</h2>
              <a href="#kitchens" className="cg-ref-view-all">
                View All <ArrowRight size={14} />
              </a>
            </div>

            <div className="cg-ref-popular-grid">
              {topPicks.map((pick, index) => {
                const isLoved = favDishIds.includes(pick.item.id);
                const dishImg = resolveDishImage(pick.item.image_key);
                const badge = getDishBadgeMeta(index, pick.rating);
                return (
                  <article key={pick.item.id} className="cg-ref-dish-card">
                    <div className="cg-ref-dish-top">
                      <span className={`cg-ref-dish-badge is-${badge.tone}`}>{badge.label}</span>
                      <button
                        type="button"
                        className={`cg-ref-dish-heart ${isLoved ? "is-loved" : ""}`}
                        aria-label={
                          isLoved
                            ? `Remove ${pick.item.name} from favourites`
                            : `Save ${pick.item.name} to favourites`
                        }
                        onClick={() => handleToggleFav(pick.item, pick.vendor)}
                      >
                        <Heart size={15} fill={isLoved ? "currentColor" : "none"} />
                      </button>
                    </div>

                    <button
                      type="button"
                      className="cg-ref-dish-photo-btn"
                      onClick={() => setActiveDish(pick)}
                      aria-label={`View ${pick.item.name} from ${pick.vendor.name}`}
                    >
                      <img
                        src={dishImg}
                        alt={pick.item.name}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                      />
                    </button>

                    <div className="cg-ref-dish-body">
                      <button
                        type="button"
                        className="block w-full text-left"
                        onClick={() => setActiveDish(pick)}
                      >
                        <h3 className="cg-ref-dish-title">{pick.item.name}</h3>
                        <p className="cg-ref-dish-sub">{pick.vendor.name}</p>
                        <div className="cg-ref-dish-rating tabular-nums">
                          <Star
                            size={12}
                            className="text-[var(--dashboard-gold)] shrink-0"
                            fill="currentColor"
                          />
                          <span>
                            {pick.rating != null
                              ? `${pick.rating.toFixed(1)} (${pick.ratingCount})`
                              : "New · Kitchen Price"}
                          </span>
                        </div>
                      </button>

                      <div className="cg-ref-dish-footer">
                        <strong className="cg-ref-dish-price tabular-nums">
                          {money(pick.item.price_pesewas)}
                        </strong>
                        <button
                          type="button"
                          className="cg-ref-plus-circle"
                          aria-label={`Customize and add ${pick.item.name}`}
                          onClick={() => setActiveDish(pick)}
                        >
                          <Plus size={16} strokeWidth={2.6} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* 5. Exclusive Lunch Offer Card (Full-bleed visual + rich crimson-gold gradient matching upper hero card, no GH¢5 drop seal) */}
        <section className="cg-ref-offer-banner" aria-label="Zero markup lunch offer">
          <div className="cg-ref-offer-media" aria-hidden="true">
            <img
              src={foodImages["waakye"]}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              decoding="async"
            />
            <div className="cg-ref-offer-scrim" />
          </div>

          <div className="cg-ref-offer-copy">
            <span className="cg-ref-offer-pill">EXCLUSIVE OFFER</span>
            <h2 className="cg-ref-offer-title">
              ZERO MARKUP
              <em>Walk-in Kitchen Prices</em>
            </h2>
            <p className="cg-ref-offer-sub">
              Pre-order fresh Ghanaian lunch for {handoverLabel} handover.
            </p>
            <motion.a
              href="#kitchens"
              className="cg-ref-order-btn is-offer"
              whileTap={{ scale: 0.97 }}
            >
              <span>Order Now</span>
              <span className="cg-ref-order-arrow" aria-hidden="true">
                <ArrowRight size={12} />
              </span>
            </motion.a>
          </div>
        </section>

        {/* 6. Good Kitchens Close By — Preserves 4 kitchens on desktop, 2 kitchens on mobile */}
        <section id="kitchens" className="kitchens-section mt-6">
          <div className="cg-ref-sec-head">
            <h2>Good kitchens, close by</h2>
            <span className="open-count">
              {catalogPending && openVendors.length === 0
                ? "Loading kitchens…"
                : `${filteredVendors.length} ${filteredVendors.length === 1 ? "kitchen" : "kitchens"} open`}
            </span>
          </div>
          <DataLoadGate
            loading={catalogPending && openVendors.length === 0}
            label="Loading open kitchens…"
          >
            {catalogPending && openVendors.length === 0 ? (
              <HomeKitchensBlurPlaceholder />
            ) : (
              <MotionStagger className="vendor-grid" inView stagger={0.03}>
                {filteredVendors.map((v) => {
                  const items = getVendorTodayItems(v.id);
                  const min = items.length ? Math.min(...items.map((i) => i.price_pesewas)) : 3000;
                  const customHeroItem = items.find(
                    (i) =>
                      i.image_key &&
                      (i.image_key.startsWith("http") || i.image_key.startsWith("data:")),
                  );
                  const cardImg = customHeroItem
                    ? resolveDishImage(customHeroItem.image_key)
                    : vendorImage(v.id);
                  const firstClause = (v.description ?? "").split(/[;.\n—–|:]/)[0]?.trim() ?? "";
                  const shortDescription =
                    firstClause && firstClause.length <= 48
                      ? firstClause
                      : v.cuisine || firstClause;
                  return (
                    <MotionStaggerItem key={v.id}>
                      <motion.div
                        whileHover={{ y: -4, transition: CHOPIFY_SPRING }}
                        whileTap={{ scale: 0.985 }}
                        className="h-full"
                      >
                        <Link
                          to="/vendors/$vendorId"
                          params={{ vendorId: v.id }}
                          preload="render"
                          className="vendor-card block h-full"
                        >
                          <div className="vendor-photo overflow-hidden">
                            <img
                              src={cardImg}
                              alt={`Fresh lunch from ${v.name}`}
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              decoding="async"
                            />
                            <span className="vendor-open">Open</span>
                            <span className="vendor-handover-pill">
                              <Clock3 size={10} />
                              {handoverLabel}
                            </span>
                          </div>
                          <div className="vendor-info">
                            <div className="vendor-name">
                              <h3 className="truncate">{v.name}</h3>
                              <span className="rating tabular-nums">
                                <Star
                                  size={11}
                                  fill={v.review_count > 0 ? "currentColor" : "none"}
                                />
                                {v.review_count > 0 ? Number(v.rating).toFixed(1) : "New"}
                              </span>
                            </div>
                            <p className="truncate">{shortDescription}</p>
                            <div className="vendor-meta">
                              <span className="vendor-price-pill">From {money(min)}</span>
                              <span className="vendor-menu-link">
                                Menu
                                <ChevronRight size={13} />
                              </span>
                            </div>
                          </div>
                        </Link>
                      </motion.div>
                    </MotionStaggerItem>
                  );
                })}
              </MotionStagger>
            )}
          </DataLoadGate>
          {!catalogPending && filteredVendors.length === 0 && (
            <div className="empty-results">
              <Search size={26} />
              <h3>
                {openVendors.length === 0
                  ? "No kitchens are open yet."
                  : "No kitchens match that craving."}
              </h3>
              {openVendors.length === 0 ? null : (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setSelectedCategory("all");
                    setUnder45Only(false);
                    setSortMode("recommended");
                    void navigate({ to: ".", search: {} });
                  }}
                >
                  Show all kitchens
                </button>
              )}
            </div>
          )}
        </section>
      </section>

      <section className="simple-page faq-list" aria-label="Lunch delivery answers">
        <h2>Lunch delivery, clearly explained</h2>
        <p>
          Chopify connects you with partner kitchens for scheduled Ghanaian lunch delivery in Accra.
        </p>
        {CHOPIFY_FAQ_ITEMS.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
        <Link to="/how-it-works" className="text-button">
          How Chopify works <ArrowRight size={16} />
        </Link>
        <Link to="/help" className="text-button">
          Help and contact support <ArrowRight size={16} />
        </Link>
      </section>

      <DishDetailSheet
        item={activeDish?.item ?? null}
        vendorName={activeDish?.vendor.name}
        rating={activeDish?.rating}
        ratingCount={activeDish?.ratingCount}
        deliveryFeePesewas={deliveryFeePesewas}
        handoverLabel={handoverLabel}
        isFavourite={activeDish ? favDishIds.includes(activeDish.item.id) : false}
        onToggleFavourite={
          activeDish ? () => handleToggleFav(activeDish.item, activeDish.vendor) : undefined
        }
        onClose={() => setActiveDish(null)}
        onAddToBasket={({ item, quantity, options, itemNotes }) => {
          add({ ...item, options, itemNotes, quantity });
        }}
      />
    </div>
  );
}

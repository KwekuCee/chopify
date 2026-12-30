import { useEffect } from "react";
import { createFileRoute, Link, useNavigate as useRouterNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  CHOPIFY_SPRING,
  MotionFadeUp,
  MotionStagger,
  MotionStaggerItem,
} from "@/components/chopgate/motion";
import { DataLoadGate, HomeKitchensBlurPlaceholder } from "@/components/chopgate/loading-veil";
import {
  Search,
  ArrowRight,
  Star,
  Clock3,
  Utensils,
  ChevronRight,
  Navigation,
  X,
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
} from "@/lib/catalog";
import { useChopGate } from "@/components/chopgate/provider";
import {
  ActiveDeliveryCard,
  connectedToTrackingOrder,
} from "@/components/chopgate/delivery-tracker";
import { money } from "@/lib/money";
import { getMyConnectedOrdersFn, getPublicOpsConfigFn } from "@/lib/ops.functions";
import { z } from "zod";
import { buildHomeJsonLd } from "@/lib/seo";
import {
  getRoleDashboardLoadingLabel,
  resolveAuthenticatedRole,
  resolveLandingRedirect,
  shouldHoldRootWhileRestoringRole,
} from "@/lib/role-routing";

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
      "Accra Lunch Delivery · Parliament House, Ministries, Osu & Ridge",
      "Pre-order Ghanaian lunch favourites at local kitchen prices by 11:30 AM for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge.",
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

function Home() {
  const loaderCatalog = Route.useLoaderData();
  const { data: catalogData, isPending: catalogPending } = useQuery({
    ...catalogOptions,
    ...(loaderCatalog ? { initialData: loaderCatalog } : {}),
  });
  const data = catalogData ?? EMPTY_CATALOG;
  const { user, account, adminAuthenticated, activeRole, ready } = useChopGate();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const routerNavigate = useRouterNavigate();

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

  return (
    <div className="customer-layout customer-layout-single cg-polished-home">
      <section className="home-content">
        <MotionFadeUp>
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
        </MotionFadeUp>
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
          <a href="#kitchens" className="cg-discovery-jump" aria-label="Browse kitchens">
            <ArrowRight size={18} />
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

        <section className="cg-home-hero" aria-label="Lunch ordering and live tracking overview">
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

            <div className="cg-hero-actions">
              <motion.a
                href="#kitchens"
                className="cg-hero-action-tile primary"
                whileTap={{ scale: 0.98 }}
              >
                <span className="cg-hero-tile-icon alt">
                  <Utensils size={14} />
                </span>
                <strong className="truncate">Order lunch</strong>
              </motion.a>
              <motion.div whileTap={{ scale: 0.98 }}>
                <Link to="/orders" className="cg-hero-action-tile">
                  <span className="cg-hero-tile-icon">
                    <Navigation size={14} />
                  </span>
                  <strong className="truncate">Track order</strong>
                </Link>
              </motion.div>
            </div>
          </div>

          <div className="cg-hero-media overflow-hidden">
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
        </section>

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

        <section id="kitchens" className="kitchens-section">
          <div className="section-heading">
            <div>
              <h2>Good kitchens, close by</h2>
            </div>
            <span className="open-count">
              {catalogPending && openVendors.length === 0
                ? "Loading kitchens…"
                : `${openVendors.length} ${openVendors.length === 1 ? "kitchen" : "kitchens"} open`}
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
                {filtered.map((v) => {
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
                              loading="lazy"
                              decoding="async"
                            />
                            <span className="vendor-open">Open</span>
                            <span className="vendor-handover-pill">
                              <Clock3 size={10} />
                              {publicOps?.settings.handoverLabel ?? "12:30 PM"}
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
          {!catalogPending && filtered.length === 0 && (
            <div className="empty-results">
              <Search size={26} />
              <h3>
                {openVendors.length === 0
                  ? "No kitchens are open yet."
                  : "No kitchens match that craving."}
              </h3>
              {openVendors.length === 0 ? null : (
                <button className="text-button" onClick={() => navigate({ to: ".", search: {} })}>
                  Show all kitchens
                </button>
              )}
            </div>
          )}
        </section>
      </section>
    </div>
  );
}

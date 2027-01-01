import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Star,
  Clock3,
  Plus,
  ShieldCheck,
  PencilLine,
  Trash2,
  Heart,
  ShoppingBag,
  Tag,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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
import { DishDetailSheet } from "@/components/chopgate/dish-detail-sheet";
import { DataLoadGate, KitchenMenuBlurPlaceholder } from "@/components/chopgate/loading-veil";
import { useChopGate } from "@/components/chopgate/provider";
import { getMenuItemCartQuantity } from "@/lib/cart-utils";
import { loadFavouriteDishes, toggleFavouriteDish } from "@/lib/customer-favourites";
import { extractVendorMenuCategories } from "@/lib/home-discovery";
import { DELIVERY_FEE_PESEWAS, foodSubtotal, money, validateCustomOrderRequest } from "@/lib/money";
import { getPublicOpsConfigFn } from "@/lib/ops.functions";
import { buildBreadcrumbJsonLd, buildVendorJsonLd } from "@/lib/seo";
import { toast } from "sonner";

export const Route = createFileRoute("/vendors/$vendorId")({
  loader: async ({ context, params }) => {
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
      ? `Pre-order ${vendor.cuisine} lunch from ${vendor.name} at walk-in shop prices for scheduled lunch delivery in Accra. Check available destinations and delivery fees at checkout.`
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
      ...(!vendor ? { noindex: true } : {}),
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
  const handoverLabel = publicOps?.settings.handoverLabel ?? "12:30 PM";
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  const [selectedItem, setSelectedItem] = useState<(typeof data.items)[number] | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [customOpen, setCustomOpen] = useState(false);
  const [customDesc, setCustomDesc] = useState("");
  const [customBudgetGhs, setCustomBudgetGhs] = useState("35");
  const [customQty, setCustomQty] = useState(1);
  const [customError, setCustomError] = useState("");
  const [initialVisitSettled, setInitialVisitSettled] = useState(
    () => !catalogFetching && !opsFetching,
  );
  const { add, cart, remove, account, user } = useChopGate();
  const [favDishIds, setFavDishIds] = useState<string[]>(() =>
    loadFavouriteDishes(account?.id ?? user?.id).map((d) => d.dishId),
  );

  useEffect(() => {
    setFavDishIds(loadFavouriteDishes(account?.id ?? user?.id).map((d) => d.dishId));
  }, [account?.id, user?.id]);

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
  const shopMeta = publicOps?.vendorShopMeta?.[vendorId];
  const featuredSet = new Set(shopMeta?.featuredItemIds ?? []);
  const categories = extractVendorMenuCategories(visibleItems);
  const filteredItems =
    activeCategory === "all"
      ? visibleItems
      : visibleItems.filter(
          (i) => (i.category || "").toLowerCase() === activeCategory.toLowerCase(),
        );
  const displayedItems = [...filteredItems].sort((a, b) => {
    const af = featuredSet.has(a.id) ? 1 : 0;
    const bf = featuredSet.has(b.id) ? 1 : 0;
    return bf - af;
  });

  const isHoliday = Boolean(shopMeta?.holidayMode);
  const isPaused = Boolean(shopMeta?.ordersPaused) || isHoliday;
  const isBusy = Boolean(shopMeta?.busyMode) && !isPaused;
  const prepMinutes = shopMeta?.prepMinutes ?? 25;
  const activePromos = (shopMeta?.promos ?? []).filter((p) => p.active);
  const activeAddons = (shopMeta?.addons ?? []).filter((a) => a.active);
  const minOrderPesewas = shopMeta?.minOrderPesewas ?? 0;
  const packagingFeePesewas = shopMeta?.defaultPackagingFeePesewas ?? 0;
  const reviewReplies = shopMeta?.reviewReplies ?? {};

  const isSafeRasterImage = (url: string | undefined) =>
    Boolean(
      url &&
      (url.startsWith("https://") ||
        url.startsWith("http://") ||
        (url.startsWith("/") && !url.startsWith("//")) ||
        /^data:image\/(webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=]+$/.test(url)),
    );
  const safeBannerUrl = isSafeRasterImage(shopMeta?.bannerUrl) ? (shopMeta?.bannerUrl ?? "") : "";
  const safeLogoUrl = isSafeRasterImage(shopMeta?.logoUrl) ? (shopMeta?.logoUrl ?? "") : "";

  const isRefreshingFreshMenu =
    (opsPending && !publicOps) ||
    (!initialVisitSettled && (catalogFetching || opsFetching) && visibleItems.length === 0);

  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotalPesewas = foodSubtotal(cart);

  const handleToggleFav = (item: (typeof data.items)[number]) => {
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
    <DataLoadGate loading={isRefreshingFreshMenu} label="Updating kitchen details…">
      <div className="customer-layout cg-vendor-page">
        <section className="home-content">
          {/* Actual vendor banner (never dish/AI photo) with clean branded green cover when empty */}
          <div className="cg-vendor-hero-wrap">
            <div
              className={`cg-vendor-hero-cover ${
                safeBannerUrl ? "" : "bg-gradient-to-br from-[#0f5132] via-[#146c43] to-[#198754]"
              }`}
            >
              {safeBannerUrl && (
                <img
                  src={safeBannerUrl}
                  alt={`${vendor.name} storefront banner`}
                  referrerPolicy="no-referrer"
                  fetchPriority="high"
                  decoding="async"
                />
              )}
              <div className="cg-vendor-hero-scrim" />
              <div className="cg-vendor-hero-top">
                <Link to="/" className="cg-sheet-circle-btn" aria-label="Back to all kitchens">
                  <ArrowLeft size={18} />
                </Link>
                <span className="cg-vendor-status-pill">
                  {isHoliday
                    ? `On holiday${shopMeta?.holidayUntil ? ` · ${shopMeta.holidayUntil}` : ""}`
                    : isPaused
                      ? "Paused"
                      : isBusy
                        ? `Busy · ${prepMinutes} min`
                        : `Open · ${prepMinutes} min`}
                </span>
              </div>
            </div>

            <div className="cg-vendor-sheet-head">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-3 min-w-0">
                  {safeLogoUrl && (
                    <img
                      src={safeLogoUrl}
                      alt={`${vendor.name} logo`}
                      className="h-12 w-12 shrink-0 rounded-xl border border-border bg-white object-cover shadow-sm"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div className="min-w-0">
                    <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight text-foreground leading-tight">
                      {vendor.name}
                    </h1>
                    {vendor.description && (
                      <p className="mt-1 text-[13px] text-muted-foreground leading-relaxed">
                        {vendor.description}
                      </p>
                    )}
                  </div>
                </div>
                <div className="cg-vendor-rating-box tabular-nums">
                  <Star
                    size={13}
                    className="text-[var(--dashboard-gold)]"
                    fill={vendor.review_count > 0 ? "currentColor" : "none"}
                  />
                  <strong>
                    {vendor.review_count > 0 ? Number(vendor.rating).toFixed(1) : "New"}
                  </strong>
                  {vendor.review_count > 0 && <span>({vendor.review_count})</span>}
                </div>
              </div>

              <div className="cg-vendor-meta-row">
                <span>
                  <Clock3 size={13} className="text-primary" />
                  {countdown.label}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <ShieldCheck size={13} className="text-primary" />
                  Shop prices · {money(deliveryFee)} delivery
                </span>
                {minOrderPesewas > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Min {money(minOrderPesewas)}</span>
                  </>
                )}
                {packagingFeePesewas > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">Pack {money(packagingFeePesewas)}</span>
                  </>
                )}
                {shopMeta?.breakHours && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Break {shopMeta.breakHours}</span>
                  </>
                )}
              </div>

              {activePromos.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {activePromos.map((promo) => (
                    <span
                      key={promo.id}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--vendor-yellow,#facc15)] px-2.5 py-1 text-[11px] font-extrabold text-[#1a2e05] tabular-nums"
                    >
                      <Tag size={11} />
                      {promo.title} ·{" "}
                      {promo.discountType === "percent"
                        ? `${promo.value}% off`
                        : `${money(promo.value)} off`}
                    </span>
                  ))}
                </div>
              )}

              {activeAddons.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="font-bold text-muted-foreground">Extras:</span>
                  {activeAddons.slice(0, 6).map((addon) => (
                    <span
                      key={addon.id}
                      className="rounded-lg border border-border bg-muted/60 px-2 py-0.5 font-semibold text-foreground tabular-nums"
                    >
                      {addon.name}
                      {addon.pricePesewas > 0 ? ` +${money(addon.pricePesewas)}` : ""}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Menu Category Filter Pills (Reference 1 dark-active pill bar) + Custom Order Button */}
          <div className="cg-vendor-controls-row">
            <div className="cg-vendor-cat-pills" role="tablist" aria-label="Menu categories">
              <button
                type="button"
                role="tab"
                aria-selected={activeCategory === "all"}
                className={`cg-pill-tab ${activeCategory === "all" ? "is-active" : ""}`}
                onClick={() => setActiveCategory("all")}
              >
                All ({visibleItems.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory.toLowerCase() === cat.toLowerCase()}
                  className={`cg-pill-tab ${
                    activeCategory.toLowerCase() === cat.toLowerCase() ? "is-active" : ""
                  }`}
                  onClick={() => setActiveCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="cg-custom-order-trigger"
              onClick={() => {
                setCustomError("");
                setCustomOpen(true);
              }}
            >
              <PencilLine size={14} />
              Custom order
            </button>
          </div>

          <div className="section-heading mb-3">
            <div>
              <h2>{menuSchedule.heading}</h2>
            </div>
            <span className="open-count">{menuSchedule.badge}</span>
          </div>

          {/* Redesigned Dish Grid */}
          <div className="cg-menu-dish-grid">
            {displayedItems.length === 0 ? (
              <div className="empty-results col-span-full">
                <h3>
                  {resolvedMode === "weekly"
                    ? `No dishes scheduled for ${getWeekdayLabel(todayKey)}.`
                    : "No dishes listed in this category yet."}
                </h3>
                {activeCategory !== "all" && (
                  <button
                    type="button"
                    className="text-button mt-2"
                    onClick={() => setActiveCategory("all")}
                  >
                    Show all dishes
                  </button>
                )}
              </div>
            ) : (
              displayedItems.map((item) => {
                const inCartQty = getMenuItemCartQuantity(cart, item.id);
                const dishStat = publicOps?.dishRatings?.[item.id];
                const isLoved = favDishIds.includes(item.id);
                return (
                  <article className="cg-dish-card" key={item.id}>
                    <div className="cg-dish-card-media">
                      <button
                        type="button"
                        className="block h-full w-full text-left"
                        disabled={!item.available}
                        onClick={() => setSelectedItem(item)}
                        aria-label={`Customize ${item.name}`}
                      >
                        <img
                          src={resolveDishImage(item.image_key)}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                        />
                      </button>
                      <span className="cg-dish-card-price tabular-nums">
                        {money(item.price_pesewas)}
                      </span>
                      <button
                        type="button"
                        className={`cg-pick-heart ${isLoved ? "is-loved" : ""}`}
                        aria-label={
                          isLoved ? `Remove ${item.name} from favourites` : `Save ${item.name}`
                        }
                        onClick={() => handleToggleFav(item)}
                      >
                        <Heart size={13} fill={isLoved ? "currentColor" : "none"} />
                      </button>
                      {inCartQty > 0 && (
                        <span className="cg-dish-in-cart-badge tabular-nums">
                          {inCartQty} in basket
                        </span>
                      )}
                    </div>

                    <div className="cg-dish-card-body">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-semibold">
                          {featuredSet.has(item.id) && (
                            <span className="shrink-0 rounded-full bg-[#fef9c3] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#713f12]">
                              Featured
                            </span>
                          )}
                          <span className="truncate">{item.category || "Lunch"}</span>
                        </span>
                        {dishStat && dishStat.count > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-foreground tabular-nums">
                            <Star
                              size={11}
                              className="text-[var(--dashboard-gold)]"
                              fill="currentColor"
                            />
                            {dishStat.average.toFixed(1)} ({dishStat.count})
                          </span>
                        )}
                      </div>

                      <h3 className="mt-0.5 text-[15px] font-extrabold text-foreground leading-snug line-clamp-1">
                        {item.name}
                      </h3>
                      {(shopMeta?.mealPeriods?.[item.id]?.length ?? 0) > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(shopMeta?.mealPeriods?.[item.id] ?? []).map((mp) => (
                            <span
                              key={mp}
                              className="rounded-md bg-[#ecfdf5] px-1.5 py-0.5 text-[9.5px] font-bold capitalize text-[#166534]"
                            >
                              {mp}
                            </span>
                          ))}
                        </div>
                      )}
                      {item.description && (
                        <p className="mt-1 text-[12px] text-muted-foreground line-clamp-2 leading-relaxed">
                          {item.description}
                        </p>
                      )}

                      <div className="mt-auto pt-3 flex items-center justify-between gap-2">
                        {inCartQty > 0 ? (
                          <button
                            type="button"
                            className="cart-remove-btn"
                            aria-label={`Remove ${item.name} from basket`}
                            onClick={() => remove(item.id)}
                          >
                            <Trash2 size={12} />
                            Remove
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            Tap to customize
                          </span>
                        )}

                        <button
                          type="button"
                          className="cg-dish-add-pill"
                          disabled={!item.available || isPaused}
                          onClick={() => setSelectedItem(item)}
                        >
                          {!item.available
                            ? "Sold out"
                            : isPaused
                              ? "Paused"
                              : inCartQty > 0
                                ? "Add more"
                                : "Add"}
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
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
                      {reviewReplies[review.id]?.reply && (
                        <div className="mt-2 rounded-xl border border-[#d1fae5] bg-[#ecfdf5] px-3 py-2 text-xs text-[#14532d]">
                          <strong className="block text-[10.5px] uppercase tracking-wide text-[#166534]">
                            {vendor.name} replied
                          </strong>
                          <p className="mt-0.5">{reviewReplies[review.id]!.reply}</p>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            );
          })()}

          {/* Compact Inline Checkout Bar on Mobile when Basket has items (keeps well below 15% sticky budget and above lower nav bar) */}
          {cartCount > 0 && (
            <div className="cg-vendor-mobile-basket-bar lg:hidden">
              <Link to="/checkout" className="cg-vendor-mobile-basket-link">
                <span className="inline-flex items-center gap-2">
                  <span className="cg-vendor-mobile-basket-count tabular-nums">{cartCount}</span>
                  <ShoppingBag size={16} />
                  <strong>View basket</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 font-extrabold tabular-nums">
                  {money(cartTotalPesewas)}
                  <ArrowRight size={15} />
                </span>
              </Link>
            </div>
          )}
        </section>

        <Basket />

        <DishDetailSheet
          item={selectedItem}
          vendorName={vendor.name}
          rating={
            selectedItem && publicOps?.dishRatings?.[selectedItem.id]?.count
              ? publicOps.dishRatings[selectedItem.id]!.average
              : vendor.review_count > 0
                ? Number(vendor.rating)
                : null
          }
          ratingCount={
            selectedItem && publicOps?.dishRatings?.[selectedItem.id]?.count
              ? publicOps.dishRatings[selectedItem.id]!.count
              : vendor.review_count
          }
          deliveryFeePesewas={deliveryFee}
          handoverLabel={handoverLabel}
          isFavourite={selectedItem ? favDishIds.includes(selectedItem.id) : false}
          onToggleFavourite={selectedItem ? () => handleToggleFav(selectedItem) : undefined}
          onClose={() => setSelectedItem(null)}
          onAddToBasket={({ item, quantity, options, itemNotes }) => {
            add({ ...item, options, itemNotes, quantity });
          }}
        />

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
                  quantity: validated.quantity,
                });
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

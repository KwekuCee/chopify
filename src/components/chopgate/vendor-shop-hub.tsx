import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  Clock3,
  ExternalLink,
  Flame,
  PauseCircle,
  PlayCircle,
  Plus,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  Upload,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import { updateVendorKitchenControlsFn, uploadVendorDishImageFn } from "@/lib/ops.functions";
import type {
  PublicVendorReview,
  VendorAddonItem,
  VendorKitchenControlState,
  VendorMealPeriod,
  VendorPromoRule,
} from "@/lib/ops-types";
import type { Database } from "@/integrations/supabase/types";

type MenuItemRow = Database["public"]["Tables"]["menu_items"]["Row"];
type ShopSection = "menu" | "addons" | "promos" | "reviews";

const MEAL_PERIODS: Array<{ id: VendorMealPeriod; label: string }> = [
  { id: "breakfast", label: "Breakfast" },
  { id: "lunch", label: "Lunch" },
  { id: "dinner", label: "Dinner" },
];

export type VendorShopHubProps = {
  vendorId: string;
  shopName: string;
  cuisine: string;
  shopDescription: string;
  verified: boolean;
  isPending: boolean;
  togglingOpen: boolean;
  controls: VendorKitchenControlState;
  items: MenuItemRow[];
  ratingAverage: number | null;
  ratingCount: number;
  recentReviews: PublicVendorReview[];
  dishRatings: Array<{ menuItemId: string; rating: number }>;
  onToggleOpen: (active: boolean) => Promise<void> | void;
  onEditIdentity: () => void;
  onMutated: () => Promise<void> | void;
  children?: React.ReactNode;
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

export function VendorShopHub({
  vendorId,
  shopName,
  cuisine,
  shopDescription,
  verified,
  isPending,
  togglingOpen,
  controls,
  items,
  ratingAverage,
  ratingCount,
  recentReviews,
  dishRatings,
  onToggleOpen,
  onEditIdentity,
  onMutated,
  children,
}: VendorShopHubProps) {
  const [section, setSection] = useState<ShopSection>("menu");
  const [saving, setSaving] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [localBannerUrl, setLocalBannerUrl] = useState<string | null>(null);
  const [localLogoUrl, setLocalLogoUrl] = useState<string | null>(null);
  const [prepOpen, setPrepOpen] = useState(false);
  const effectiveBannerUrl = localBannerUrl ?? controls.bannerUrl ?? "";
  const effectiveLogoUrl = localLogoUrl ?? controls.logoUrl ?? "";

  // Prep & capacity drafts
  const [maxActiveDraft, setMaxActiveDraft] = useState(
    controls.maxActiveOrders ? String(controls.maxActiveOrders) : "",
  );
  const [maxPlatesDraft, setMaxPlatesDraft] = useState(
    controls.maxPlatesPerBatch ? String(controls.maxPlatesPerBatch) : "",
  );

  // Add-on draft
  const [addonName, setAddonName] = useState("");
  const [addonGroup, setAddonGroup] = useState("Extras");
  const [addonPriceGhs, setAddonPriceGhs] = useState("");
  const [addonRequired, setAddonRequired] = useState(false);

  // Promo draft
  const [promoTitle, setPromoTitle] = useState("");
  const [promoType, setPromoType] = useState<"percent" | "fixed">("percent");
  const [promoValue, setPromoValue] = useState("10");
  const [promoMinGhs, setPromoMinGhs] = useState("");
  const [promoEndsAt, setPromoEndsAt] = useState("");

  // Review replies
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingReplyId, setSavingReplyId] = useState<string | null>(null);

  const featuredSet = useMemo(
    () => new Set(controls.featuredItemIds ?? []),
    [controls.featuredItemIds],
  );
  const addons = controls.addons ?? [];
  const promos = controls.promos ?? [];
  const mealPeriods = controls.mealPeriods ?? {};
  const reviewReplies = controls.reviewReplies ?? {};

  const dishRatingSummary = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const row of dishRatings) {
      const prev = map.get(row.menuItemId) ?? { sum: 0, count: 0 };
      map.set(row.menuItemId, { sum: prev.sum + row.rating, count: prev.count + 1 });
    }
    return items
      .map((item) => {
        const stats = map.get(item.id);
        if (!stats || stats.count === 0) return null;
        return {
          id: item.id,
          name: item.name,
          avg: stats.sum / stats.count,
          count: stats.count,
        };
      })
      .filter((x): x is { id: string; name: string; avg: number; count: number } => Boolean(x))
      .sort((a, b) => b.avg - a.avg);
  }, [dishRatings, items]);

  const statusMode: "open" | "busy" | "paused" =
    !verified || controls.ordersPaused ? "paused" : controls.busyMode ? "busy" : "open";

  const saveControls = async (
    patch: Parameters<typeof updateVendorKitchenControlsFn>[0]["data"],
    okMessage?: string,
  ): Promise<boolean> => {
    setSaving(true);
    try {
      await updateVendorKitchenControlsFn({ data: patch });
      await onMutated();
      if (okMessage) toast.success(okMessage);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save shop setting.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSetKitchenStatus = async (next: "open" | "busy" | "paused") => {
    if (isPending && next !== "paused") {
      toast.info("Awaiting Admin approval before going live.");
      return;
    }
    if (next === "paused") {
      await saveControls({ ordersPaused: true, busyMode: false }, "Kitchen paused.");
      if (verified) await onToggleOpen(false);
      return;
    }
    if (!verified) await onToggleOpen(true);
    await saveControls(
      { ordersPaused: false, busyMode: next === "busy" },
      next === "busy" ? "Busy mode on — prep times extended." : "Kitchen is open.",
    );
  };

  const handleUploadBanner = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Image must be under 4 MB.");
      return;
    }
    setUploadingBanner(true);
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await uploadVendorDishImageFn({
        data: {
          vendorId,
          fileName: file.name,
          contentType: file.type,
          base64Data,
        },
      });
      if (!res?.imageUrl) {
        throw new Error("Banner upload returned no image URL.");
      }
      setLocalBannerUrl(res.imageUrl);
      const ok = await saveControls({ bannerUrl: res.imageUrl }, "Storefront banner updated.");
      if (!ok) setLocalBannerUrl(null);
    } catch (err) {
      setLocalBannerUrl(null);
      toast.error(err instanceof Error ? err.message : "Banner upload failed.");
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleUploadLogo = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("Image must be under 4 MB.");
      return;
    }
    setUploadingLogo(true);
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await uploadVendorDishImageFn({
        data: {
          vendorId,
          fileName: file.name,
          contentType: file.type,
          base64Data,
        },
      });
      if (!res?.imageUrl) {
        throw new Error("Logo upload returned no image URL.");
      }
      setLocalLogoUrl(res.imageUrl);
      const ok = await saveControls({ logoUrl: res.imageUrl }, "Shop logo updated.");
      if (!ok) setLocalLogoUrl(null);
    } catch (err) {
      setLocalLogoUrl(null);
      toast.error(err instanceof Error ? err.message : "Logo upload failed.");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleToggleFeatured = (itemId: string) => {
    const next = new Set(controls.featuredItemIds ?? []);
    if (next.has(itemId)) next.delete(itemId);
    else next.add(itemId);
    void saveControls(
      { featuredItemIds: Array.from(next) },
      next.has(itemId) ? "Dish pinned as featured." : "Removed from featured.",
    );
  };

  const handleToggleMealPeriod = (itemId: string, period: VendorMealPeriod) => {
    const current = mealPeriods[itemId] ?? ["lunch"];
    const nextList = current.includes(period)
      ? current.filter((p) => p !== period)
      : [...current, period];
    void saveControls({
      mealPeriods: {
        ...mealPeriods,
        [itemId]: nextList.length > 0 ? nextList : ["lunch"],
      },
    });
  };

  const handleAddAddon = () => {
    const cleanName = addonName.trim();
    const pricePesewas = Math.round((Number(addonPriceGhs) || 0) * 100);
    if (!cleanName || pricePesewas < 0) {
      toast.error("Enter an add-on name and valid price.");
      return;
    }
    const next: VendorAddonItem[] = [
      ...addons,
      {
        id: `addon_${Date.now()}`,
        name: cleanName,
        group: addonGroup.trim() || "Extras",
        pricePesewas,
        required: addonRequired,
        active: true,
      },
    ];
    setAddonName("");
    setAddonPriceGhs("");
    setAddonRequired(false);
    void saveControls({ addons: next }, "Add-on saved.");
  };

  const handleAddPromo = () => {
    const cleanTitle = promoTitle.trim();
    const numVal = Number(promoValue) || 0;
    const value = promoType === "percent" ? Math.round(numVal) : Math.round(numVal * 100);
    const minOrderPesewas = Math.round((Number(promoMinGhs) || 0) * 100);
    if (!cleanTitle || value <= 0) {
      toast.error("Enter a promo title and discount value.");
      return;
    }
    const next: VendorPromoRule[] = [
      ...promos,
      {
        id: `promo_${Date.now()}`,
        title: cleanTitle,
        discountType: promoType,
        value,
        minOrderPesewas,
        active: true,
        endsAt: promoEndsAt || null,
      },
    ];
    setPromoTitle("");
    setPromoValue("10");
    setPromoMinGhs("");
    setPromoEndsAt("");
    void saveControls({ promos: next }, "Promo created.");
  };

  const handleSaveReply = async (reviewId: string) => {
    const text = (replyDrafts[reviewId] ?? reviewReplies[reviewId]?.reply ?? "").trim();
    setSavingReplyId(reviewId);
    try {
      await updateVendorKitchenControlsFn({
        data: { reviewReply: { reviewId, reply: text } },
      });
      await onMutated();
      toast.success(text ? "Reply saved." : "Reply cleared.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save reply.");
    } finally {
      setSavingReplyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Storefront Identity + 2. Kitchen Status + 10. Preview Shop */}
      <section className="cg-vendor-card space-y-4">
        {effectiveBannerUrl ? (
          <div className="relative h-32 sm:h-36 w-full overflow-hidden rounded-2xl border border-[#e2ebe5] bg-muted">
            <img
              src={effectiveBannerUrl}
              alt={`${shopName} banner`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <label className="cg-vendor-banner-upload-btn">
              <Upload size={13} />
              {uploadingBanner ? "Uploading…" : "Change banner"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploadingBanner}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadBanner(file);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <label
              className="group relative flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-[#dce7df] bg-[var(--vendor-green)] text-[var(--vendor-yellow)]"
              title={effectiveLogoUrl ? "Change shop logo" : "Upload shop logo"}
            >
              {effectiveLogoUrl ? (
                <img
                  src={effectiveLogoUrl}
                  alt={`${shopName} logo`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <Store size={22} />
              )}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploadingLogo}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadLogo(file);
                  e.target.value = "";
                }}
              />
            </label>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-base font-extrabold text-foreground">{shopName}</h2>
                {verified && (
                  <BadgeCheck size={16} className="shrink-0 text-[var(--vendor-green)]" />
                )}
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {cuisine || "Ghanaian local"}
                {ratingCount > 0 && ratingAverage != null
                  ? ` · ★ ${ratingAverage.toFixed(1)} (${ratingCount})`
                  : ""}
              </p>
              {shopDescription ? (
                <p className="truncate text-[11px] text-muted-foreground">{shopDescription}</p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="outline-button min-h-[38px] cursor-pointer px-3 text-xs font-bold">
              <Upload size={13} />
              {uploadingLogo ? "Uploading…" : effectiveLogoUrl ? "Change logo" : "Logo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploadingLogo}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadLogo(file);
                  e.target.value = "";
                }}
              />
            </label>
            {!effectiveBannerUrl && (
              <label className="outline-button min-h-[38px] cursor-pointer px-3 text-xs font-bold">
                <Upload size={13} />
                {uploadingBanner ? "Uploading…" : "Banner"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={uploadingBanner}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadBanner(file);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
            <button
              type="button"
              className="outline-button min-h-[38px] px-3 text-xs font-bold"
              onClick={onEditIdentity}
            >
              Edit shop
            </button>
            <Link
              to="/vendors/$vendorId"
              params={{ vendorId }}
              className="cg-vendor-gold-btn !min-h-[38px] !py-1.5 !px-3 text-xs font-extrabold whitespace-nowrap"
            >
              <ExternalLink size={13} />
              Preview
            </Link>
          </div>
        </div>

        {/* Instant Kitchen Status */}
        <div className="cg-vendor-seg-tabs !grid-cols-3" role="tablist" aria-label="Kitchen status">
          <button
            type="button"
            role="tab"
            aria-selected={statusMode === "open"}
            disabled={saving || togglingOpen}
            className={`cg-vendor-seg-btn ${statusMode === "open" ? "is-active" : ""}`}
            onClick={() => void handleSetKitchenStatus("open")}
          >
            <PlayCircle size={15} />
            Open
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusMode === "busy"}
            disabled={saving || togglingOpen}
            className={`cg-vendor-seg-btn ${statusMode === "busy" ? "is-active-yellow" : ""}`}
            onClick={() => void handleSetKitchenStatus("busy")}
          >
            <Flame size={15} />
            Busy
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusMode === "paused"}
            disabled={saving || togglingOpen}
            className={`cg-vendor-seg-btn ${statusMode === "paused" ? "is-active-dark" : ""}`}
            onClick={() => void handleSetKitchenStatus("paused")}
          >
            <PauseCircle size={15} />
            Paused
          </button>
        </div>
      </section>

      {/* Compact Shop Sub-Nav */}
      <div className="cg-vendor-filter-row" role="tablist" aria-label="Shop sections">
        {(
          [
            { id: "menu" as const, label: "Menu", icon: UtensilsCrossed, count: items.length },
            { id: "addons" as const, label: "Add-ons", icon: Plus, count: addons.length },
            {
              id: "promos" as const,
              label: "Promos",
              icon: Tag,
              count: promos.length + featuredSet.size,
            },
            { id: "reviews" as const, label: "Reviews", icon: Star, count: ratingCount },
          ] as const
        ).map((tabItem) => {
          const Icon = tabItem.icon;
          const active = section === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`cg-vendor-filter-btn ${active ? "active" : ""}`}
              onClick={() => setSection(tabItem.id)}
            >
              <Icon size={13} />
              <span>{tabItem.label}</span>
              <span className="tabular-nums opacity-80">{tabItem.count}</span>
            </button>
          );
        })}
      </div>

      {section === "menu" && (
        <div className="space-y-4">
          {/* 7. Prep Time & Capacity + 4. Auto-restock (collapsible, auto-collapses on save) */}
          <section className="cg-vendor-card space-y-3">
            <button
              type="button"
              aria-expanded={prepOpen}
              onClick={() => setPrepOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-foreground">
                <Clock3 size={16} className="shrink-0 text-primary" />
                <span className="truncate">
                  Prep time &amp; capacity · {controls.prepMinutes} min
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-primary">
                <span>{prepOpen ? "Hide" : "Edit"}</span>
                {prepOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </span>
            </button>

            {!prepOpen ? (
              <p className="text-[11px] font-medium text-muted-foreground">
                {controls.maxActiveOrders
                  ? `${controls.maxActiveOrders} max active`
                  : "Unlimited active orders"}
                {" · "}
                {controls.maxPlatesPerBatch
                  ? `${controls.maxPlatesPerBatch} plates / batch`
                  : "Unlimited batch"}
                {" · "}
                Auto-restock {(controls.autoRestockDaily ?? true) ? "ON" : "OFF"}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                  <span className="text-xs font-bold text-muted-foreground">Default prep time</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void saveControls(
                        { autoRestockDaily: !(controls.autoRestockDaily ?? true) },
                        !(controls.autoRestockDaily ?? true)
                          ? "Auto-restock daily enabled."
                          : "Auto-restock daily off.",
                      )
                    }
                    className={`cg-vendor-pill-toggle ${(controls.autoRestockDaily ?? true) ? "is-on" : ""}`}
                  >
                    Auto-restock: {(controls.autoRestockDaily ?? true) ? "ON" : "OFF"}
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[15, 25, 40, 60].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void saveControls({ prepMinutes: mins }, `Prep time ${mins} min.`)
                      }
                      className={`min-h-[36px] rounded-xl border px-3 text-xs font-extrabold tabular-nums transition ${
                        controls.prepMinutes === mins
                          ? "border-[var(--vendor-green)] bg-[var(--vendor-green)] text-white"
                          : "border-[#dce7df] bg-[#f6faf7] text-foreground hover:bg-[#e8f1eb]"
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                    <span>Max active orders</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      placeholder="Unlimited"
                      className="auth-text-input !h-10 !text-sm tabular-nums"
                      value={maxActiveDraft}
                      onChange={(e) => setMaxActiveDraft(e.target.value)}
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                    <span>Max plates / batch</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      placeholder="Unlimited"
                      className="auth-text-input !h-10 !text-sm tabular-nums"
                      value={maxPlatesDraft}
                      onChange={(e) => setMaxPlatesDraft(e.target.value)}
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  className="primary-button min-h-[42px] w-full text-xs font-extrabold"
                  onClick={() => {
                    const activeTrim = maxActiveDraft.trim();
                    const plateTrim = maxPlatesDraft.trim();
                    void saveControls(
                      {
                        maxActiveOrders: activeTrim
                          ? Math.max(1, Math.min(100, Math.round(Number(activeTrim))))
                          : null,
                        maxPlatesPerBatch: plateTrim
                          ? Math.max(1, Math.min(500, Math.round(Number(plateTrim))))
                          : null,
                      },
                      "Capacity limits saved.",
                    ).then((ok) => {
                      if (ok) setPrepOpen(false);
                    });
                  }}
                >
                  Save capacity limits
                </button>
              </>
            )}
          </section>

          {/* 6. Meal-period schedule quick chips */}
          {items.length > 0 && (
            <section className="cg-vendor-card space-y-2.5">
              <h3 className="text-sm font-extrabold text-foreground">
                Meal periods &amp; featured
              </h3>
              <div className="space-y-2">
                {items.map((item) => {
                  const itemPeriods = mealPeriods[item.id] ?? ["lunch"];
                  const isFeatured = featuredSet.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={
                            isFeatured ? `Unfeature ${item.name}` : `Feature ${item.name}`
                          }
                          onClick={() => handleToggleFeatured(item.id)}
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
                            isFeatured
                              ? "border-[var(--vendor-yellow)] bg-[var(--vendor-yellow)] text-[var(--vendor-yellow-ink)]"
                              : "border-[#d6e0d9] bg-white text-muted-foreground"
                          }`}
                        >
                          <Star size={14} fill={isFeatured ? "currentColor" : "none"} />
                        </button>
                        <span className="truncate text-xs font-bold text-foreground">
                          {item.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {MEAL_PERIODS.map((p) => {
                          const on = itemPeriods.includes(p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={saving}
                              onClick={() => handleToggleMealPeriod(item.id, p.id)}
                              className={`rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                                on
                                  ? "border-[var(--vendor-green)] bg-[var(--vendor-green)] text-white"
                                  : "border-[#d6e0d9] bg-white text-muted-foreground"
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Existing menu editor, photos, sold-out quick list & weekly days */}
          {children}
        </div>
      )}

      {section === "addons" && (
        <section className="cg-vendor-card space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-foreground">Add-ons &amp; customizations</h3>
            <span className="cg-vendor-yellow-chip">{addons.length} items</span>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <input
              className="auth-text-input !h-10"
              placeholder="Name (e.g. Extra Meat, Shito)"
              value={addonName}
              onChange={(e) => setAddonName(e.target.value)}
            />
            <select
              className="auth-text-input !h-10"
              value={addonGroup}
              onChange={(e) => setAddonGroup(e.target.value)}
            >
              <option value="Extras">Extras</option>
              <option value="Protein">Protein</option>
              <option value="Spice">Spice level</option>
              <option value="Portion">Portion size</option>
              <option value="Packaging">Packaging</option>
            </select>
            <input
              className="auth-text-input !h-10 tabular-nums"
              type="number"
              min="0"
              step="0.50"
              placeholder="Price in GH¢ (0 for free)"
              value={addonPriceGhs}
              onChange={(e) => setAddonPriceGhs(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setAddonRequired((prev) => !prev)}
              className={`min-h-[40px] rounded-xl border px-3 text-xs font-bold transition ${
                addonRequired
                  ? "border-[var(--vendor-green)] bg-[var(--vendor-green)] text-white"
                  : "border-[#d6e0d9] bg-[#f6faf7] text-foreground"
              }`}
            >
              {addonRequired ? "Required choice" : "Optional extra"}
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleAddAddon}
            className="primary-button min-h-[42px] w-full text-xs font-extrabold"
          >
            <Plus size={15} /> Add option
          </button>

          {addons.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">No add-ons yet.</p>
          ) : (
            <div className="space-y-2">
              {addons.map((addon) => (
                <div
                  key={addon.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <strong className="block truncate text-xs font-extrabold text-foreground">
                      {addon.name}
                    </strong>
                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      {addon.group} · {addon.pricePesewas > 0 ? money(addon.pricePesewas) : "Free"}
                      {addon.required ? " · Required" : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void saveControls({
                          addons: addons.map((a) =>
                            a.id === addon.id ? { ...a, active: !a.active } : a,
                          ),
                        })
                      }
                      className={`cg-vendor-pill-toggle ${addon.active ? "is-on" : ""}`}
                    >
                      {addon.active ? "On" : "Off"}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      aria-label={`Delete ${addon.name}`}
                      onClick={() =>
                        void saveControls({
                          addons: addons.filter((a) => a.id !== addon.id),
                        })
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2ebe5] bg-white text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {section === "promos" && (
        <div className="space-y-4">
          {/* Featured Dishes */}
          <section className="cg-vendor-card space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
                <Sparkles size={16} className="text-[var(--vendor-green)]" />
                Featured dishes
              </h3>
              <span className="cg-vendor-yellow-chip">{featuredSet.size} pinned</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {items.length === 0 ? (
                <p className="text-xs text-muted-foreground">Add menu dishes first.</p>
              ) : (
                items.map((item) => {
                  const active = featuredSet.has(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleFeatured(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-[var(--vendor-yellow)] bg-[var(--vendor-yellow)] text-[var(--vendor-yellow-ink)]"
                          : "border-[#dce7df] bg-[#f6faf7] text-foreground"
                      }`}
                    >
                      <Star size={13} fill={active ? "currentColor" : "none"} />
                      {item.name}
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Limited-Time Promos */}
          <section className="cg-vendor-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
                <Tag size={16} className="text-[var(--vendor-green)]" />
                Promos &amp; combos
              </h3>
              <span className="cg-vendor-yellow-chip">{promos.length} deals</span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <input
                className="auth-text-input !h-10"
                placeholder="Deal title (e.g. Friday Combo)"
                value={promoTitle}
                onChange={(e) => setPromoTitle(e.target.value)}
              />
              <div className="flex gap-2">
                <select
                  className="auth-text-input !h-10 w-28"
                  value={promoType}
                  onChange={(e) => setPromoType(e.target.value as "percent" | "fixed")}
                >
                  <option value="percent">% Off</option>
                  <option value="fixed">GH¢ Off</option>
                </select>
                <input
                  className="auth-text-input !h-10 flex-1 tabular-nums"
                  type="number"
                  min="1"
                  placeholder={promoType === "percent" ? "10" : "5.00"}
                  value={promoValue}
                  onChange={(e) => setPromoValue(e.target.value)}
                />
              </div>
              <input
                className="auth-text-input !h-10 tabular-nums"
                type="number"
                min="0"
                placeholder="Min order GH¢ (optional)"
                value={promoMinGhs}
                onChange={(e) => setPromoMinGhs(e.target.value)}
              />
              <input
                className="auth-text-input !h-10"
                type="date"
                aria-label="Promo end date"
                value={promoEndsAt}
                onChange={(e) => setPromoEndsAt(e.target.value)}
              />
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleAddPromo}
              className="primary-button min-h-[42px] w-full text-xs font-extrabold"
            >
              <Plus size={15} /> Create promo
            </button>

            {promos.length > 0 && (
              <div className="space-y-2">
                {promos.map((promo) => (
                  <div
                    key={promo.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <strong className="block truncate text-xs font-extrabold text-foreground">
                        {promo.title}
                      </strong>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {promo.discountType === "percent"
                          ? `${promo.value}% off`
                          : `${money(promo.value)} off`}
                        {promo.minOrderPesewas > 0 ? ` · Min ${money(promo.minOrderPesewas)}` : ""}
                        {promo.endsAt ? ` · Ends ${promo.endsAt}` : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void saveControls({
                            promos: promos.map((p) =>
                              p.id === promo.id ? { ...p, active: !p.active } : p,
                            ),
                          })
                        }
                        className={`cg-vendor-pill-toggle ${promo.active ? "is-on" : ""}`}
                      >
                        {promo.active ? "Live" : "Off"}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        aria-label={`Delete ${promo.title}`}
                        onClick={() =>
                          void saveControls({
                            promos: promos.filter((p) => p.id !== promo.id),
                          })
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2ebe5] bg-white text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {section === "reviews" && (
        <div className="space-y-4">
          <section className="cg-vendor-green-card flex items-center justify-between gap-3">
            <div>
              <span className="cg-vendor-kicker">CUSTOMER RATING</span>
              <div className="mt-1 flex items-center gap-2">
                <strong className="text-3xl font-extrabold tabular-nums text-[var(--vendor-yellow)]">
                  {ratingAverage != null ? ratingAverage.toFixed(1) : "—"}
                </strong>
                <Star size={22} fill="var(--vendor-yellow)" color="var(--vendor-yellow)" />
              </div>
            </div>
            <div className="text-right text-white/85">
              <strong className="block text-xl font-extrabold tabular-nums text-white">
                {ratingCount}
              </strong>
              <span className="text-xs">{ratingCount === 1 ? "review" : "reviews"}</span>
            </div>
          </section>

          {dishRatingSummary.length > 0 && (
            <section className="cg-vendor-card space-y-2">
              <h3 className="text-sm font-extrabold text-foreground">Dish ratings</h3>
              {dishRatingSummary.map((dish) => (
                <div
                  key={dish.id}
                  className="flex items-center justify-between rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2 text-xs"
                >
                  <strong className="truncate text-foreground">{dish.name}</strong>
                  <span className="shrink-0 font-bold text-[var(--vendor-green)] tabular-nums">
                    ★ {dish.avg.toFixed(1)} ({dish.count})
                  </span>
                </div>
              ))}
            </section>
          )}

          <section className="cg-vendor-card space-y-3">
            <h3 className="text-sm font-extrabold text-foreground">Recent reviews</h3>
            {recentReviews.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No reviews yet.</p>
            ) : (
              <div className="space-y-3">
                {recentReviews.map((review) => {
                  const existingReply = reviewReplies[review.id]?.reply ?? "";
                  const draft = replyDrafts[review.id] ?? existingReply;
                  return (
                    <article
                      key={review.id}
                      className="rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-xs font-extrabold text-foreground">
                          {review.customerName}
                        </strong>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--vendor-yellow)] px-2 py-0.5 text-[11px] font-extrabold text-[var(--vendor-yellow-ink)] tabular-nums">
                          <Star size={11} fill="currentColor" />
                          {review.rating}.0
                        </span>
                      </div>
                      {review.comment && (
                        <p className="text-xs text-foreground/90">“{review.comment}”</p>
                      )}
                      <div className="flex gap-2">
                        <input
                          className="auth-text-input !h-9 flex-1 !text-xs"
                          placeholder="Write a short reply…"
                          value={draft}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [review.id]: e.target.value }))
                          }
                        />
                        <button
                          type="button"
                          disabled={savingReplyId === review.id}
                          onClick={() => void handleSaveReply(review.id)}
                          className="primary-button !min-h-[36px] !py-1 !px-3 text-xs font-bold shrink-0"
                        >
                          {savingReplyId === review.id
                            ? "Saving…"
                            : existingReply
                              ? "Update"
                              : "Reply"}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

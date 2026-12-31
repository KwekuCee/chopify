import type { MenuItem, Vendor } from "./catalog";

export type FoodCategoryOption = {
  id: string;
  label: string;
  imageKey: "jollof" | "waakye" | "fufu" | "banku";
  useBrandEmblem?: boolean;
  keywords: string[];
};

export type HomeSortMode = "recommended" | "price_asc" | "rating_desc";

export const HOME_FOOD_CATEGORIES: FoodCategoryOption[] = [
  {
    id: "all",
    label: "All",
    imageKey: "jollof",
    useBrandEmblem: true,
    keywords: [],
  },
  {
    id: "jollof",
    label: "Jollof",
    imageKey: "jollof",
    keywords: ["jollof", "rice", "fried rice", "plain rice", "angwamo", "omoto", "omotuo"],
  },
  {
    id: "waakye",
    label: "Waakye",
    imageKey: "waakye",
    keywords: ["waakye", "gobe", "beans", "red red"],
  },
  {
    id: "soup",
    label: "Fufu",
    imageKey: "fufu",
    keywords: ["fufu", "soup", "light soup", "groundnut", "palm nut", "kokonte", "tuo", "tz"],
  },
  {
    id: "banku",
    label: "Banku",
    imageKey: "banku",
    keywords: ["banku", "okro", "okra", "tilapia", "kenkey", "pepper"],
  },
  {
    id: "grill",
    label: "Grill",
    imageKey: "jollof",
    keywords: ["grill", "grilled", "chicken", "tilapia", "khebab", "fish", "beef", "meat"],
  },
  {
    id: "sides",
    label: "Sides",
    imageKey: "waakye",
    keywords: [
      "plantain",
      "kelewele",
      "salad",
      "coleslaw",
      "gari",
      "yam",
      "egg",
      "sobolo",
      "drink",
    ],
  },
];

export function matchesFoodCategory(
  categoryId: string,
  textFields: Array<string | null | undefined>,
): boolean {
  if (!categoryId || categoryId === "all") return true;
  const option = HOME_FOOD_CATEGORIES.find((c) => c.id === categoryId);
  if (!option) {
    const normalized = categoryId.trim().toLowerCase();
    return textFields.some((f) => (f ?? "").toLowerCase().includes(normalized));
  }
  const combined = textFields.filter(Boolean).join(" ").toLowerCase();
  return option.keywords.some((kw) => combined.includes(kw));
}

export function filterVendorsByQueryAndCategory(params: {
  vendors: Vendor[];
  getVendorItems: (vendorId: string) => MenuItem[];
  query?: string | undefined;
  categoryId: string;
}): Vendor[] {
  const q = (params.query ?? "").trim().toLowerCase();
  return params.vendors.filter((vendor) => {
    const items = params.getVendorItems(vendor.id);
    const searchableTexts = [
      vendor.name,
      vendor.cuisine,
      vendor.description,
      ...items.flatMap((i) => [i.name, i.category, i.description]),
    ];

    if (q) {
      const combined = searchableTexts.filter(Boolean).join(" ").toLowerCase();
      if (!combined.includes(q)) return false;
    }

    if (params.categoryId && params.categoryId !== "all") {
      return matchesFoodCategory(params.categoryId, searchableTexts);
    }

    return true;
  });
}

export type HomeTopPickItem = {
  item: MenuItem;
  vendor: Vendor;
  rating: number | null;
  ratingCount: number;
};

export function selectHomeTopPicks(params: {
  vendors: Vendor[];
  getVendorItems: (vendorId: string) => MenuItem[];
  dishRatings?: Record<string, { average: number; count: number }> | undefined;
  query?: string | undefined;
  categoryId: string;
  sortMode?: HomeSortMode;
  maxPricePesewas?: number | null;
  limit?: number;
}): HomeTopPickItem[] {
  const q = (params.query ?? "").trim().toLowerCase();
  const limit = params.limit ?? 8;
  const sortMode = params.sortMode ?? "recommended";
  const maxPrice = params.maxPricePesewas ?? null;
  const picks: HomeTopPickItem[] = [];

  for (const vendor of params.vendors) {
    const items = params.getVendorItems(vendor.id).filter((i) => i.available);
    for (const item of items) {
      if (maxPrice != null && item.price_pesewas > maxPrice) continue;
      const fields = [item.name, item.category, item.description, vendor.name, vendor.cuisine];
      if (q && !fields.filter(Boolean).join(" ").toLowerCase().includes(q)) continue;
      if (params.categoryId !== "all" && !matchesFoodCategory(params.categoryId, fields)) continue;
      const dishStat = params.dishRatings?.[item.id];
      const rating =
        dishStat && dishStat.count > 0
          ? dishStat.average
          : vendor.review_count > 0
            ? Number(vendor.rating)
            : null;
      const ratingCount =
        dishStat && dishStat.count > 0 ? dishStat.count : vendor.review_count || 0;
      picks.push({ item, vendor, rating, ratingCount });
    }
  }

  if (sortMode === "price_asc") {
    picks.sort((a, b) => a.item.price_pesewas - b.item.price_pesewas);
    return picks.slice(0, limit);
  }

  if (sortMode === "rating_desc") {
    picks.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    return picks.slice(0, limit);
  }

  // Sort by rating desc, then availability of custom photo, then lower price first
  picks.sort((a, b) => {
    const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (Math.abs(ratingDiff) > 0.05) return ratingDiff;
    const aHasImg = a.item.image_key?.startsWith("http") ? 1 : 0;
    const bHasImg = b.item.image_key?.startsWith("http") ? 1 : 0;
    if (bHasImg !== aHasImg) return bHasImg - aHasImg;
    return a.item.price_pesewas - b.item.price_pesewas;
  });

  // Balance across vendors when multiple kitchens are open
  const interleaved: HomeTopPickItem[] = [];
  const usedIds = new Set<string>();
  const vendorCounts = new Map<string, number>();

  for (const pass of [1, 2, 4]) {
    for (const pick of picks) {
      if (interleaved.length >= limit) break;
      if (usedIds.has(pick.item.id)) continue;
      const countForVendor = vendorCounts.get(pick.vendor.id) ?? 0;
      if (countForVendor < pass) {
        interleaved.push(pick);
        usedIds.add(pick.item.id);
        vendorCounts.set(pick.vendor.id, countForVendor + 1);
      }
    }
  }

  return interleaved;
}

export function getDishBadgeMeta(
  index: number,
  rating: number | null,
): { label: string; tone: "crimson" | "gold" | "burgundy" } {
  if (index === 0 || (rating != null && rating >= 4.8)) {
    return { label: "BESTSELLER", tone: "crimson" };
  }
  if (index % 3 === 1) {
    return { label: "POPULAR", tone: "gold" };
  }
  return { label: "SHOP PRICE", tone: "burgundy" };
}

export function extractVendorMenuCategories(items: MenuItem[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cat = (item.category || "").trim();
    if (!cat) continue;
    const key = cat.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cat);
    }
  }
  return out;
}

export function computeDishLineTotalPesewas(unitPricePesewas: number, quantity: number): number {
  const safePrice = Math.max(0, Math.round(unitPricePesewas || 0));
  const safeQty = Math.max(1, Math.min(20, Math.floor(quantity || 1)));
  return safePrice * safeQty;
}

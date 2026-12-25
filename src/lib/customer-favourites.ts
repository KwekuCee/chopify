/**
 * Account-scoped favourite dishes persistence helper for 1-tap lunch reordering.
 * Matches the customer_favourite_dishes schema in supabase_portal_modernization.sql.
 */

export interface CustomerFavouriteDish {
  dishId: string;
  vendorId: string;
  vendorName: string;
  dishName: string;
  pricePesewas: number;
  imageKey: string;
  savedAt: string;
}

const STORAGE_PREFIX = "chopify_fav_dishes_v1:";

function storageKey(accountId: string | null | undefined): string {
  const clean = (accountId ?? "guest").trim() || "guest";
  return `${STORAGE_PREFIX}${clean}`;
}

export function loadFavouriteDishes(accountId: string | null | undefined): CustomerFavouriteDish[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey(accountId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CustomerFavouriteDish =>
        Boolean(item) &&
        typeof item.dishId === "string" &&
        typeof item.vendorId === "string" &&
        typeof item.dishName === "string" &&
        typeof item.pricePesewas === "number",
    );
  } catch {
    return [];
  }
}

export function saveFavouriteDishes(
  accountId: string | null | undefined,
  dishes: CustomerFavouriteDish[],
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(accountId), JSON.stringify(dishes.slice(0, 24)));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
}

export function toggleFavouriteDish(
  accountId: string | null | undefined,
  dish: Omit<CustomerFavouriteDish, "savedAt">,
): { saved: boolean; list: CustomerFavouriteDish[] } {
  const existing = loadFavouriteDishes(accountId);
  const idx = existing.findIndex((item) => item.dishId === dish.dishId);
  if (idx >= 0) {
    const next = existing.filter((item) => item.dishId !== dish.dishId);
    saveFavouriteDishes(accountId, next);
    return { saved: false, list: next };
  }
  const next: CustomerFavouriteDish[] = [
    { ...dish, savedAt: new Date().toISOString() },
    ...existing,
  ];
  saveFavouriteDishes(accountId, next);
  return { saved: true, list: next };
}

import { queryOptions } from "@tanstack/react-query";
import { getCatalog } from "./catalog.functions";
import type { Database } from "@/integrations/supabase/types";
import jollof from "@/assets/jollof.webp.asset.json";
import waakye from "@/assets/waakye.webp.asset.json";
import fufu from "@/assets/fufu.webp.asset.json";
import banku from "@/assets/banku.webp.asset.json";
import { buildPageHead, SITE_URL } from "./seo";

export { SITE_URL };

/**
 * Centralized public brand name.
 * Changing this constant updates the wordmark, page titles, metadata, and UI copy across the app.
 */
export const BRAND_NAME = "Chopify";
export const PILOT_SITE = "Parliament House · Main gate";
export const SLOT_CUTOFF_LABEL = "11:30 AM";
export const SLOT_HANDOVER_LABEL = "12:30 PM";

export type MenuItem = Database["public"]["Tables"]["menu_items"]["Row"];
export type Vendor = Database["public"]["Tables"]["vendors"]["Row"];
export type PreviewOrder = Database["public"]["Tables"]["preview_orders"]["Row"];
export type VendorMenuMode = "daily" | "weekly";
export type WeekdayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export const WEEKDAYS: Array<{ key: WeekdayKey; short: string; label: string }> = [
  { key: "mon", short: "Mon", label: "Monday" },
  { key: "tue", short: "Tue", label: "Tuesday" },
  { key: "wed", short: "Wed", label: "Wednesday" },
  { key: "thu", short: "Thu", label: "Thursday" },
  { key: "fri", short: "Fri", label: "Friday" },
  { key: "sat", short: "Sat", label: "Saturday" },
  { key: "sun", short: "Sun", label: "Sunday" },
];

export const WORKING_WEEKDAYS: WeekdayKey[] = ["mon", "tue", "wed", "thu", "fri"];
export const ALL_WEEKDAYS: WeekdayKey[] = WEEKDAYS.map((d) => d.key);

const UTC_DAY_TO_KEY: WeekdayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function getGhanaWeekdayKey(now = new Date()): WeekdayKey {
  return UTC_DAY_TO_KEY[now.getUTCDay()] ?? "mon";
}

export function getWeekdayLabel(key: WeekdayKey): string {
  return WEEKDAYS.find((d) => d.key === key)?.label ?? "Today";
}

export function isItemScheduledForDay(params: {
  menuMode: VendorMenuMode;
  itemDays?: WeekdayKey[] | undefined;
  dayKey?: WeekdayKey;
}): boolean {
  if (params.menuMode !== "weekly") return true;
  if (!params.itemDays) return true;
  const targetDay = params.dayKey ?? getGhanaWeekdayKey();
  return params.itemDays.includes(targetDay);
}

const VENDOR_MENU_MODE_KEY = "chopify_vendor_menu_modes";
const LUNCH_SLOT_OPEN_KEY = "chopify_lunch_slot_open";

const DEFAULT_VENDOR_MENU_MODES: Record<string, VendorMenuMode> = {
  efua: "daily",
  waakye: "weekly",
  mama: "daily",
  grill: "weekly",
};

const DEFAULT_VENDOR_MOMO: Record<string, string> = {
  efua: "024 555 0101",
  waakye: "024 555 0102",
  mama: "024 555 0103",
  grill: "024 555 0104",
};

export function getVendorMomoNumber(vendorId: string): string {
  return DEFAULT_VENDOR_MOMO[vendorId] ?? "024 555 0100";
}

export function getLunchSlotOpen(): boolean {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(LUNCH_SLOT_OPEN_KEY);
      if (raw === "false") return false;
      if (raw === "true") return true;
    }
  } catch {
    // Ignore storage read errors
  }
  return true;
}

export function setLunchSlotOpen(open: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LUNCH_SLOT_OPEN_KEY, open ? "true" : "false");
    }
  } catch {
    // Ignore storage write errors
  }
}

export function getVendorMenuMode(
  vendorId: string,
  serverSchedules?: Record<string, VendorMenuMode>,
): VendorMenuMode {
  const serverMode = serverSchedules?.[vendorId];
  if (serverMode === "daily" || serverMode === "weekly") return serverMode;
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(VENDOR_MENU_MODE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, VendorMenuMode>;
        const mode = parsed[vendorId];
        if (mode === "daily" || mode === "weekly") return mode;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_VENDOR_MENU_MODES[vendorId] ?? "daily";
}

export function setVendorMenuMode(vendorId: string, mode: VendorMenuMode): void {
  try {
    if (typeof window !== "undefined") {
      const raw = window.localStorage.getItem(VENDOR_MENU_MODE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, VendorMenuMode>) : {};
      parsed[vendorId] = mode;
      window.localStorage.setItem(VENDOR_MENU_MODE_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Ignore storage write errors
  }
}

export function getVendorMenuSchedule(
  vendorId: string,
  overrideMode?: VendorMenuMode,
  now = new Date(),
): {
  mode: VendorMenuMode;
  heading: string;
  subtitle: string;
  badge: string;
} {
  const mode = overrideMode ?? getVendorMenuMode(vendorId);
  if (mode === "daily") {
    return {
      mode,
      heading: "Today's menu",
      subtitle: "One-time daily menu · Updated fresh for today's lunch",
      badge: "ONE-TIME / DAILY MENU",
    };
  }
  const dayLabel = getWeekdayLabel(getGhanaWeekdayKey(now));
  return {
    mode,
    heading: "On the menu",
    subtitle: `${dayLabel} dishes from this kitchen's weekly schedule`,
    badge: `WEEKLY MENU · ${dayLabel.toUpperCase()}`,
  };
}

export const foodImages: Record<string, string> = {
  jollof: jollof.url,
  waakye: waakye.url,
  fufu: fufu.url,
  banku: banku.url,
};

export function resolveDishImage(imageKey?: string | null): string {
  const clean = imageKey?.trim() ?? "";
  if (
    clean.startsWith("https://") ||
    clean.startsWith("http://") ||
    clean.startsWith("/") ||
    clean.startsWith("data:image/")
  ) {
    return clean;
  }
  return foodImages[clean] ?? foodImages["jollof"]!;
}

export type CatalogPayload = {
  vendors: Vendor[];
  items: MenuItem[];
  vendorSchedules: Record<string, VendorMenuMode>;
  itemDays: Record<string, WeekdayKey[]>;
};

export const EMPTY_CATALOG: CatalogPayload = {
  vendors: [],
  items: [],
  vendorSchedules: {},
  itemDays: {},
};

export const catalogOptions = queryOptions({
  queryKey: ["catalog"],
  queryFn: async (): Promise<CatalogPayload> => {
    try {
      return await getCatalog();
    } catch (error) {
      if (typeof window !== "undefined") {
        // Retry once cleanly before falling back to an empty catalog shell so slow/flaky mobile
        // transitions don't flash "This page didn't load" before data arrives.
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        try {
          return await getCatalog();
        } catch {
          console.warn("[Chopify] Transient catalog fetch failure, using empty fallback:", error);
          return EMPTY_CATALOG;
        }
      }
      throw error;
    }
  },
  staleTime: 15_000,
  retry: 2,
});

export const vendorImage = (id: string) =>
  foodImages[
    id === "efua" ? "jollof" : id === "mama" ? "fufu" : id === "grill" ? "banku" : "waakye"
  ];

export function splitBrandParts(name = BRAND_NAME): { primary: string; accent: string } {
  const camelMatch = /^([A-Z][a-z]+)([A-Z].*)$/.exec(name);
  if (camelMatch && camelMatch[1] && camelMatch[2]) {
    return { primary: camelMatch[1], accent: camelMatch[2] };
  }
  const suffixMatch = /^([A-Za-z]{4})(ify)$/i.exec(name);
  if (suffixMatch && suffixMatch[1] && suffixMatch[2]) {
    return { primary: suffixMatch[1], accent: suffixMatch[2] };
  }
  return { primary: name, accent: "" };
}

/**
 * Computes time remaining until the 11:30 AM Africa/Accra (UTC+0, no DST) order cut-off.
 */
export function getCutOffCountdown(now = new Date()): {
  label: string;
  isUrgent: boolean;
  isClosed: boolean;
} {
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const cutoffMinutes = 11 * 60 + 30;
  const diff = cutoffMinutes - utcMinutes;

  if (diff <= 0) {
    const nextDayDiff = 24 * 60 + diff;
    const h = Math.floor(nextDayDiff / 60);
    const m = nextDayDiff % 60;
    return {
      label: `Today's 11:30 AM cut-off passed · Next slot in ${h}h ${String(m).padStart(2, "0")}m`,
      isUrgent: false,
      isClosed: true,
    };
  }

  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return {
    label:
      h > 0
        ? `${h}h ${String(m).padStart(2, "0")}m until 11:30 AM cut-off`
        : `${m}m until 11:30 AM cut-off`,
    isUrgent: diff <= 5,
    isClosed: false,
  };
}

export function pageHead(
  title: string,
  description: string,
  image?: string,
  path?: string,
  options?: {
    noindex?: boolean;
    jsonLd?: Array<Record<string, unknown>>;
  },
) {
  return buildPageHead({
    title,
    description,
    image,
    path,
    brandName: BRAND_NAME,
    noindex: options?.noindex,
    jsonLd: options?.jsonLd,
  });
}

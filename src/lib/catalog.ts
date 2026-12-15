import { queryOptions } from "@tanstack/react-query";
import { getCatalog } from "./catalog.functions";
import type { Database } from "@/integrations/supabase/types";
import jollof from "@/assets/jollof.webp.asset.json";
import waakye from "@/assets/waakye.webp.asset.json";
import fufu from "@/assets/fufu.webp.asset.json";
import banku from "@/assets/banku.webp.asset.json";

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

export function getVendorMenuMode(vendorId: string): VendorMenuMode {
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
  return DEFAULT_VENDOR_MENU_MODES[vendorId] ?? "weekly";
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

export function getVendorMenuSchedule(vendorId: string): {
  mode: VendorMenuMode;
  heading: string;
  subtitle: string;
  badge: string;
} {
  const mode = getVendorMenuMode(vendorId);
  if (mode === "daily") {
    return {
      mode,
      heading: "Today's menu",
      subtitle: "Updated daily for today's lunch",
      badge: "DAILY MENU",
    };
  }
  return {
    mode,
    heading: "On the menu",
    subtitle: "Same weekly menu · Made fresh for lunch",
    badge: "WEEKLY MENU",
  };
}

export const foodImages: Record<string, string> = {
  jollof: jollof.url,
  waakye: waakye.url,
  fufu: fufu.url,
  banku: banku.url,
};

export const catalogOptions = queryOptions({
  queryKey: ["catalog"],
  queryFn: () => getCatalog(),
  staleTime: 30_000,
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

export function pageHead(title: string, description: string, image?: string) {
  return {
    meta: [
      { title: `${title} | ${BRAND_NAME}` },
      { name: "description", content: description },
      { property: "og:title", content: `${title} | ${BRAND_NAME}` },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...(image
        ? [
            { property: "og:image", content: image },
            { name: "twitter:image", content: image },
          ]
        : []),
    ],
  };
}

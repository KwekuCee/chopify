import { createServerFn } from "@tanstack/react-start";
import type { Database } from "@/integrations/supabase/types";
import type { VendorMenuMode, WeekdayKey } from "./catalog";

type VendorRow = Database["public"]["Tables"]["vendors"]["Row"];
type MenuItemRow = Database["public"]["Tables"]["menu_items"]["Row"];

export const getCatalog = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { getSyncedCatalog } = await import("./ops.server");
    return await getSyncedCatalog();
  } catch (error) {
    console.warn("[Chopify] Falling back to empty catalog:", error);
  }
  return {
    vendors: [] as VendorRow[],
    items: [] as MenuItemRow[],
    vendorSchedules: {} as Record<string, VendorMenuMode>,
    itemDays: {} as Record<string, WeekdayKey[]>,
  };
});

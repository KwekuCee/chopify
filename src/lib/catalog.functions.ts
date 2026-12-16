import { createServerFn } from "@tanstack/react-start";
import { SEED_MENU_ITEMS, SEED_VENDORS } from "@/integrations/supabase/mock-client";

export const getCatalog = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { getSyncedCatalog } = await import("./ops.server");
    return await getSyncedCatalog();
  } catch (error) {
    console.warn("[Chopify] Falling back to preview catalog:", error);
  }
  return { vendors: SEED_VENDORS, items: SEED_MENU_ITEMS };
});

import { createServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { SEED_MENU_ITEMS, SEED_VENDORS } from "@/integrations/supabase/mock-client";

export const getCatalog = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const [vendors, items] = await Promise.all([
      supabase.from("vendors").select("*").order("id").limit(50),
      supabase.from("menu_items").select("*").order("id").limit(200),
    ]);
    if (!vendors.error && !items.error && vendors.data && vendors.data.length > 0) {
      return { vendors: vendors.data, items: items.data ?? [] };
    }
  } catch (error) {
    console.warn("[Chopify] Falling back to preview catalog:", error);
  }
  return { vendors: SEED_VENDORS, items: SEED_MENU_ITEMS };
});

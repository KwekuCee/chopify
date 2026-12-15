import { createServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
export const getCatalog = createServerFn({ method: "GET" }).handler(async () => {
  const [vendors, items] = await Promise.all([
    supabase.from("vendors").select("*").order("id").limit(50),
    supabase.from("menu_items").select("*").order("id").limit(200),
  ]);
  if (vendors.error || items.error) throw new Error("The menu could not load. Please try again.");
  return { vendors: vendors.data ?? [], items: items.data ?? [] };
});

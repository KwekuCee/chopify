import { queryOptions } from "@tanstack/react-query";
import { getCatalog } from "./catalog.functions";
import type { Database } from "@/integrations/supabase/types";
import jollof from "@/assets/jollof.webp.asset.json";
import waakye from "@/assets/waakye.webp.asset.json";
import fufu from "@/assets/fufu.webp.asset.json";
import banku from "@/assets/banku.webp.asset.json";
export type MenuItem = Database["public"]["Tables"]["menu_items"]["Row"];
export type Vendor = Database["public"]["Tables"]["vendors"]["Row"];
export type PreviewOrder = Database["public"]["Tables"]["preview_orders"]["Row"];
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
export function pageHead(title: string, description: string, image?: string) {
  return {
    meta: [
      { title: `${title} | ChopGate` },
      { name: "description", content: description },
      { property: "og:title", content: `${title} | ChopGate` },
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

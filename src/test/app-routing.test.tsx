import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it.each([
    "/",
    "/vendor",
    "/courier",
    "/rider",
    "/admin",
    "/orders",
    "/checkout",
    "/account",
    "/help",
    "/how-it-works",
    "/privacy",
    "/terms",
  ])("matches a page for %s instead of falling back to not found", (path) => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes(path);

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("emits canonical URLs and JSON-LD on public routes and noindex on private routes", async () => {
    const { Route: HomeRoute } = await import("@/routes/index");
    const { Route: HelpRoute } = await import("@/routes/help");
    const { Route: HowRoute } = await import("@/routes/how-it-works");
    const { Route: PrivacyRoute } = await import("@/routes/privacy");
    const { Route: TermsRoute } = await import("@/routes/terms");
    const { Route: AdminRoute } = await import("@/routes/admin");
    const { Route: VendorRoute } = await import("@/routes/vendor");
    const { Route: CourierRoute } = await import("@/routes/courier");
    const { Route: RiderRoute } = await import("@/routes/rider");
    const { Route: AccountRoute } = await import("@/routes/account");
    const { Route: CheckoutRoute } = await import("@/routes/checkout");
    const { Route: OrdersRoute } = await import("@/routes/orders");

    const publicRoutes = [
      { route: HomeRoute, canonical: "https://chopify.shop/" },
      { route: HowRoute, canonical: "https://chopify.shop/how-it-works" },
      { route: HelpRoute, canonical: "https://chopify.shop/help" },
      { route: PrivacyRoute, canonical: "https://chopify.shop/privacy" },
      { route: TermsRoute, canonical: "https://chopify.shop/terms" },
    ];

    for (const { route, canonical } of publicRoutes) {
      const head = (
        route.options.head as () => {
          meta?: Array<Record<string, string>>;
          links?: Array<{ rel: string; href: string }>;
          scripts?: Array<{ type: string; children: string }>;
        }
      )();
      expect(head.links?.find((l) => l.rel === "canonical")?.href).toBe(canonical);
      expect(head.scripts?.some((s) => s.type === "application/ld+json")).toBe(true);
      expect(
        head.meta?.find((m) => m["property"] === "og:image")?.["content"]?.startsWith("https://"),
      ).toBe(true);
      expect(head.meta?.some((m) => m["name"] === "robots")).toBe(false);
    }

    const privateRoutes = [
      AdminRoute,
      VendorRoute,
      CourierRoute,
      RiderRoute,
      AccountRoute,
      CheckoutRoute,
      OrdersRoute,
    ];

    for (const route of privateRoutes) {
      const head = (
        route.options.head as () => {
          meta?: Array<Record<string, string>>;
          links?: Array<{ rel: string; href: string }>;
        }
      )();
      expect(head.meta?.find((m) => m["name"] === "robots")?.["content"]).toBe("noindex, nofollow");
      expect(head.links).toBeUndefined();
    }
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { ChopGateProvider } from "@/components/chopgate/provider";
import { Shell } from "@/components/chopgate/shell";
import { Toaster } from "@/components/ui/sonner";
import { MobileSplashScreen } from "@/components/chopgate/mobile-splash";
import { BrandedPullToRefresh } from "@/components/chopgate/pull-to-refresh";
import { AppUpdateModal } from "@/components/chopgate/app-update-modal";
import { VendorLiveAlertProvider } from "@/components/chopgate/vendor-live-alert-monitor";
import { CourierLiveAlertProvider } from "@/components/chopgate/courier-live-alert-monitor";
import { BRAND_NAME } from "@/lib/catalog";
import { isChunkLoadErrorMessage, performHardAppRefresh } from "@/lib/app-update";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const [recovering, setRecovering] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") {
      setRecovering(false);
      return undefined;
    }
    const msg = error instanceof Error ? error.message : String(error ?? "");
    const isChunkErr = isChunkLoadErrorMessage(msg);
    const key = `chopify_route_recover:${window.location.pathname}`;
    const lastAttempt = Number(window.sessionStorage.getItem(key) || "0");
    const now = Date.now();
    const canAutoRecover = !Number.isFinite(lastAttempt) || now - lastAttempt > 15_000;

    if (canAutoRecover) {
      window.sessionStorage.setItem(key, String(now));
      if (isChunkErr) {
        if (import.meta.env.DEV) {
          const timer = window.setTimeout(() => {
            window.location.reload();
          }, 250);
          return () => window.clearTimeout(timer);
        }
        void performHardAppRefresh("chunk-error");
        return undefined;
      }
      console.error(error);
      const timer = window.setTimeout(() => {
        void router.invalidate();
        reset();
      }, 150);
      const fallbackTimer = window.setTimeout(() => {
        setRecovering(false);
      }, 1500);
      return () => {
        window.clearTimeout(timer);
        window.clearTimeout(fallbackTimer);
      };
    }

    console.error(error);
    setRecovering(false);
    return undefined;
  }, [error, reset, router]);

  if (recovering) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center bg-background px-4">
        <div className="max-w-sm text-center">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm font-medium text-muted-foreground">Opening {BRAND_NAME}…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (typeof window !== "undefined") {
                window.sessionStorage.removeItem(
                  `chopify_route_recover:${window.location.pathname}`,
                );
              }
              void router.invalidate();
              reset();
            }}
            className="primary-button"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: `${BRAND_NAME} · Accra Lunch Delivery` },
      {
        name: "description",
        content:
          "Pre-order Ghanaian lunch favourites at local kitchen prices for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge.",
      },
      { name: "author", content: BRAND_NAME },
      { property: "og:site_name", content: BRAND_NAME },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#9e2a2b" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: BRAND_NAME },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: BRAND_NAME,
          url: "https://chopify.shop/",
          applicationCategory: "FoodDeliveryApplication",
          operatingSystem: "Any",
          description:
            "Pre-order Ghanaian lunch favourites at walk-in shop prices by 11:30 AM for 12:30 PM delivery to Parliament House, Ministries, Osu, and Ridge in Accra.",
          areaServed: {
            "@type": "AdministrativeArea",
            name: "Accra, Ghana",
          },
        }),
      },
      {
        children: `(function(){var K="chopify_client_boot_reload";function isModErr(m){return typeof m==="string"&&(m.indexOf("Failed to fetch dynamically imported module")!==-1||m.indexOf("Importing a module script failed")!==-1||m.indexOf("error loading dynamically imported module")!==-1);}function recover(ev,msg){if(!isModErr(msg))return;try{var last=Number(window.sessionStorage.getItem(K)||"0");var now=Date.now();if(now-last<15000)return;window.sessionStorage.setItem(K,String(now));if(ev&&ev.preventDefault)ev.preventDefault();window.location.reload();}catch(_){}}window.addEventListener("unhandledrejection",function(ev){var r=ev&&ev.reason;recover(ev,r&&typeof r==="object"&&"message"in r?String(r.message):String(r||""));});window.addEventListener("error",function(ev){recover(ev,ev&&ev.message?String(ev.message):"");});})();`,
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "manifest", href: "/manifest.webmanifest?v=2" },
      { rel: "icon", href: "/favicon.png", type: "image/png", sizes: "any" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=2", sizes: "180x180" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <ChopGateProvider>
          <VendorLiveAlertProvider>
            <CourierLiveAlertProvider>
              <Shell>
                <Outlet />
              </Shell>
              <Toaster />
              <BrandedPullToRefresh />
              <MobileSplashScreen />
              <AppUpdateModal />
            </CourierLiveAlertProvider>
          </VendorLiveAlertProvider>
        </ChopGateProvider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

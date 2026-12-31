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
import logoUrl from "@/assets/chopify-full-logo.webp";
import splashMotoRoadUrl from "@/assets/images/splash_moto_road_1798732943783.jpg";
import { BRAND_NAME } from "@/lib/catalog";
import { isChunkLoadErrorMessage, performHardAppRefresh } from "@/lib/app-update";
import { useKeyboardViewport } from "@/lib/keyboard-viewport";
import { MOBILE_BOOT_SPLASH_SESSION_KEY, MOBILE_WELCOME_MAX_WIDTH } from "@/lib/mobile-welcome";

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
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content",
      },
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
        children: `(function(){try{var p=(window.location.pathname||"/").toLowerCase();var q=new URLSearchParams(window.location.search);var force=q.get("welcome")==="1"||q.get("splash")==="1";var skipAuto=q.get("autostart")==="1";var excluded=p==="/admin"||p.indexOf("/admin/")===0||p==="/privacy"||p.indexOf("/privacy/")===0||p==="/terms"||p.indexOf("/terms/")===0||p==="/help"||p.indexOf("/help/")===0||p==="/reset-password"||p.indexOf("/reset-password/")===0;var played=false;try{played=window.sessionStorage.getItem("${MOBILE_BOOT_SPLASH_SESSION_KEY}")==="1";}catch(_){}var show=force||(!skipAuto&&window.innerWidth<=${MOBILE_WELCOME_MAX_WIDTH}&&!excluded&&!played);if(!show){document.documentElement.dataset.cgSplash="skip";}else{window.setTimeout(function(){if(!document.documentElement.dataset.cgSplash){document.documentElement.dataset.cgSplash="skip";}},4500);}}catch(_){document.documentElement.dataset.cgSplash="skip";}})();`,
      },
      {
        children: `(function(){var K="chopify_client_boot_reload";function isModErr(m){return typeof m==="string"&&(m.indexOf("Failed to fetch dynamically imported module")!==-1||m.indexOf("Importing a module script failed")!==-1||m.indexOf("error loading dynamically imported module")!==-1);}function recover(ev,msg){if(!isModErr(msg))return;try{var last=Number(window.sessionStorage.getItem(K)||"0");var now=Date.now();if(now-last<15000)return;window.sessionStorage.setItem(K,String(now));if(ev&&ev.preventDefault)ev.preventDefault();window.location.reload();}catch(_){}}window.addEventListener("unhandledrejection",function(ev){var r=ev&&ev.reason;recover(ev,r&&typeof r==="object"&&"message"in r?String(r.message):String(r||""));});window.addEventListener("error",function(ev){recover(ev,ev&&ev.message?String(ev.message):"");});})();`,
      },
    ],
    links: [
      {
        rel: "preload",
        as: "image",
        href: logoUrl,
      },
      {
        rel: "preload",
        as: "image",
        href: splashMotoRoadUrl,
        media: `(max-width: ${MOBILE_WELCOME_MAX_WIDTH}px)`,
      },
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
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        <style>{`
          .cg-boot-splash{display:none}
          @media(max-width:${MOBILE_WELCOME_MAX_WIDTH}px){
            html:not([data-cg-splash="skip"]):not([data-cg-splash="hydrated"]) .cg-boot-splash{
              position:fixed;inset:0;z-index:9998;display:flex;flex-direction:column;
              align-items:flex-start;justify-content:flex-start;gap:16px;
              background:linear-gradient(180deg,#9b2a26 0%,#9e2b26 52%,#8f2320 100%);
              padding:max(28px,env(safe-area-inset-top,28px)) 24px 28px;
              overflow:hidden;pointer-events:auto;color:#ffffff;
            }
          }
          html[data-cg-splash="skip"] .cg-boot-splash,
          html[data-cg-splash="hydrated"] .cg-boot-splash{display:none!important}
          .cg-boot-splash-chip{display:inline-flex;align-items:center;padding:6px 12px;border-radius:12px;background:rgba(255,255,255,0.96);box-shadow:0 8px 20px -10px rgba(0,0,0,0.35)}
          .cg-boot-splash-logo{display:block;height:22px;width:auto;object-fit:contain}
          .cg-boot-splash-track{margin-top:auto;width:100%;height:4px;border-radius:9999px;background:rgba(255,255,255,0.18);overflow:hidden}
          .cg-boot-splash-bar{display:block;width:100%;height:100%;border-radius:inherit;transform-origin:left center;background:linear-gradient(90deg,#e09f3e 0%,#fff3d6 100%);animation:cgBootGrow 1.1s cubic-bezier(0.22,1,0.36,1) forwards}
          @keyframes cgBootGrow{from{transform:scaleX(0.06)}to{transform:scaleX(0.35)}}
        `}</style>
      </head>
      <body>
        <div id="cg-boot-splash" className="cg-boot-splash" aria-hidden="true">
          <div className="cg-boot-splash-chip">
            <img src={logoUrl} alt="" className="cg-boot-splash-logo" fetchPriority="high" />
          </div>
          <div className="cg-boot-splash-track">
            <span className="cg-boot-splash-bar" />
          </div>
        </div>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useKeyboardViewport();

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const isTouchOrMobile = () =>
      window.innerWidth <= MOBILE_WELCOME_MAX_WIDTH ||
      window.matchMedia("(pointer: coarse)").matches;

    const preventGestureZoom = (event: Event) => {
      if (isTouchOrMobile()) {
        event.preventDefault();
      }
    };

    const preventPinchTouchMove = (event: TouchEvent) => {
      if (isTouchOrMobile() && event.touches.length > 1) {
        event.preventDefault();
      }
    };

    let lastTouchEndAt = 0;
    const preventDoubleTapZoom = (event: TouchEvent) => {
      if (!isTouchOrMobile()) return;
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest(
          "button, a, label, [role='button'], [role='tab'], input, textarea, select, [contenteditable='true']",
        )
      ) {
        lastTouchEndAt = 0;
        return;
      }
      const now = Date.now();
      if (now - lastTouchEndAt <= 300) {
        event.preventDefault();
      }
      lastTouchEndAt = now;
    };

    const preventImageContextMenu = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (
        target &&
        (target.tagName === "IMG" ||
          Boolean(target.closest("img, picture, svg, .menu-cover, .cg-welcome-hero")))
      ) {
        event.preventDefault();
      }
    };

    const preventImageDrag = (event: DragEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.tagName === "IMG" || Boolean(target?.closest("img, picture"))) {
        event.preventDefault();
      }
    };

    document.addEventListener("gesturestart", preventGestureZoom, { passive: false });
    document.addEventListener("gesturechange", preventGestureZoom, { passive: false });
    document.addEventListener("gestureend", preventGestureZoom, { passive: false });
    document.addEventListener("touchmove", preventPinchTouchMove, { passive: false });
    document.addEventListener("touchend", preventDoubleTapZoom, { passive: false });
    document.addEventListener("contextmenu", preventImageContextMenu);
    document.addEventListener("dragstart", preventImageDrag);

    return () => {
      document.removeEventListener("gesturestart", preventGestureZoom);
      document.removeEventListener("gesturechange", preventGestureZoom);
      document.removeEventListener("gestureend", preventGestureZoom);
      document.removeEventListener("touchmove", preventPinchTouchMove);
      document.removeEventListener("touchend", preventDoubleTapZoom);
      document.removeEventListener("contextmenu", preventImageContextMenu);
      document.removeEventListener("dragstart", preventImageDrag);
    };
  }, []);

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

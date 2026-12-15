import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
import { AlertTriangle, ExternalLink, X } from "lucide-react";

import appCss from "../styles.css?url";
import { ChopGateProvider } from "@/components/chopgate/provider";
import { Shell } from "@/components/chopgate/shell";
import { Toaster } from "@/components/ui/sonner";
import { BRAND_NAME } from "@/lib/catalog";
import { reportLovableError } from "../lib/lovable-error-reporting";

const GMP_QUOTA_DOCS_URL =
  "https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors";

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
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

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
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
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
      { title: `${BRAND_NAME} · Your lunch, sorted` },
      {
        name: "description",
        content: "Local favourites at shop prices, delivered to Parliament House main gate.",
      },
      { name: "author", content: BRAND_NAME },
      { property: "og:title", content: `${BRAND_NAME} · Your lunch, sorted` },
      {
        property: "og:description",
        content: "Local favourites at shop prices, delivered to Parliament House main gate.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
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

function MapsQuotaBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      role="alert"
      className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 shadow-sm"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle size={16} className="shrink-0 text-amber-700" />
        <span>
          <strong>Google Maps preview quota reached.</strong> Switch to your own Cloud project API
          key or wait for the quota window to reset.
        </span>
        <a
          href={GMP_QUOTA_DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold underline text-amber-900"
        >
          Quota setup guide
          <ExternalLink size={12} />
        </a>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss Google Maps quota notice"
        className="rounded p-1 text-amber-900 hover:bg-amber-100"
      >
        <X size={14} />
      </button>
    </div>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaEvent = () => setMapsQuotaExceeded(true);
    window.addEventListener("gmp-quota-exceeded", onQuotaEvent);

    const win = window as Window & { gm_authFailure?: (() => void) | undefined };
    const previousAuthFailure = win.gm_authFailure;
    win.gm_authFailure = () => {
      window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
      previousAuthFailure?.();
    };

    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      const joined = args.map((item) => String(item ?? "")).join(" ");
      if (
        /OverQuotaMapError|QuotaExceededError|OVER_QUERY_LIMIT|RESOURCE_EXHAUSTED/i.test(joined)
      ) {
        window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
      }
      originalConsoleError.apply(console, args);
    };

    return () => {
      window.removeEventListener("gmp-quota-exceeded", onQuotaEvent);
      if (previousAuthFailure) {
        win.gm_authFailure = previousAuthFailure;
      } else {
        delete win.gm_authFailure;
      }
      console.error = originalConsoleError;
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <ChopGateProvider>
        {mapsQuotaExceeded && <MapsQuotaBanner onDismiss={() => setMapsQuotaExceeded(false)} />}
        <Shell>
          <Outlet />
        </Shell>
        <Toaster />
      </ChopGateProvider>
    </QueryClientProvider>
  );
}

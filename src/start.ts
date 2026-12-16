import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { attachChopifyAuth } from "@/lib/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
  secFetchSite: ["same-origin"],
  origin: (origin, ctx) => {
    const reqOrigin = new URL(ctx.request.url).origin;
    if (origin === reqOrigin) return true;
    const fwdHost = ctx.request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const fwdProto = ctx.request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    if (fwdHost && (origin === `${fwdProto}://${fwdHost}` || origin === `https://${fwdHost}`)) {
      return true;
    }
    const hostHeader = ctx.request.headers.get("host")?.split(",")[0]?.trim();
    if (hostHeader && (origin === `https://${hostHeader}` || origin === `http://${hostHeader}`)) {
      return true;
    }
    return false;
  },
});

// requestMiddleware runs on every request; functionMiddleware only on server functions, where
// client sendContext is unvalidated input. Append to these arrays, never replace them.
// Enabling Lovable Cloud adds functionMiddleware: [attachSupabaseAuth], the bearer token that
// requireSupabaseAuth server functions need. Add it by hand only if Lovable Cloud or a
// user-managed Supabase project is connected, no middleware here sets Authorization, and the
// project did not intentionally replace it.
export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth, attachChopifyAuth],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));

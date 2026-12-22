import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/lib/supabase-auth-attacher";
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
function isTrustedHostOrigin(candidateOrigin: string, ctx: { request: Request }): boolean {
  try {
    const candidate = new URL(candidateOrigin);
    const reqUrl = new URL(ctx.request.url);
    if (candidate.origin === reqUrl.origin) return true;

    const candidateHost = candidate.hostname.toLowerCase();
    if (candidateHost === "chopify.shop" || candidateHost.endsWith(".chopify.shop")) {
      return candidate.protocol === "https:" || candidate.protocol === "http:";
    }

    const fwdHost = ctx.request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const fwdProto = ctx.request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    if (
      fwdHost &&
      (candidate.origin === `${fwdProto}://${fwdHost}` ||
        candidate.origin === `https://${fwdHost}` ||
        candidate.host === fwdHost)
    ) {
      return true;
    }

    const hostHeader = ctx.request.headers.get("host")?.split(",")[0]?.trim();
    if (
      hostHeader &&
      (candidate.origin === `https://${hostHeader}` ||
        candidate.origin === `http://${hostHeader}` ||
        candidate.host === hostHeader)
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
  secFetchSite: (fetchSite, ctx) => {
    if (fetchSite === "same-origin") return true;
    if (fetchSite === "none") {
      return ctx.request.method === "GET";
    }
    if (fetchSite === "same-site") {
      const originHeader = ctx.request.headers.get("origin");
      if (originHeader) return isTrustedHostOrigin(originHeader, ctx);
      const referer = ctx.request.headers.get("referer");
      if (referer) {
        try {
          return isTrustedHostOrigin(new URL(referer).origin, ctx);
        } catch {
          return false;
        }
      }
      return ctx.request.method === "GET";
    }
    return false;
  },
  origin: (origin, ctx) => isTrustedHostOrigin(origin, ctx),
});

// requestMiddleware runs on every request; functionMiddleware only on server functions, where
// client sendContext is unvalidated input. Append to these arrays, never replace them.
export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth, attachChopifyAuth],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));

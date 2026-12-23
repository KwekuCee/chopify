import { createFileRoute } from "@tanstack/react-router";
import { getCurrentAppBuildId, parseCookieNames } from "@/lib/app-update";
import { AUTH_SESSION_COOKIE_NAME } from "@/lib/auth-types";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
} as const;

function isSameOriginPost(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/api/app-version")({
  server: {
    handlers: {
      GET: async () => {
        return Response.json(
          {
            buildId: getCurrentAppBuildId(),
            checkedAt: new Date().toISOString(),
          },
          { headers: NO_STORE_HEADERS },
        );
      },
      POST: async ({ request }) => {
        if (!isSameOriginPost(request)) {
          return Response.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE_HEADERS });
        }

        const headers = new Headers(NO_STORE_HEADERS);
        headers.set("Content-Type", "application/json; charset=utf-8");

        const cookieHeader = request.headers.get("cookie");
        const names = new Set<string>(parseCookieNames(cookieHeader));
        names.add(AUTH_SESSION_COOKIE_NAME);

        const isHttps = (() => {
          try {
            return new URL(request.url).protocol === "https:";
          } catch {
            return process.env["NODE_ENV"] === "production";
          }
        })();

        for (const name of names) {
          const isSession = name === AUTH_SESSION_COOKIE_NAME;
          const secureAttr = isSession && isHttps ? "; Secure" : "";
          const httpOnlyAttr = isSession ? "; HttpOnly" : "";
          headers.append(
            "Set-Cookie",
            `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax${httpOnlyAttr}${secureAttr}`,
          );
        }

        return new Response(
          JSON.stringify({
            ok: true,
            clearedCount: names.size,
            buildId: getCurrentAppBuildId(),
          }),
          { status: 200, headers },
        );
      },
    },
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { getCurrentAppBuildId } from "@/lib/app-update";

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

        // Preserve active auth/session cookies so reloading for a new deployment
        // refreshes cached assets without signing the user out.
        return Response.json(
          {
            ok: true,
            preservedSession: true,
            buildId: getCurrentAppBuildId(),
          },
          { status: 200, headers: NO_STORE_HEADERS },
        );
      },
    },
  },
});

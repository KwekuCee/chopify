import { createFileRoute } from "@tanstack/react-router";
import { applyKorapayWebhook, isValidKorapaySignature } from "@/lib/korapay.server";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export const Route = createFileRoute("/api/korapay/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }
        if (
          !isRecord(body) ||
          !isRecord(body["data"]) ||
          typeof body["event"] !== "string"
        ) {
          return Response.json({ error: "Invalid KoraPay webhook payload." }, { status: 400 });
        }
        if (
          !isValidKorapaySignature(body["data"], request.headers.get("x-korapay-signature"))
        ) {
          return Response.json({ error: "Invalid KoraPay signature." }, { status: 401 });
        }
        if (body["event"] !== "charge.success" && body["event"] !== "charge.failed") {
          return Response.json({ ok: true, ignored: true });
        }
        try {
          const result = await applyKorapayWebhook({
            event: body["event"],
            data: body["data"],
          });
          return Response.json({ ok: true, result });
        } catch (error) {
          console.error("[KoraPay] Could not process signed webhook:", error);
          return Response.json({ error: "Payment event could not be processed." }, { status: 500 });
        }
      },
    },
  },
});

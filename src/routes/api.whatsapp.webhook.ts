import { createFileRoute } from "@tanstack/react-router";
import { extractWatiWebhookEvents } from "@/lib/whatsapp";
import { getWhatsAppConfigStatus } from "@/lib/whatsapp.server";

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

export const Route = createFileRoute("/api/whatsapp/webhook")({
  server: {
    handlers: {
      GET: async () => {
        const status = getWhatsAppConfigStatus();
        return Response.json({
          ok: true,
          provider: "wati",
          webhookPath: status.webhookPath,
        });
      },
      POST: async ({ request }) => {
        const rawBody = await request.text();
        if (rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
          return Response.json({ error: "Webhook payload too large." }, { status: 413 });
        }

        let payload: unknown;
        try {
          payload = rawBody ? (JSON.parse(rawBody) as unknown) : null;
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }

        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
          return Response.json({ error: "Expected JSON object payload." }, { status: 400 });
        }

        const events = extractWatiWebhookEvents(payload);
        for (const status of events.statuses) {
          if (status.status === "failed") {
            console.error(
              `[WATI] Delivery failed (${status.errorCode || "unknown"}): ${status.errorTitle || "undelivered"}`,
            );
          }
        }

        return Response.json({
          ok: true,
          provider: "wati",
          eventType: events.eventType,
          statusesCount: events.statuses.length,
          messagesCount: events.messages.length,
        });
      },
    },
  },
});

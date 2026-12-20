import { createFileRoute } from "@tanstack/react-router";
import { extractWatiWebhookEvents } from "@/lib/whatsapp";
import { getWhatsAppConfigStatus, verifyWatiWebhookSignature } from "@/lib/whatsapp.server";

export const Route = createFileRoute("/api/whatsapp/webhook")({
  server: {
    handlers: {
      GET: async () => {
        const status = getWhatsAppConfigStatus();
        return Response.json({
          ok: true,
          provider: "wati",
          webhookPath: status.webhookPath,
          signatureConfigured: status.webhookSecretConfigured,
        });
      },
      POST: async ({ request }) => {
        const url = new URL(request.url);
        const rawBody = await request.text();
        const signatureCheck = verifyWatiWebhookSignature(
          rawBody,
          request.headers.get("x-wat-signature"),
          request.headers.get("x-wat-timestamp"),
          Math.floor(Date.now() / 1000),
          url.searchParams.get("token"),
        );
        if (!signatureCheck.ok) {
          return Response.json(
            { error: signatureCheck.reason || "Invalid WATI webhook signature." },
            { status: 401 },
          );
        }
        if (!signatureCheck.verified) {
          console.warn(
            "[WATI] WATI_WEBHOOK_SECRET is not set; skipping X-WAT-Signature verification.",
          );
        }

        let payload: unknown;
        try {
          payload = rawBody ? (JSON.parse(rawBody) as unknown) : null;
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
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

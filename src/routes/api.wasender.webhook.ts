import { createFileRoute } from "@tanstack/react-router";
import { parseWasenderWebhookEvent } from "@/lib/whatsapp";
import {
  recordWasenderWebhookMessageUpdate,
  recordWasenderWebhookSessionEvent,
  resolveWasenderWebhookSecret,
  verifyWasenderWebhookSignature,
} from "@/lib/whatsapp.server";

const MAX_WEBHOOK_BYTES = 64 * 1024;

export const Route = createFileRoute("/api/wasender/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!resolveWasenderWebhookSecret()) {
          return Response.json(
            { error: "WASSENDER_WEBHOOK_SECRET is not configured." },
            { status: 503 },
          );
        }

        let rawBody: string;
        try {
          rawBody = await request.text();
        } catch {
          return Response.json({ error: "Could not read request body." }, { status: 400 });
        }
        if (rawBody.length > MAX_WEBHOOK_BYTES) {
          return Response.json({ error: "Webhook payload too large." }, { status: 413 });
        }

        const signature = request.headers.get("x-webhook-signature");
        if (!verifyWasenderWebhookSignature(signature, undefined, rawBody)) {
          return Response.json({ error: "Invalid webhook signature." }, { status: 401 });
        }

        let parsedBody: unknown;
        try {
          parsedBody = JSON.parse(rawBody) as unknown;
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }

        const event = parseWasenderWebhookEvent(parsedBody);
        if (!event) {
          return Response.json({ error: "Missing webhook event type." }, { status: 400 });
        }

        try {
          if (event.kind === "session_status") {
            const state = await recordWasenderWebhookSessionEvent({
              ...(event.sessionId ? { sessionId: event.sessionId } : {}),
              status: event.status,
              message: event.message,
            });
            return Response.json({ ok: true, event: event.event, status: state.status });
          }

          if (event.kind === "message_update") {
            await recordWasenderWebhookMessageUpdate({
              ...(event.messageId ? { messageId: event.messageId } : {}),
              ...(event.recipient ? { recipient: event.recipient } : {}),
              deliveryStatus: event.deliveryStatus,
              rawStatus: event.rawStatus,
            });
            return Response.json({
              ok: true,
              event: event.event,
              deliveryStatus: event.deliveryStatus,
            });
          }

          return Response.json({ ok: true, ignored: true, event: event.event });
        } catch (err) {
          console.error(
            "[Chopify] WasenderAPI webhook handling failed:",
            err instanceof Error ? err.message : "unknown error",
          );
          return Response.json({ error: "Could not process webhook event." }, { status: 500 });
        }
      },
    },
  },
});

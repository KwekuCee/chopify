import { createFileRoute } from "@tanstack/react-router";
import {
  applyKorapayTransferWebhook,
  applyKorapayWebhook,
  isValidKorapaySignature,
} from "@/lib/korapay.server";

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
        if (!isRecord(body) || !isRecord(body["data"]) || typeof body["event"] !== "string") {
          return Response.json({ error: "Invalid KoraPay webhook payload." }, { status: 400 });
        }
        if (!isValidKorapaySignature(body["data"], request.headers.get("x-korapay-signature"))) {
          return Response.json({ error: "Invalid KoraPay signature." }, { status: 401 });
        }

        const event = body["event"];
        if (event === "transfer.success" || event === "transfer.failed") {
          try {
            const result = await applyKorapayTransferWebhook({
              event,
              data: body["data"],
            });
            if (
              isRecord(result) &&
              result["ok"] === true &&
              typeof result["reference"] === "string"
            ) {
              try {
                const { syncCourierTipTransferWebhookLocal, syncVendorPayoutWebhookLocal } =
                  await import("@/lib/ops.server");
                const rawFee = Number(body["data"]["fee"]);
                const feePesewas =
                  Number.isFinite(rawFee) && rawFee > 0 ? Math.round(rawFee * 100) : 0;
                const providerRef =
                  typeof body["data"]["transaction_reference"] === "string"
                    ? body["data"]["transaction_reference"]
                    : typeof body["data"]["reference"] === "string"
                      ? body["data"]["reference"]
                      : "";
                const reason =
                  typeof body["data"]["message"] === "string" ? body["data"]["message"] : "";
                syncVendorPayoutWebhookLocal({
                  reference: result["reference"],
                  providerReference: providerRef,
                  nextStatus: event === "transfer.success" ? "paid" : "failed",
                  transferFeePesewas: feePesewas,
                  reason,
                });
                syncCourierTipTransferWebhookLocal({
                  reference: result["reference"],
                  providerReference: providerRef,
                  nextStatus: event === "transfer.success" ? "paid" : "failed",
                  reason,
                });
              } catch (syncError) {
                console.error("[KoraPay] Local payout cache sync failed:", syncError);
              }
            }
            return Response.json({ ok: true, result });
          } catch (error) {
            console.error("[KoraPay] Could not process signed transfer webhook:", error);
            return Response.json(
              { error: "Transfer event could not be processed." },
              { status: 500 },
            );
          }
        }

        if (event !== "charge.success" && event !== "charge.failed") {
          return Response.json({ ok: true, ignored: true });
        }
        try {
          const result = await applyKorapayWebhook({
            event,
            data: body["data"],
          });
          if (
            isRecord(result) &&
            result["ok"] === true &&
            result["duplicate"] !== true &&
            result["status"] === "succeeded" &&
            result["purpose"] === "customer_order" &&
            typeof result["orderId"] === "string" &&
            result["orderId"]
          ) {
            try {
              const { notifyVendorAfterKorapayOrderPaid } = await import("@/lib/ops.server");
              await notifyVendorAfterKorapayOrderPaid(
                result["orderId"],
                typeof result["reference"] === "string" ? result["reference"] : undefined,
              );
            } catch (notifyError) {
              console.error("[KoraPay] Paid order vendor alert failed:", notifyError);
            }
          }
          if (
            isRecord(result) &&
            result["ok"] === true &&
            result["duplicate"] !== true &&
            result["status"] === "succeeded" &&
            result["purpose"] === "courier_tip" &&
            typeof result["reference"] === "string"
          ) {
            try {
              const { settleCourierTipAfterKorapayPaid } = await import("@/lib/ops.server");
              await settleCourierTipAfterKorapayPaid({
                orderId: typeof result["orderId"] === "string" ? result["orderId"] : "",
                reference: result["reference"],
              });
            } catch (tipError) {
              console.error("[KoraPay] Courier tip auto-disbursement failed:", tipError);
            }
          }
          if (
            isRecord(result) &&
            result["ok"] === true &&
            result["duplicate"] !== true &&
            result["status"] === "succeeded" &&
            result["purpose"] === "blue_gate_fee" &&
            typeof result["reference"] === "string"
          ) {
            try {
              const { settleBlueGateFeeAfterKorapayPaid } = await import("@/lib/ops.server");
              await settleBlueGateFeeAfterKorapayPaid({
                pickupId: typeof result["orderId"] === "string" ? result["orderId"] : "",
                reference: result["reference"],
              });
            } catch (bgError) {
              console.error("[KoraPay] Blue Gate fee settlement failed:", bgError);
            }
          }
          return Response.json({ ok: true, result });
        } catch (error) {
          console.error("[KoraPay] Could not process signed webhook:", error);
          return Response.json({ error: "Payment event could not be processed." }, { status: 500 });
        }
      },
    },
  },
});

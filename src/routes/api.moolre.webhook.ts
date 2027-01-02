import { createFileRoute } from "@tanstack/react-router";
import { parseMoolreWebhookEvents } from "@/lib/moolre";
import {
  applyMoolrePaymentEvent,
  applyMoolreTransferEvent,
  verifyMoolreWebhookRequest,
} from "@/lib/moolre.server";

const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

export const Route = createFileRoute("/api/moolre/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text();
        if (!rawBody || rawBody.length > MAX_WEBHOOK_BODY_BYTES) {
          return Response.json({ error: "Invalid webhook payload size." }, { status: 400 });
        }

        let body: unknown;
        try {
          body = JSON.parse(rawBody) as unknown;
        } catch {
          return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
        }

        if (!verifyMoolreWebhookRequest(rawBody, request.headers.get("x-moolre-signature"), body)) {
          return Response.json({ error: "Invalid Moolre signature." }, { status: 401 });
        }

        const events = parseMoolreWebhookEvents(body);
        if (events.length === 0) {
          return Response.json({ ok: true, ignored: true });
        }

        const processedResults: unknown[] = [];

        for (const evt of events) {
          if (evt.status === "pending") {
            processedResults.push({ reference: evt.reference, ignored: true, status: "pending" });
            continue;
          }

          if (evt.kind === "payout") {
            try {
              const result = await applyMoolreTransferEvent(evt);
              if (
                isRecord(result) &&
                result["ok"] === true &&
                typeof result["reference"] === "string"
              ) {
                try {
                  const {
                    syncCourierPayoutWebhookLocal,
                    syncCourierTipTransferWebhookLocal,
                    syncVendorPayoutWebhookLocal,
                  } = await import("@/lib/ops.server");
                  syncVendorPayoutWebhookLocal({
                    reference: result["reference"],
                    providerReference: evt.providerReference,
                    nextStatus: evt.status === "success" ? "paid" : "failed",
                    transferFeePesewas: evt.feePesewas,
                    reason: evt.message,
                  });
                  syncCourierTipTransferWebhookLocal({
                    reference: result["reference"],
                    providerReference: evt.providerReference,
                    nextStatus: evt.status === "success" ? "paid" : "failed",
                    reason: evt.message,
                  });
                  await syncCourierPayoutWebhookLocal({
                    reference: result["reference"],
                    providerReference: evt.providerReference,
                    nextStatus: evt.status === "success" ? "paid" : "failed",
                    reason: evt.message,
                  });
                } catch (syncError) {
                  console.error("[Moolre] Local payout cache sync failed:", syncError);
                }
              }
              processedResults.push({ reference: evt.reference, kind: "payout", result });
            } catch (error) {
              console.error("[Moolre] Could not process signed payout webhook:", error);
              return Response.json(
                { error: "Payout event could not be processed." },
                { status: 500 },
              );
            }
            continue;
          }

          try {
            if (
              evt.reference.startsWith("CWALLET") &&
              evt.status === "success" &&
              evt.amountPesewas > 0
            ) {
              try {
                const { settleCustomerWalletDepositFromWebhook } = await import("@/lib/ops.server");
                const walletRes = await settleCustomerWalletDepositFromWebhook({
                  reference: evt.reference,
                  amountPesewas: evt.amountPesewas,
                });
                processedResults.push({
                  reference: evt.reference,
                  kind: "customer_wallet",
                  result: walletRes,
                });
                continue;
              } catch (walletErr) {
                console.error("[Payment] Customer wallet deposit webhook sync failed:", walletErr);
              }
            }
            const result = await applyMoolrePaymentEvent(evt);
            if (
              isRecord(result) &&
              result["ok"] === true &&
              result["status"] === "succeeded" &&
              result["purpose"] === "customer_order" &&
              typeof result["orderId"] === "string" &&
              result["orderId"]
            ) {
              try {
                const { notifyVendorAfterKorapayOrderPaid } = await import("@/lib/ops.server");
                await notifyVendorAfterKorapayOrderPaid(
                  result["orderId"],
                  typeof result["reference"] === "string" ? result["reference"] : evt.reference,
                );
              } catch (notifyError) {
                console.error("[Moolre] Paid order vendor alert failed:", notifyError);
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
                console.error("[Moolre] Courier tip auto-disbursement failed:", tipError);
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
                console.error("[Moolre] Blue Gate fee settlement failed:", bgError);
              }
            }
            if (
              isRecord(result) &&
              result["ok"] === true &&
              result["duplicate"] !== true &&
              result["status"] === "succeeded" &&
              result["purpose"] === "courier_bond" &&
              typeof result["reference"] === "string"
            ) {
              try {
                const { syncCourierBondAfterMoolreWebhook } = await import("@/lib/ops.server");
                await syncCourierBondAfterMoolreWebhook({
                  reference: result["reference"],
                  amountPesewas: evt.amountPesewas,
                  ...(typeof result["accountId"] === "string"
                    ? { courierId: result["accountId"] }
                    : {}),
                });
              } catch (bondError) {
                console.error("[Moolre] Courier bond webhook sync failed:", bondError);
              }
            }
            const settledByRpc =
              isRecord(result) && result["ok"] === true && result["status"] === "succeeded";
            if (!settledByRpc && evt.status === "success" && evt.amountPesewas > 0) {
              try {
                const { reconcileVerifiedMoolreOrderFallback } = await import("@/lib/ops.server");
                const fallback = await reconcileVerifiedMoolreOrderFallback({
                  reference: evt.reference,
                  amountPesewas: evt.amountPesewas,
                  currency: evt.currency,
                });
                if (fallback.settled) {
                  processedResults.push({
                    reference: evt.reference,
                    kind: "payment",
                    result: { ok: true, status: "succeeded", fallback: true, ...fallback },
                  });
                  continue;
                }
              } catch (fallbackError) {
                console.error("[Moolre] Webhook non-throw fallback failed:", fallbackError);
              }
            }
            processedResults.push({ reference: evt.reference, kind: "payment", result });
          } catch (error) {
            if (evt.status === "success" && evt.amountPesewas > 0) {
              try {
                const { reconcileVerifiedMoolreOrderFallback } = await import("@/lib/ops.server");
                const fallback = await reconcileVerifiedMoolreOrderFallback({
                  reference: evt.reference,
                  amountPesewas: evt.amountPesewas,
                  currency: evt.currency,
                });
                if (fallback.settled) {
                  processedResults.push({
                    reference: evt.reference,
                    kind: "payment",
                    result: { ok: true, status: "succeeded", fallback: true, ...fallback },
                  });
                  continue;
                }
              } catch (fallbackError) {
                console.error("[Moolre] Webhook fallback reconciliation failed:", fallbackError);
              }
            }
            console.error("[Moolre] Could not process signed payment webhook:", error);
            return Response.json(
              { error: "Payment event could not be processed." },
              { status: 500 },
            );
          }
        }

        return Response.json({
          ok: true,
          processed: processedResults.length,
          results: processedResults,
        });
      },
    },
  },
});

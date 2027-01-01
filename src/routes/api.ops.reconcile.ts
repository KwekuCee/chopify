import { createHash, timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import { getSupabaseAdminClient } from "@/lib/supabase-admin.server";

function constantTimeEquals(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest();
  const digestB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(digestA, digestB);
}

function isAuthorizedCron(request: Request): boolean {
  const candidates = [
    process.env["CRON_SECRET"]?.trim() ?? "",
    process.env["LOVABLE_CRON_SECRET"]?.trim() ?? "",
    process.env["LOVABLE_CRON_SECRET_PREVIOUS"]?.trim() ?? "",
  ].filter((secret) => secret.length >= 16);
  if (candidates.length === 0) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
  if (!token) return false;
  return candidates.some((secret) => constantTimeEquals(secret, token));
}

export const Route = createFileRoute("/api/ops/reconcile")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!isAuthorizedCron(request)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }

        const nowIso = new Date().toISOString();
        const { escalateOverdueVendorOrders, maybeSendMorningLunchReminder } =
          await import("@/lib/ops.server");
        const [slaResult, reminderResult] = await Promise.allSettled([
          escalateOverdueVendorOrders(nowIso),
          maybeSendMorningLunchReminder({ now: new Date(nowIso) }),
        ]);

        const supabase = getSupabaseAdminClient();
        if (!supabase) {
          return Response.json({
            ok: true,
            mode: "preview",
            staleAwaitingPaymentCount: 0,
            expiredOtpsDeleted: 0,
            slaEscalation: slaResult.status === "fulfilled" ? slaResult.value : { error: true },
            morningReminder:
              reminderResult.status === "fulfilled" ? reminderResult.value : { error: true },
          });
        }

        const staleCutoffIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();

        // Clean up expired OTP challenges so otp_challenges stays lean.
        let expiredOtpsDeleted = 0;
        try {
          const { count } = await supabase
            .from("otp_challenges")
            .delete({ count: "exact" })
            .lt("expires_at", Date.now());
          expiredOtpsDeleted = count ?? 0;
        } catch {
          // Non-fatal cleanup error.
        }

        // Flag stale awaiting_payment orders older than 30 minutes for coordinator review.
        let staleAwaitingPaymentCount = 0;
        const staleOrderNumbers: string[] = [];
        try {
          const { data } = await supabase
            .from("chopgate_live_orders")
            .select("order_number, updated_at")
            .eq("status", "awaiting_payment")
            .lt("updated_at", staleCutoffIso)
            .limit(100);
          if (Array.isArray(data)) {
            staleAwaitingPaymentCount = data.length;
            for (const row of data) {
              if (row.order_number) staleOrderNumbers.push(String(row.order_number));
            }
          }
        } catch {
          // Non-fatal scan error.
        }

        return Response.json({
          ok: true,
          checkedAt: nowIso,
          staleAwaitingPaymentCount,
          staleOrderNumbers: staleOrderNumbers.slice(0, 25),
          expiredOtpsDeleted,
          slaEscalation: slaResult.status === "fulfilled" ? slaResult.value : { error: true },
          morningReminder:
            reminderResult.status === "fulfilled" ? reminderResult.value : { error: true },
        });
      },
    },
  },
});

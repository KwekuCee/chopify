import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BellRing,
  Download,
  PauseCircle,
  PlayCircle,
  Plus,
  Tag,
} from "lucide-react";
import { toast } from "sonner";
import { buildCsvDocument, downloadCsvFile, pesewasToCsvGhs } from "@/lib/csv-export";
import { findOverdueUnacceptedOrders } from "@/lib/growth";
import { money } from "@/lib/money";
import {
  checkVendorOrderSlaAdminFn,
  createPromoCodeAdminFn,
  sendMorningLunchReminderAdminFn,
  togglePromoCodeAdminFn,
  updateMorningReminderSettingAdminFn,
} from "@/lib/ops.functions";
import type { AdminDashboardData } from "@/lib/ops-types";

export function AdminGrowthControls({ data }: { data: AdminDashboardData }) {
  const queryClient = useQueryClient();
  const [promoCode, setPromoCode] = useState("");
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [discountValue, setDiscountValue] = useState("5");
  const [minOrderGhs, setMinOrderGhs] = useState("20");
  const [maxUses, setMaxUses] = useState("50");
  const [description, setDescription] = useState("");

  const overdueOrders = findOverdueUnacceptedOrders(data.orders);
  const morningEnabled = Boolean(data.settings.morningReminderEnabled ?? true);
  const promoCodes = data.promoCodes ?? [];

  const slaMutation = useMutation({
    mutationFn: () => checkVendorOrderSlaAdminFn(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      if (res.escalatedCount > 0) {
        toast.warning(
          `Escalated ${res.escalatedCount} overdue order(s): ${res.orderNumbers.join(", ")}`,
        );
      } else {
        toast.success("All incoming orders are within the 3-minute kitchen SLA.");
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not check overdue orders.");
    },
  });

  const createPromoMutation = useMutation({
    mutationFn: () => {
      const rawVal = Number(discountValue);
      const value = discountType === "flat" ? Math.round(rawVal * 100) : Math.round(rawVal);
      const minOrderPesewas = Math.max(0, Math.round(Number(minOrderGhs || 0) * 100));
      return createPromoCodeAdminFn({
        data: {
          code: promoCode,
          discountType,
          value,
          minOrderPesewas,
          maxUses: Math.max(0, Math.round(Number(maxUses || 0))),
          ...(description.trim() ? { description: description.trim() } : {}),
        },
      });
    },
    onSuccess: () => {
      toast.success(`Promo code ${promoCode.toUpperCase()} created.`);
      setPromoCode("");
      setDescription("");
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not create promo code.");
    },
  });

  const togglePromoMutation = useMutation({
    mutationFn: (input: { id: string; active: boolean }) => togglePromoCodeAdminFn({ data: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update promo code.");
    },
  });

  const reminderToggleMutation = useMutation({
    mutationFn: (enabled: boolean) => updateMorningReminderSettingAdminFn({ data: { enabled } }),
    onSuccess: (settings) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      toast.success(
        settings.morningReminderEnabled
          ? "Daily morning lunch reminder enabled (08:30–11:05 GMT weekdays)."
          : "Daily morning lunch reminder paused.",
      );
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update reminder setting.");
    },
  });

  const sendReminderNowMutation = useMutation({
    mutationFn: () => sendMorningLunchReminderAdminFn(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      toast.success(`Sent morning lunch reminder to ${res.sentCount ?? 0} subscribed device(s).`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not send reminder.");
    },
  });

  return (
    <section className="space-y-4" aria-label="Growth, SLA escalation, and CSV exports">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="checkout-section space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
                <AlertTriangle size={17} className="text-primary" /> Kitchen 3-min SLA Monitor
              </h3>
              <p className="text-xs text-muted-foreground">
                Alerts Admin (SMS, Email &amp; Web Push) if a kitchen leaves an order unaccepted
                past 3 minutes.
              </p>
            </div>
            <span className="status-pill tabular-nums">{overdueOrders.length} overdue</span>
          </div>
          {overdueOrders.length > 0 && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive">
              Overdue right now: {overdueOrders.map((o) => o.orderNumber).join(", ")}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="primary-button min-h-[42px] text-xs"
              disabled={slaMutation.isPending}
              onClick={() => slaMutation.mutate()}
            >
              <AlertTriangle size={14} />
              {slaMutation.isPending ? "Checking…" : "Check overdue orders & alert"}
            </button>
            <button
              type="button"
              className="outline-button min-h-[42px] text-xs"
              onClick={() => {
                const csv = buildCsvDocument(
                  [
                    "Order Number",
                    "Date",
                    "Vendor",
                    "Customer",
                    "Status",
                    "Payment Mode",
                    "Food Total (GHS)",
                    "Delivery Fee (GHS)",
                    "Discount (GHS)",
                    "Referral Credit (GHS)",
                    "Promo Code",
                    "SLA Escalated At",
                  ],
                  data.orders.map((o) => [
                    o.orderNumber,
                    o.createdAt,
                    o.vendorName,
                    o.customerName,
                    o.status,
                    o.paymentMode,
                    pesewasToCsvGhs(o.foodTotalPesewas),
                    pesewasToCsvGhs(o.deliveryFeePesewas),
                    pesewasToCsvGhs(o.discountPesewas ?? 0),
                    pesewasToCsvGhs(o.referralCreditUsedPesewas ?? 0),
                    o.promoCode ?? "",
                    o.vendorSlaEscalatedAt ?? "",
                  ]),
                );
                downloadCsvFile(`chopify-orders-${new Date().toISOString().slice(0, 10)}.csv`, csv);
                toast.success("Orders CSV exported.");
              }}
            >
              <Download size={14} /> Export Orders CSV
            </button>
            <button
              type="button"
              className="outline-button min-h-[42px] text-xs"
              onClick={() => {
                const csv = buildCsvDocument(
                  [
                    "Reference",
                    "Vendor",
                    "Amount (GHS)",
                    "Platform Fee (GHS)",
                    "Network",
                    "MoMo Number",
                    "Status",
                    "Requested At",
                    "Processed At",
                  ],
                  (data.vendorPayouts ?? []).map((p) => [
                    p.reference,
                    p.vendorName ?? p.vendorId,
                    pesewasToCsvGhs(p.amountPesewas),
                    pesewasToCsvGhs(p.platformTransferFeePesewas),
                    p.destinationNetwork,
                    p.destinationMomoNumber,
                    p.status,
                    p.requestedAt,
                    p.processedAt ?? "",
                  ]),
                );
                downloadCsvFile(
                  `chopify-payouts-${new Date().toISOString().slice(0, 10)}.csv`,
                  csv,
                );
                toast.success("Payouts CSV exported.");
              }}
            >
              <Download size={14} /> Export Payouts CSV
            </button>
          </div>
        </div>

        <div className="checkout-section space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
                <BellRing size={17} className="text-primary" /> Daily Morning Lunch Reminder
              </h3>
              <p className="text-xs text-muted-foreground">
                Weekday Web Push reminder (08:30–11:05 GMT) ahead of the 11:30 AM cut-off.
                {data.settings.lastMorningReminderDate
                  ? ` Last sent: ${data.settings.lastMorningReminderDate}.`
                  : ""}
              </p>
            </div>
            <span className="status-pill">{morningEnabled ? "Active" : "Paused"}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="outline-button min-h-[42px] text-xs"
              disabled={reminderToggleMutation.isPending}
              onClick={() => reminderToggleMutation.mutate(!morningEnabled)}
            >
              {morningEnabled ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
              {morningEnabled ? "Pause daily reminder" : "Enable daily reminder"}
            </button>
            <button
              type="button"
              className="primary-button min-h-[42px] text-xs"
              disabled={sendReminderNowMutation.isPending}
              onClick={() => sendReminderNowMutation.mutate()}
            >
              <BellRing size={14} />
              {sendReminderNowMutation.isPending ? "Sending…" : "Send reminder now"}
            </button>
          </div>
        </div>
      </div>

      <div className="checkout-section space-y-3">
        <h3 className="flex items-center gap-2 text-base font-bold text-foreground">
          <Tag size={17} className="text-primary" /> Promo Codes
        </h3>
        <form
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            createPromoMutation.mutate();
          }}
        >
          <input
            required
            className="auth-text-input uppercase text-xs"
            placeholder="Code (e.g. LUNCH5)"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value)}
          />
          <select
            className="auth-text-input text-xs"
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value === "percent" ? "percent" : "flat")}
          >
            <option value="flat">Flat (GH¢ off)</option>
            <option value="percent">Percent (% off)</option>
          </select>
          <input
            required
            type="number"
            min={1}
            step="0.5"
            className="auth-text-input tabular-nums text-xs"
            placeholder={discountType === "flat" ? "GH¢ off" : "% off (1-50)"}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
          />
          <input
            type="number"
            min={0}
            className="auth-text-input tabular-nums text-xs"
            placeholder="Min order (GH¢)"
            value={minOrderGhs}
            onChange={(e) => setMinOrderGhs(e.target.value)}
          />
          <input
            type="number"
            min={0}
            className="auth-text-input tabular-nums text-xs"
            placeholder="Max uses (0=∞)"
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
          />
          <button
            type="submit"
            className="primary-button min-h-[42px] text-xs"
            disabled={createPromoMutation.isPending}
          >
            <Plus size={14} /> Add code
          </button>
        </form>

        {promoCodes.length > 0 && (
          <div className="divide-y divide-border rounded-xl border border-border bg-background">
            {promoCodes.map((promo) => (
              <div
                key={promo.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <strong className="text-foreground">{promo.code}</strong>{" "}
                  <span className="text-muted-foreground tabular-nums">
                    ·{" "}
                    {promo.discountType === "flat"
                      ? `${money(promo.value)} off`
                      : `${promo.value}% off`}
                    {promo.minOrderPesewas > 0 ? ` · min ${money(promo.minOrderPesewas)}` : ""} ·{" "}
                    {promo.usesCount}
                    {promo.maxUses > 0 ? `/${promo.maxUses}` : ""} used
                  </span>
                </div>
                <button
                  type="button"
                  className={
                    promo.active
                      ? "outline-button min-h-[34px] px-3 text-xs text-destructive border-destructive/30 hover:bg-destructive/10"
                      : "outline-button min-h-[34px] px-3 text-xs"
                  }
                  disabled={togglePromoMutation.isPending}
                  onClick={() =>
                    togglePromoMutation.mutate({ id: promo.id, active: !promo.active })
                  }
                >
                  {promo.active ? "Pause" : "Activate"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

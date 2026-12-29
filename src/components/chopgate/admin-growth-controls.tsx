import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BellRing,
  Check,
  Download,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { buildCsvDocument, downloadCsvFile, pesewasToCsvGhs } from "@/lib/csv-export";
import { findOverdueUnacceptedOrders } from "@/lib/growth";
import { money } from "@/lib/money";
import {
  adminDeletePromoCodeFn,
  adminEditPromoCodeFn,
  checkVendorOrderSlaAdminFn,
  createPromoCodeAdminFn,
  sendMorningLunchReminderAdminFn,
  togglePromoCodeAdminFn,
  updateMorningReminderSettingAdminFn,
} from "@/lib/ops.functions";
import type { AdminDashboardData } from "@/lib/ops-types";
import { useIdempotencyKey } from "@/lib/idempotency";
import { reportAndFormatError } from "@/lib/user-errors";

export function AdminGrowthControls({ data }: { data: AdminDashboardData }) {
  const queryClient = useQueryClient();
  const [promoCode, setPromoCode] = useState("");
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [discountValue, setDiscountValue] = useState("5");
  const [minOrderGhs, setMinOrderGhs] = useState("20");
  const [maxUses, setMaxUses] = useState("50");
  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [editType, setEditType] = useState<"flat" | "percent">("flat");
  const [editValue, setEditValue] = useState("");
  const [editMinGhs, setEditMinGhs] = useState("");
  const [editMaxUses, setEditMaxUses] = useState("");
  const promoIdempotency = useIdempotencyKey("admin_promo");

  const overdueOrders = findOverdueUnacceptedOrders(data.orders);
  const morningEnabled = Boolean(data.settings.morningReminderEnabled ?? true);
  const promoCodes = data.promoCodes ?? [];

  const slaMutation = useMutation({
    mutationFn: () => checkVendorOrderSlaAdminFn(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      if (res.escalatedCount > 0) {
        toast.warning(`Escalated ${res.escalatedCount}: ${res.orderNumbers.join(", ")}`);
      } else {
        toast.success("No overdue orders.");
      }
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError("admin.sla-check", err, "Could not check overdue orders.", "general"),
      );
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
          idempotencyKey: promoIdempotency.getKey(),
        },
      });
    },
    onSuccess: () => {
      promoIdempotency.rotateKey();
      toast.success(`Promo ${promoCode.toUpperCase()} added.`);
      setPromoCode("");
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError("admin.create-promo", err, "Could not create promo code.", "general"),
      );
    },
  });

  const editPromoMutation = useMutation({
    mutationFn: (id: string) => {
      const rawVal = Number(editValue);
      const value = editType === "flat" ? Math.round(rawVal * 100) : Math.round(rawVal);
      const minOrderPesewas = Math.max(0, Math.round(Number(editMinGhs || 0) * 100));
      return adminEditPromoCodeFn({
        data: {
          id,
          discountType: editType,
          value,
          minOrderPesewas,
          maxUses: Math.max(0, Math.round(Number(editMaxUses || 0))),
        },
      });
    },
    onSuccess: () => {
      setEditingPromoId(null);
      toast.success("Promo updated.");
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError("admin.edit-promo", err, "Could not update promo code.", "general"),
      );
    },
  });

  const deletePromoMutation = useMutation({
    mutationFn: (id: string) => adminDeletePromoCodeFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Promo deleted.");
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError("admin.delete-promo", err, "Could not delete promo code.", "general"),
      );
    },
  });

  const togglePromoMutation = useMutation({
    mutationFn: (input: { id: string; active: boolean }) => togglePromoCodeAdminFn({ data: input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError("admin.toggle-promo", err, "Could not update promo code.", "general"),
      );
    },
  });

  const reminderToggleMutation = useMutation({
    mutationFn: (enabled: boolean) => updateMorningReminderSettingAdminFn({ data: { enabled } }),
    onSuccess: (settings) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      toast.success(
        settings.morningReminderEnabled ? "Morning reminder active." : "Reminder paused.",
      );
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError(
          "admin.reminder-setting",
          err,
          "Could not update reminder setting.",
          "general",
        ),
      );
    },
  });

  const sendReminderNowMutation = useMutation({
    mutationFn: () => sendMorningLunchReminderAdminFn(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] });
      toast.success(`Sent to ${res.sentCount ?? 0} device(s).`);
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError("admin.send-reminder", err, "Could not send reminder.", "general"),
      );
    },
  });

  return (
    <section className="space-y-4" aria-label="Operations tools and promo codes">
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="admin-panel space-y-2.5">
          <div className="admin-panel-head mb-0">
            <h3 className="admin-panel-title flex items-center gap-1.5">
              <AlertTriangle size={14} className="text-primary" />
              Kitchen SLA &amp; exports
            </h3>
            <span
              className={`admin-status-text tabular-nums ${
                overdueOrders.length > 0
                  ? "admin-status-text--danger"
                  : "admin-status-text--neutral"
              }`}
            >
              {overdueOrders.length} overdue
            </span>
          </div>
          {overdueOrders.length > 0 && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/8 px-2.5 py-1.5 text-xs font-medium text-destructive">
              {overdueOrders.map((o) => o.orderNumber).join(", ")}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="admin-icon-btn admin-icon-btn--primary"
              disabled={slaMutation.isPending}
              onClick={() => slaMutation.mutate()}
            >
              <AlertTriangle size={13} />
              {slaMutation.isPending ? "Checking…" : "Check SLA"}
            </button>
            <button
              type="button"
              className="admin-icon-btn"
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
              <Download size={13} /> Orders CSV
            </button>
            <button
              type="button"
              className="admin-icon-btn"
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
              <Download size={13} /> Payouts CSV
            </button>
          </div>
        </div>

        <div className="admin-panel space-y-2.5">
          <div className="admin-panel-head mb-0">
            <h3 className="admin-panel-title flex items-center gap-1.5">
              <BellRing size={14} className="text-primary" />
              Morning reminder
            </h3>
            <span
              className={`admin-status-text ${
                morningEnabled ? "admin-status-text--success" : "admin-status-text--neutral"
              }`}
            >
              {morningEnabled ? "Active" : "Paused"}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="admin-icon-btn"
              disabled={reminderToggleMutation.isPending}
              onClick={() => reminderToggleMutation.mutate(!morningEnabled)}
            >
              {morningEnabled ? <PauseCircle size={13} /> : <PlayCircle size={13} />}
              {morningEnabled ? "Pause" : "Enable"}
            </button>
            <button
              type="button"
              className="admin-icon-btn admin-icon-btn--primary"
              disabled={sendReminderNowMutation.isPending}
              onClick={() => sendReminderNowMutation.mutate()}
            >
              <BellRing size={13} />
              {sendReminderNowMutation.isPending ? "Sending…" : "Send now"}
            </button>
          </div>
        </div>
      </div>

      <div className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h3 className="admin-panel-title flex items-center gap-1.5">
            <Tag size={14} className="text-primary" />
            Promo codes ({promoCodes.length})
          </h3>
        </div>
        <form
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            createPromoMutation.mutate();
          }}
        >
          <input
            required
            className="admin-input uppercase"
            placeholder="Code"
            value={promoCode}
            onChange={(e) => setPromoCode(e.target.value)}
          />
          <select
            className="admin-input"
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value === "percent" ? "percent" : "flat")}
          >
            <option value="flat">Flat (GH¢)</option>
            <option value="percent">Percent (%)</option>
          </select>
          <input
            required
            type="number"
            min={1}
            step="0.5"
            className="admin-input tabular-nums"
            placeholder={discountType === "flat" ? "GH¢ off" : "% off"}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
          />
          <input
            type="number"
            min={0}
            className="admin-input tabular-nums"
            placeholder="Min GH¢"
            value={minOrderGhs}
            onChange={(e) => setMinOrderGhs(e.target.value)}
          />
          <input
            type="number"
            min={0}
            className="admin-input tabular-nums"
            placeholder="Max uses"
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value)}
          />
          <button
            type="submit"
            className="admin-icon-btn admin-icon-btn--primary"
            disabled={createPromoMutation.isPending}
          >
            <Plus size={13} /> Add
          </button>
        </form>

        {promoCodes.length > 0 && (
          <div className="admin-list">
            {promoCodes.map((promo) => {
              const isEditing = editingPromoId === promo.id;
              return (
                <div key={promo.id} className="admin-row px-3.5 py-2.5 text-xs">
                  {isEditing ? (
                    <div className="grid gap-2 sm:grid-cols-5 items-center">
                      <strong className="font-mono">{promo.code}</strong>
                      <select
                        className="admin-input"
                        value={editType}
                        onChange={(e) =>
                          setEditType(e.target.value === "percent" ? "percent" : "flat")
                        }
                      >
                        <option value="flat">Flat (GH¢)</option>
                        <option value="percent">Percent (%)</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        step="0.5"
                        className="admin-input tabular-nums"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          className="admin-input tabular-nums"
                          placeholder="Min"
                          value={editMinGhs}
                          onChange={(e) => setEditMinGhs(e.target.value)}
                        />
                        <input
                          type="number"
                          min={0}
                          className="admin-input tabular-nums"
                          placeholder="Cap"
                          value={editMaxUses}
                          onChange={(e) => setEditMaxUses(e.target.value)}
                        />
                      </div>
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--primary"
                          disabled={editPromoMutation.isPending}
                          onClick={() => editPromoMutation.mutate(promo.id)}
                        >
                          <Check size={13} /> Save
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          onClick={() => setEditingPromoId(null)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <strong className="font-mono text-foreground">{promo.code}</strong>{" "}
                        <span className="admin-hint tabular-nums">
                          ·{" "}
                          {promo.discountType === "flat"
                            ? `${money(promo.value)} off`
                            : `${promo.value}% off`}
                          {promo.minOrderPesewas > 0
                            ? ` · min ${money(promo.minOrderPesewas)}`
                            : ""}{" "}
                          · {promo.usesCount}
                          {promo.maxUses > 0 ? `/${promo.maxUses}` : ""} used
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`admin-status-text mr-1 ${
                            promo.active
                              ? "admin-status-text--success"
                              : "admin-status-text--neutral"
                          }`}
                        >
                          {promo.active ? "Active" : "Paused"}
                        </span>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          aria-label={`Edit ${promo.code}`}
                          onClick={() => {
                            setEditingPromoId(promo.id);
                            setEditType(promo.discountType);
                            setEditValue(
                              promo.discountType === "flat"
                                ? String(promo.value / 100)
                                : String(promo.value),
                            );
                            setEditMinGhs(String(promo.minOrderPesewas / 100));
                            setEditMaxUses(String(promo.maxUses));
                          }}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          disabled={togglePromoMutation.isPending}
                          onClick={() =>
                            togglePromoMutation.mutate({ id: promo.id, active: !promo.active })
                          }
                        >
                          {promo.active ? "Pause" : "Resume"}
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn admin-icon-btn--danger"
                          aria-label={`Delete ${promo.code}`}
                          disabled={deletePromoMutation.isPending}
                          onClick={() => deletePromoMutation.mutate(promo.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

import { Suspense, useState } from "react";
import { BellRing, Check, ChevronDown, Pencil, Search, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  canAdminConfirmMomo,
  canAdminModifyOrder,
  formatOrderStatusLabel,
  getAdminOrderTotalPesewas,
  getOrderStatusTone,
  isOrderTerminalCancelled,
} from "@/lib/admin-order-rules";
import { broadcastCourierSmsFn, updateAdminOrderFn } from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import { ProofOfDeliveryBadge } from "@/components/chopgate/delivery-tracker";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import type {
  AdminDashboardData,
  ConnectedOrder,
  ConnectedOrderStatus,
  RegisteredDispatchCourier,
} from "@/lib/ops-types";

const AdminBlueGatePanel = lazyWithRetry(() =>
  import("@/components/chopgate/admin-blue-gate-panel").then((m) => ({
    default: m.AdminBlueGatePanel,
  })),
);

const ORDER_STATUSES: ConnectedOrderStatus[] = [
  "awaiting_payment",
  "placed",
  "accepted",
  "preparing",
  "ready",
  "picked_up",
  "at_gate",
  "delivered",
  "cancelled",
  "locked",
];

export type OrderDeleteTarget = {
  id: string;
  orderNumber: string;
  vendorName: string;
};

export function AdminOrderRow({
  order,
  couriers,
  expanded,
  onToggle,
  onRefresh,
  onRequestDelete,
}: {
  order: ConnectedOrder;
  couriers: RegisteredDispatchCourier[];
  expanded: boolean;
  onToggle: () => void;
  onRefresh: () => Promise<void>;
  onRequestDelete: (target: OrderDeleteTarget) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [dropDraft, setDropDraft] = useState(order.dropPoint);
  const [phoneDraft, setPhoneDraft] = useState(order.deliveryContactPhone || order.customerPhone);
  const [notesDraft, setNotesDraft] = useState(order.notes);

  const isCancelled = isOrderTerminalCancelled(order);
  const canModify = canAdminModifyOrder(order);
  const canConfirmMomo = canAdminConfirmMomo(order);
  const statusTone = getOrderStatusTone(order.status);
  const totalPesewas = getAdminOrderTotalPesewas(order);

  const runUpdate = async (
    payload: Parameters<typeof updateAdminOrderFn>[0]["data"],
    successMsg: string,
  ) => {
    setBusy(true);
    try {
      await updateAdminOrderFn({ data: payload });
      await onRefresh();
      toast.success(successMsg);
      return true;
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.update-order", err, "Could not update order.", "general"),
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-row">
      <button
        type="button"
        className="admin-row-trigger"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <strong className="cg-mono-num shrink-0 text-foreground">{order.orderNumber}</strong>
          <span className="truncate font-medium text-foreground">{order.vendorName}</span>
          <span className="admin-hint hidden truncate sm:inline">· {order.customerName}</span>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs">
          <span className="cg-mono-num font-semibold text-foreground">{money(totalPesewas)}</span>
          <span className={`admin-status-text admin-status-text--${statusTone}`}>
            {formatOrderStatusLabel(order.status)}
          </span>
          <ChevronDown
            size={14}
            className={`text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {expanded && (
        <div className="admin-row-body space-y-3 text-xs">
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <span className="admin-hint block">Customer</span>
              <strong className="text-foreground">{order.customerName}</strong>
              <span className="admin-hint block">
                {order.deliveryContactPhone || order.customerPhone || "—"}
              </span>
            </div>
            <div>
              <span className="admin-hint block">
                {order.deliveryType === "office" ? "Office" : "Handover"}
              </span>
              <strong className="text-foreground">{order.dropPoint}</strong>
              <span className="admin-hint block">
                Code <strong className="cg-mono-num text-foreground">{order.handoverCode}</strong> ·{" "}
                {order.assignedCourierName || "Unclaimed"}
              </span>
            </div>
            <div>
              <span className="admin-hint block">Payment</span>
              <strong className="text-foreground">
                {order.paymentProvider === "korapay"
                  ? order.momoConfirmed
                    ? "Moolre paid"
                    : "Moolre pending"
                  : `${order.paymentMode.toUpperCase()}${
                      order.paymentMode === "momo"
                        ? order.momoConfirmed
                          ? " · Confirmed"
                          : " · Unconfirmed"
                        : ""
                    }`}
              </strong>
              <span className="admin-hint block">
                Food {money(order.foodTotalPesewas)} · Del {money(order.deliveryFeePesewas)}
              </span>
            </div>
          </div>

          {order.items.length > 0 && (
            <div className="admin-hint">
              {order.items.map((it) => `${it.quantity}× ${it.name}`).join(" · ")}
              {order.notes ? ` · Note: ${order.notes}` : ""}
            </div>
          )}

          {order.deliveryProofMethod && (
            <div className="flex items-center gap-2">
              <span className="admin-hint">Proof</span>
              <ProofOfDeliveryBadge
                method={order.deliveryProofMethod}
                photoUrl={order.deliveryProofPhotoUrl}
                note={order.deliveryProofNote}
                orderNumber={order.orderNumber}
                compact
              />
            </div>
          )}

          {isCancelled ? (
            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
              <span className="admin-hint">Cancelled · final</span>
              <button
                type="button"
                className="admin-icon-btn admin-icon-btn--danger"
                aria-label={`Delete order ${order.orderNumber}`}
                onClick={() =>
                  onRequestDelete({
                    id: order.id,
                    orderNumber: order.orderNumber,
                    vendorName: order.vendorName,
                  })
                }
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
          ) : (
            <>
              {editing && (
                <div className="grid gap-2 rounded-lg border border-border bg-card p-2.5 sm:grid-cols-3">
                  <input
                    className="admin-input"
                    aria-label="Drop point"
                    placeholder="Drop point"
                    value={dropDraft}
                    onChange={(e) => setDropDraft(e.target.value)}
                  />
                  <input
                    className="admin-input"
                    aria-label="Contact phone"
                    placeholder="Contact phone"
                    value={phoneDraft}
                    onChange={(e) => setPhoneDraft(e.target.value)}
                  />
                  <input
                    className="admin-input"
                    aria-label="Order notes"
                    placeholder="Notes"
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                  />
                  <div className="sm:col-span-3 flex justify-end gap-1.5">
                    <button
                      type="button"
                      className="admin-icon-btn admin-icon-btn--primary"
                      disabled={busy}
                      onClick={async () => {
                        const ok = await runUpdate(
                          {
                            orderId: order.id,
                            dropPoint: dropDraft.trim(),
                            deliveryContactPhone: phoneDraft.trim(),
                            notes: notesDraft.trim(),
                          },
                          `${order.orderNumber} updated.`,
                        );
                        if (ok) setEditing(false);
                      }}
                    >
                      <Check size={12} /> Save
                    </button>
                    <button
                      type="button"
                      className="admin-icon-btn"
                      onClick={() => setEditing(false)}
                    >
                      <X size={12} /> Cancel
                    </button>
                  </div>
                </div>
              )}

              {canModify && (
                <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
                  <select
                    className="admin-input w-auto min-w-[155px]"
                    aria-label={`Assign courier for ${order.orderNumber}`}
                    value={order.assignedCourierId ?? ""}
                    disabled={busy}
                    onChange={(e) =>
                      void runUpdate(
                        { orderId: order.id, assignedCourierId: e.target.value || null },
                        `Courier updated on ${order.orderNumber}.`,
                      )
                    }
                  >
                    <option value="">Unclaimed</option>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>

                  <select
                    className="admin-input w-auto min-w-[135px]"
                    aria-label={`Override status for ${order.orderNumber}`}
                    value={order.status}
                    disabled={busy}
                    onChange={(e) =>
                      void runUpdate(
                        {
                          orderId: order.id,
                          status: e.target.value as ConnectedOrderStatus,
                        },
                        `${order.orderNumber} updated.`,
                      )
                    }
                  >
                    {ORDER_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {formatOrderStatusLabel(st)}
                      </option>
                    ))}
                  </select>

                  {canConfirmMomo && (
                    <button
                      type="button"
                      className="admin-icon-btn admin-icon-btn--primary"
                      disabled={busy}
                      onClick={() =>
                        void runUpdate(
                          { orderId: order.id, momoConfirmed: true },
                          `MoMo confirmed for ${order.orderNumber}.`,
                        )
                      }
                    >
                      <Check size={12} /> Confirm MoMo
                    </button>
                  )}

                  {order.status === "locked" && (
                    <button
                      type="button"
                      className="admin-icon-btn admin-icon-btn--primary"
                      disabled={busy}
                      onClick={() =>
                        void runUpdate(
                          {
                            orderId: order.id,
                            status: "at_gate",
                            reason: "Admin unlocked 3-strike handover.",
                          },
                          `${order.orderNumber} unlocked.`,
                        )
                      }
                    >
                      Unlock
                    </button>
                  )}

                  <button
                    type="button"
                    className="admin-icon-btn"
                    onClick={() => {
                      setDropDraft(order.dropPoint);
                      setPhoneDraft(order.deliveryContactPhone || order.customerPhone);
                      setNotesDraft(order.notes);
                      setEditing((v) => !v);
                    }}
                  >
                    <Pencil size={12} /> Edit
                  </button>

                  <button
                    type="button"
                    className="admin-icon-btn"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const alert = await broadcastCourierSmsFn({ data: { orderId: order.id } });
                        await onRefresh();
                        toast.success(`SMS sent to ${alert.recipientCount} courier(s).`);
                      } catch (err) {
                        toast.error(
                          reportAndFormatError(
                            "admin.resend-sms",
                            err,
                            "Could not send SMS.",
                            "general",
                          ),
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <BellRing size={12} /> SMS
                  </button>

                  <button
                    type="button"
                    className="admin-icon-btn admin-icon-btn--danger ml-auto"
                    aria-label={`Delete order ${order.orderNumber}`}
                    onClick={() =>
                      onRequestDelete({
                        id: order.id,
                        orderNumber: order.orderNumber,
                        vendorName: order.vendorName,
                      })
                    }
                  >
                    <Trash2 size={12} /> Delete
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function AdminOrdersSection({
  data,
  orderSearch,
  onOrderSearchChange,
  backupCourierDraft,
  onBackupCourierDraftChange,
  savingBackupCourier,
  onSavingBackupCourierChange,
  runningEscalationSweep,
  onRunningEscalationSweepChange,
  onRefresh,
  onRequestDeleteOrder,
}: {
  data: AdminDashboardData;
  orderSearch: string;
  onOrderSearchChange: (v: string) => void;
  backupCourierDraft: string;
  onBackupCourierDraftChange: (v: string) => void;
  savingBackupCourier: boolean;
  onSavingBackupCourierChange: (v: boolean) => void;
  runningEscalationSweep: boolean;
  onRunningEscalationSweepChange: (v: boolean) => void;
  onRefresh: () => Promise<void>;
  onRequestDeleteOrder: (target: OrderDeleteTarget) => void;
}) {
  const [filter, setFilter] = useState<
    "all" | "live" | "unclaimed" | "momo" | "at_gate" | "delivered" | "cancelled"
  >("all");
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [expandedSmsId, setExpandedSmsId] = useState<string | null>(null);
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [sendingBroadcast, setSendingBroadcast] = useState(false);

  const { orders, couriers, finances, smsAlerts } = data;
  const activeCourierCount = couriers.filter((c) => c.status === "active" && c.phone).length;
  const cancelledCount = orders.filter((o) => o.status === "cancelled").length;

  const filteredOrders = orders.filter((o) => {
    const matchesText =
      !orderSearch ||
      `${o.orderNumber} ${o.customerName} ${o.customerPhone} ${o.vendorName} ${o.dropPoint}`
        .toLowerCase()
        .includes(orderSearch.toLowerCase());
    if (!matchesText) return false;
    if (filter === "live") {
      return [
        "placed",
        "awaiting_payment",
        "accepted",
        "preparing",
        "ready",
        "picked_up",
        "at_gate",
      ].includes(o.status);
    }
    if (filter === "unclaimed") {
      return !o.assignedCourierId && o.status !== "delivered" && o.status !== "cancelled";
    }
    if (filter === "momo") {
      return o.paymentMode === "momo" && !o.momoConfirmed && o.status !== "cancelled";
    }
    if (filter === "at_gate") return o.status === "at_gate";
    if (filter === "delivered") return o.status === "delivered";
    if (filter === "cancelled") return o.status === "cancelled" || o.status === "locked";
    return true;
  });

  return (
    <div className="admin-shell-stack">
      <section className="admin-crimson-card space-y-3" aria-label="Order summary">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="admin-crimson-stats flex-1">
            <div>
              <span className="admin-crimson-stat-label">Live</span>
              <span className="admin-crimson-stat-value">{finances.ongoingOrders}</span>
            </div>
            <div>
              <span className="admin-crimson-stat-label">Unclaimed</span>
              <span className="admin-crimson-stat-value">{finances.unclaimedOrders}</span>
            </div>
            <div>
              <span className="admin-crimson-stat-label">Awaiting MoMo</span>
              <span className="admin-crimson-stat-value">{finances.awaitingMomoOrders}</span>
            </div>
            <div>
              <span className="admin-crimson-stat-label">Cancelled</span>
              <span className="admin-crimson-stat-value">{cancelledCount}</span>
            </div>
          </div>
          <button
            type="button"
            className="admin-crimson-btn admin-crimson-btn--gold shrink-0"
            onClick={() => setShowBroadcast((v) => !v)}
          >
            <BellRing size={13} />
            {showBroadcast ? "Close SMS" : `Broadcast SMS (${activeCourierCount})`}
          </button>
        </div>

        {showBroadcast && (
          <div className="flex flex-wrap gap-2 border-t border-white/15 pt-3">
            <input
              className="admin-input flex-1 min-w-[200px] bg-white/95 text-foreground"
              value={broadcastMessage}
              onChange={(e) => setBroadcastMessage(e.target.value)}
              placeholder="Message all active couriers..."
              aria-label="Courier SMS broadcast message"
            />
            <button
              type="button"
              className="admin-crimson-btn admin-crimson-btn--gold"
              disabled={sendingBroadcast || broadcastMessage.trim().length < 5}
              onClick={async () => {
                setSendingBroadcast(true);
                try {
                  const alert = await broadcastCourierSmsFn({
                    data: { customMessage: broadcastMessage.trim() },
                  });
                  setBroadcastMessage("");
                  setShowBroadcast(false);
                  await onRefresh();
                  toast.success(`SMS sent to ${alert.recipientCount} courier(s).`);
                } catch (err) {
                  toast.error(
                    reportAndFormatError(
                      "admin.sms-broadcast",
                      err,
                      "Could not send SMS broadcast.",
                      "general",
                    ),
                  );
                } finally {
                  setSendingBroadcast(false);
                }
              }}
            >
              <Send size={13} />
              {sendingBroadcast ? "Sending…" : "Send"}
            </button>
          </div>
        )}
      </section>

      <section className="admin-panel space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            {[
              { id: "all" as const, label: `All (${orders.length})` },
              { id: "live" as const, label: `Live (${finances.ongoingOrders})` },
              { id: "unclaimed" as const, label: `Unclaimed (${finances.unclaimedOrders})` },
              { id: "momo" as const, label: `MoMo (${finances.awaitingMomoOrders})` },
              { id: "at_gate" as const, label: "At drop" },
              { id: "delivered" as const, label: `Delivered (${finances.deliveredOrders})` },
              { id: "cancelled" as const, label: `Cancelled (${cancelledCount})` },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`min-h-[30px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                  filter === chip.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 min-w-[200px]">
            <Search size={13} className="text-muted-foreground" />
            <input
              className="w-full bg-transparent text-xs outline-none"
              placeholder="Search order, vendor, phone..."
              value={orderSearch}
              onChange={(e) => onOrderSearchChange(e.target.value)}
            />
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <p className="admin-hint py-4 text-center">No matching orders.</p>
        ) : (
          <div className="admin-list">
            {filteredOrders.map((o) => (
              <AdminOrderRow
                key={o.id}
                order={o}
                couriers={couriers}
                expanded={expandedOrderId === o.id}
                onToggle={() => setExpandedOrderId((prev) => (prev === o.id ? null : o.id))}
                onRefresh={onRefresh}
                onRequestDelete={onRequestDeleteOrder}
              />
            ))}
          </div>
        )}
      </section>

      {((data.blueGatePickups?.length ?? 0) > 0 || couriers.length > 0) && (
        <Suspense fallback={<div className="admin-hint py-2">Loading pickups…</div>}>
          <AdminBlueGatePanel
            blueGatePickups={data.blueGatePickups ?? []}
            couriers={couriers}
            backupCourierDraft={backupCourierDraft}
            onBackupCourierDraftChange={onBackupCourierDraftChange}
            backupCourierPhone={data.settings.backupCourierPhone ?? ""}
            savingBackupCourier={savingBackupCourier}
            onSavingBackupCourierChange={onSavingBackupCourierChange}
            runningEscalationSweep={runningEscalationSweep}
            onRunningEscalationSweepChange={onRunningEscalationSweepChange}
            onRefresh={onRefresh}
          />
        </Suspense>
      )}

      {(data.courierTips?.length ?? 0) > 0 && (
        <section className="admin-panel space-y-2.5">
          <div className="admin-panel-head mb-0">
            <h2 className="admin-panel-title">Courier tips ({data.courierTips?.length ?? 0})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-1.5 pr-3">Order</th>
                  <th className="py-1.5 pr-3">Courier</th>
                  <th className="py-1.5 pr-3">Amount</th>
                  <th className="py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {(data.courierTips ?? []).slice(0, 15).map((tip) => (
                  <tr key={tip.id} className="border-b border-border/50">
                    <td className="py-1.5 pr-3 font-mono font-bold">{tip.orderNumber}</td>
                    <td className="py-1.5 pr-3">
                      {tip.courierName} <span className="admin-hint">({tip.courierPhone})</span>
                    </td>
                    <td className="py-1.5 pr-3 font-semibold tabular-nums">
                      {money(tip.amountPesewas)}
                    </td>
                    <td className="py-1.5 capitalize">{tip.status.replaceAll("_", " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {smsAlerts.length > 0 && (
        <section className="admin-panel space-y-2.5">
          <div className="admin-panel-head mb-0">
            <h2 className="admin-panel-title">SMS log ({smsAlerts.length})</h2>
          </div>
          <div className="admin-list">
            {smsAlerts.slice(0, 20).map((a) => {
              const isOpen = expandedSmsId === a.id;
              return (
                <div key={a.id} className="admin-row">
                  <button
                    type="button"
                    className="admin-row-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedSmsId(isOpen ? null : a.id)}
                  >
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <strong className="cg-mono-num shrink-0 text-foreground">
                        {a.orderNumber}
                      </strong>
                      <span className="truncate text-muted-foreground">{a.message}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      <span className="admin-hint tabular-nums">{a.recipientCount} sent</span>
                      <ChevronDown
                        size={14}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>
                  {isOpen && (
                    <div className="admin-row-body space-y-1 text-xs">
                      <p className="text-foreground">{a.message}</p>
                      <div className="admin-hint">
                        {a.recipientsMasked.join(", ")}
                        {a.providerMessage ? ` · ${a.providerMessage}` : ""}
                        {typeof a.creditLeft === "number" ? ` · ${a.creditLeft} credits` : ""}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

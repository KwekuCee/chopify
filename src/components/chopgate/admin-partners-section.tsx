import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Ban,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  MapPin,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { isCourierBondEligible, money } from "@/lib/money";
import {
  addDispatchCourierPhoneFn,
  adminEditCourierFn,
  adminEditCustomerFn,
  adminEditVendorFn,
  deleteHandoverPointFn,
  manageCourierSecurityFn,
  updateAdminSettingsFn,
  updatePartnerManagementFn,
  upsertHandoverPointFn,
} from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import type {
  ConnectedOrder,
  CourierBondEntry,
  HandoverPoint,
  MomoNetwork,
  OpsSettings,
  RegisteredCustomerSummary,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
  VendorPayoutMode,
} from "@/lib/ops-types";

/* -------------------------------- Handover Points -------------------------------- */

export function AdminHandoverSection({
  settings,
  handoverPoints,
  onRefresh,
}: {
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  onRefresh: () => Promise<void>;
}) {
  const [officeNote, setOfficeNote] = useState(settings.officeDeliveryNote);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [instructions, setInstructions] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setEditingId(null);
    setShowAdd(false);
    setName("");
    setArea("");
    setInstructions("");
    setActive(true);
  };

  const openEdit = (hp: HandoverPoint) => {
    setEditingId(hp.id);
    setShowAdd(true);
    setName(hp.name);
    setArea(hp.area);
    setInstructions(hp.instructions);
    setActive(hp.active);
  };

  const handleSave = async () => {
    if (name.trim().length < 3) {
      toast.error("Enter a handover point name.");
      return;
    }
    setSaving(true);
    try {
      await upsertHandoverPointFn({
        data: {
          ...(editingId ? { id: editingId } : {}),
          name: name.trim(),
          area: area.trim() || "Accra Central",
          instructions: instructions.trim(),
          active,
        },
      });
      await onRefresh();
      toast.success(editingId ? "Point updated." : "Point added.");
      resetForm();
    } catch (err) {
      toast.error(
        reportAndFormatError("admin.save-handover", err, "Could not save point.", "general"),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-shell-stack">
      <section className="admin-panel space-y-2.5">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title flex items-center gap-1.5">
            <Building2 size={14} className="text-primary" />
            Office delivery
          </h2>
          <button
            type="button"
            className={
              settings.allowOfficeDelivery
                ? "admin-icon-btn admin-icon-btn--primary"
                : "admin-icon-btn"
            }
            onClick={async () => {
              try {
                await updateAdminSettingsFn({
                  data: { allowOfficeDelivery: !settings.allowOfficeDelivery },
                });
                await onRefresh();
                toast.success(
                  !settings.allowOfficeDelivery ? "Office delivery on." : "Office delivery off.",
                );
              } catch (err) {
                toast.error(
                  reportAndFormatError("admin.office-toggle", err, "Could not update.", "general"),
                );
              }
            }}
          >
            {settings.allowOfficeDelivery ? "Enabled" : "Disabled"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            className="admin-input flex-1 min-w-[200px]"
            value={officeNote}
            onChange={(e) => setOfficeNote(e.target.value)}
            placeholder="Checkout guidance for office delivery..."
            aria-label="Office delivery guidance"
          />
          <button
            type="button"
            className="admin-icon-btn"
            onClick={async () => {
              try {
                await updateAdminSettingsFn({ data: { officeDeliveryNote: officeNote } });
                await onRefresh();
                toast.success("Guidance saved.");
              } catch (err) {
                toast.error(
                  reportAndFormatError("admin.office-note", err, "Could not save.", "general"),
                );
              }
            }}
          >
            Save
          </button>
        </div>
      </section>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title flex items-center gap-1.5">
            <MapPin size={14} className="text-primary" />
            Handover points ({handoverPoints.length})
          </h2>
          <button
            type="button"
            className="admin-icon-btn admin-icon-btn--primary"
            onClick={() => {
              if (showAdd) {
                resetForm();
              } else {
                setShowAdd(true);
              }
            }}
          >
            {showAdd ? <X size={13} /> : <Plus size={13} />}
            {showAdd ? "Close" : "Add point"}
          </button>
        </div>

        {showAdd && (
          <div className="rounded-xl border border-border bg-background p-3 space-y-2.5">
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                className="admin-input"
                placeholder="Point name (e.g. Main Gate)"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                className="admin-input"
                placeholder="Zone / Area"
                value={area}
                onChange={(e) => setArea(e.target.value)}
              />
            </div>
            <input
              className="admin-input"
              placeholder="Meeting instructions..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                Active at checkout
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className="admin-icon-btn admin-icon-btn--primary"
                  disabled={saving}
                  onClick={() => void handleSave()}
                >
                  <Check size={12} /> {saving ? "Saving…" : editingId ? "Save" : "Add"}
                </button>
                <button type="button" className="admin-icon-btn" onClick={resetForm}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="admin-list">
          {handoverPoints.map((hp) => {
            const isOpen = expandedId === hp.id;
            return (
              <div key={hp.id} className="admin-row">
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : hp.id)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="truncate text-foreground">{hp.name}</strong>
                    <span className="admin-hint hidden truncate sm:inline">· {hp.area}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span
                      className={`admin-status-text ${
                        hp.active ? "admin-status-text--success" : "admin-status-text--neutral"
                      }`}
                    >
                      {hp.active ? "Active" : "Paused"}
                    </span>
                    <ChevronDown
                      size={14}
                      className={`text-muted-foreground transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>
                {isOpen && (
                  <div className="admin-row-body space-y-2.5 text-xs">
                    <p className="text-foreground">{hp.instructions || "No instructions set."}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className="admin-icon-btn" onClick={() => openEdit(hp)}>
                        <Pencil size={12} /> Edit
                      </button>
                      <button
                        type="button"
                        className="admin-icon-btn"
                        onClick={async () => {
                          try {
                            await upsertHandoverPointFn({
                              data: {
                                id: hp.id,
                                name: hp.name,
                                area: hp.area,
                                instructions: hp.instructions,
                                active: !hp.active,
                              },
                            });
                            await onRefresh();
                            toast.success(`${hp.name} ${!hp.active ? "active" : "paused"}.`);
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.toggle-handover",
                                err,
                                "Could not update point.",
                                "general",
                              ),
                            );
                          }
                        }}
                      >
                        {hp.active ? "Pause" : "Activate"}
                      </button>
                      <button
                        type="button"
                        className="admin-icon-btn admin-icon-btn--danger ml-auto"
                        onClick={async () => {
                          try {
                            await deleteHandoverPointFn({ data: { id: hp.id } });
                            await onRefresh();
                            toast.success(`${hp.name} removed.`);
                          } catch (err) {
                            toast.error(
                              reportAndFormatError(
                                "admin.delete-handover",
                                err,
                                "Cannot remove point.",
                                "general",
                              ),
                            );
                          }
                        }}
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------- Vendors -------------------------------- */

export function AdminVendorsSection({
  vendors,
  onRefresh,
  onRequestDeleteVendor,
}: {
  vendors: RegisteredVendorSummary[];
  onRefresh: () => Promise<void>;
  onRequestDeleteVendor: (target: { id: string; name: string }) => void;
}) {
  const queryClient = useQueryClient();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    shopName: "",
    ownerName: "",
    phone: "",
    cuisine: "",
    shopAddress: "",
    momoNumber: "",
    momoNetwork: "mtn" as MomoNetwork,
    commissionBps: 1000,
    payoutMode: "instant_momo" as VendorPayoutMode,
  });

  const startEdit = (v: RegisteredVendorSummary) => {
    setEditingId(v.id);
    setDraft({
      shopName: v.name,
      ownerName: v.ownerName,
      phone: v.phone,
      cuisine: v.cuisine,
      shopAddress: v.shopAddress,
      momoNumber: v.momoNumber,
      momoNetwork: (v.momoNetwork || "mtn") as MomoNetwork,
      commissionBps: v.commissionBps,
      payoutMode: v.payoutMode,
    });
  };

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Vendors ({vendors.length})</h2>
      </div>

      {vendors.length === 0 ? (
        <p className="admin-hint">No vendors yet.</p>
      ) : (
        <div className="admin-list">
          {vendors.map((v) => {
            const isOpen = expandedId === v.id;
            const isEditing = editingId === v.id;
            const isBusy = busyId === v.id;
            const statusTone =
              v.status === "active"
                ? "admin-status-text--success"
                : v.status === "pending"
                  ? "admin-status-text--warning"
                  : "admin-status-text--neutral";
            return (
              <div key={v.id} className="admin-row">
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : v.id)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="truncate text-foreground">{v.name}</strong>
                    <span className="admin-hint hidden truncate sm:inline">
                      · {v.cuisine} · {v.commissionBps / 100}%
                    </span>
                    {(v.ratingCount ?? 0) > 0 && v.ratingAverage != null && (
                      <span className="hidden items-center gap-0.5 text-[11px] font-semibold text-amber-600 md:inline-flex">
                        <Star size={11} fill="currentColor" />
                        {v.ratingAverage.toFixed(1)}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className={`admin-status-text capitalize ${statusTone}`}>
                      {v.status === "active" ? "Online" : v.status}
                    </span>
                    <ChevronDown
                      size={14}
                      className={`text-muted-foreground transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>

                {isOpen && (
                  <div className="admin-row-body space-y-3 text-xs">
                    {isEditing ? (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        <input
                          className="admin-input"
                          placeholder="Shop name"
                          value={draft.shopName}
                          onChange={(e) => setDraft((d) => ({ ...d, shopName: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Owner name"
                          value={draft.ownerName}
                          onChange={(e) => setDraft((d) => ({ ...d, ownerName: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Phone"
                          value={draft.phone}
                          onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Cuisine"
                          value={draft.cuisine}
                          onChange={(e) => setDraft((d) => ({ ...d, cuisine: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Shop address"
                          value={draft.shopAddress}
                          onChange={(e) => setDraft((d) => ({ ...d, shopAddress: e.target.value }))}
                        />
                        <div className="flex gap-1.5">
                          <input
                            className="admin-input flex-1"
                            placeholder="MoMo number"
                            value={draft.momoNumber}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, momoNumber: e.target.value }))
                            }
                          />
                          <select
                            className="admin-input w-24"
                            value={draft.momoNetwork}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                momoNetwork: e.target.value as MomoNetwork,
                              }))
                            }
                          >
                            <option value="mtn">MTN</option>
                            <option value="telecel">Telecel</option>
                            <option value="airteltigo">AT</option>
                          </select>
                        </div>
                        <select
                          className="admin-input"
                          value={draft.commissionBps}
                          onChange={(e) =>
                            setDraft((d) => ({ ...d, commissionBps: Number(e.target.value) }))
                          }
                        >
                          <option value={800}>8% commission</option>
                          <option value={1000}>10% commission</option>
                          <option value={1200}>12% commission</option>
                          <option value={1500}>15% commission</option>
                        </select>
                        <select
                          className="admin-input"
                          value={draft.payoutMode}
                          onChange={(e) =>
                            setDraft((d) => ({
                              ...d,
                              payoutMode: e.target.value as VendorPayoutMode,
                            }))
                          }
                        >
                          <option value="instant_momo">Instant MoMo</option>
                          <option value="korapay_next_day">Moolre next-day</option>
                        </select>
                        <div className="flex justify-end gap-1.5 items-center">
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--primary"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(v.id);
                              try {
                                await adminEditVendorFn({
                                  data: { vendorId: v.id, ...draft },
                                });
                                await Promise.all([
                                  onRefresh(),
                                  queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                                ]);
                                setEditingId(null);
                                toast.success(`${draft.shopName || v.name} saved.`);
                              } catch (err) {
                                toast.error(
                                  reportAndFormatError(
                                    "admin.edit-vendor",
                                    err,
                                    "Could not save vendor.",
                                    "general",
                                  ),
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <Check size={12} /> Save
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn"
                            onClick={() => setEditingId(null)}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div>
                            <span className="admin-hint block">Owner &amp; Phone</span>
                            <strong>{v.ownerName}</strong> · {v.phone || "—"}
                          </div>
                          <div>
                            <span className="admin-hint block">MoMo &amp; Payout</span>
                            <strong>{v.momoNumber || "—"}</strong>{" "}
                            <span className="admin-hint">
                              ({v.payoutMode === "instant_momo" ? "Instant" : "Next-day"})
                            </span>
                          </div>
                          <div>
                            <span className="admin-hint block">Location &amp; Cert</span>
                            {v.shopAddress || "—"} · {v.hygieneCertNumber || "—"}
                            {v.hygieneCertUrl &&
                              (v.hygieneCertUrl.startsWith("https://") ||
                                v.hygieneCertUrl.startsWith("http://")) && (
                                <a
                                  href={v.hygieneCertUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="ml-2 inline-block text-xs font-bold text-primary underline"
                                >
                                  View cert
                                </a>
                              )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span
                            className={`rounded-full px-2 py-0.5 font-bold ${
                              v.holidayMode
                                ? "bg-amber-500/15 text-amber-800"
                                : v.ordersPaused
                                  ? "bg-muted text-muted-foreground"
                                  : v.busyMode
                                    ? "bg-amber-500/15 text-amber-800"
                                    : "bg-emerald-500/15 text-emerald-800"
                            }`}
                          >
                            {v.holidayMode
                              ? `Holiday${v.holidayUntil ? ` until ${v.holidayUntil}` : ""}`
                              : v.ordersPaused
                                ? "Paused by vendor"
                                : v.busyMode
                                  ? "Busy mode"
                                  : "Open"}
                          </span>
                          <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground tabular-nums">
                            Prep {v.prepMinutes ?? 25}m
                            {v.maxActiveOrders ? ` · Max ${v.maxActiveOrders} active` : ""}
                            {v.maxPlatesPerBatch ? ` · Cap ${v.maxPlatesPerBatch} plates` : ""}
                          </span>
                          <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground tabular-nums">
                            Min {money(v.minOrderPesewas ?? 0)} · Pack{" "}
                            {money(v.defaultPackagingFeePesewas ?? 0)}
                          </span>
                          <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground tabular-nums">
                            {v.activePromosCount ?? 0} promos · {v.activeAddonsCount ?? 0} add-ons ·{" "}
                            {v.staffCount ?? 0} staff
                          </span>
                          {v.autoPauseMinutes ? (
                            <span className="rounded-full bg-muted px-2 py-0.5 font-semibold text-foreground tabular-nums">
                              Auto-pause {v.autoPauseMinutes}m
                            </span>
                          ) : null}
                        </div>

                        {(v.landmarkNote || v.handoverInstructions) && (
                          <div className="rounded-lg bg-muted/60 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                            {v.landmarkNote ? <span>Landmark: {v.landmarkNote}</span> : null}
                            {v.landmarkNote && v.handoverInstructions ? " · " : ""}
                            {v.handoverInstructions ? (
                              <span>Handover: {v.handoverInstructions}</span>
                            ) : null}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
                          <button
                            type="button"
                            className="admin-icon-btn"
                            onClick={() => startEdit(v)}
                          >
                            <Pencil size={12} /> Edit
                          </button>

                          {v.status !== "active" ? (
                            <button
                              type="button"
                              className="admin-icon-btn admin-icon-btn--primary"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyId(v.id);
                                try {
                                  await updatePartnerManagementFn({
                                    data: {
                                      partnerId: v.id,
                                      partnerKind: "vendor",
                                      status: "active",
                                    },
                                  });
                                  await Promise.all([
                                    onRefresh(),
                                    queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                                  ]);
                                  toast.success(`${v.name} active.`);
                                } catch (err) {
                                  toast.error(
                                    reportAndFormatError(
                                      "admin.activate-vendor",
                                      err,
                                      "Could not activate vendor.",
                                      "general",
                                    ),
                                  );
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                            >
                              <PlayCircle size={12} /> Activate
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="admin-icon-btn"
                              disabled={isBusy}
                              onClick={async () => {
                                setBusyId(v.id);
                                try {
                                  await updatePartnerManagementFn({
                                    data: {
                                      partnerId: v.id,
                                      partnerKind: "vendor",
                                      status: "paused",
                                    },
                                  });
                                  await Promise.all([
                                    onRefresh(),
                                    queryClient.invalidateQueries({ queryKey: ["catalog"] }),
                                  ]);
                                  toast.info(`${v.name} paused.`);
                                } catch (err) {
                                  toast.error(
                                    reportAndFormatError(
                                      "admin.pause-vendor",
                                      err,
                                      "Could not pause vendor.",
                                      "general",
                                    ),
                                  );
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                            >
                              <PauseCircle size={12} /> Pause
                            </button>
                          )}

                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--danger ml-auto"
                            aria-label={`Delete vendor ${v.name}`}
                            onClick={() => onRequestDeleteVendor({ id: v.id, name: v.name })}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* -------------------------------- Couriers -------------------------------- */

export function AdminCouriersSection({
  couriers,
  orders,
  settings,
  courierBondLedger,
  securityBusyCourierId,
  onRunCourierSecurityAction,
  onRefresh,
  onRequestDeleteCourier,
}: {
  couriers: RegisteredDispatchCourier[];
  orders: ConnectedOrder[];
  settings: OpsSettings;
  courierBondLedger: CourierBondEntry[];
  securityBusyCourierId: string | null;
  onRunCourierSecurityAction: (
    payload: Parameters<typeof manageCourierSecurityFn>[0]["data"],
    successMessage: string,
  ) => Promise<void>;
  onRefresh: () => Promise<void>;
  onRequestDeleteCourier: (target: { id: string; name: string }) => void;
}) {
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newZone, setNewZone] = useState("Parliament House");
  const [adding, setAdding] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editDraft, setEditDraft] = useState({
    fullName: "",
    phone: "",
    preferredZone: "",
    vehicleType: "motorbike" as "bicycle" | "motorbike" | "walking",
    plateNumber: "",
  });
  const [slashCourierId, setSlashCourierId] = useState<string | null>(null);
  const [slashAmount, setSlashAmount] = useState("100");
  const [slashReason, setSlashReason] = useState("");
  const [showLedger, setShowLedger] = useState(false);
  const [copiedIdKey, setCopiedIdKey] = useState<string | null>(null);
  const [niaCheckedByCourier, setNiaCheckedByCourier] = useState<Record<string, boolean>>({});

  const copyGhanaCard = async (courierId: string, cardId: string) => {
    if (!cardId || cardId === "—") return;
    try {
      await navigator.clipboard.writeText(cardId);
      setCopiedIdKey(courierId);
      toast.success(`Ghana Card ID copied: ${cardId}`);
      window.setTimeout(() => {
        setCopiedIdKey((prev) => (prev === courierId ? null : prev));
      }, 2000);
    } catch {
      toast.error("Could not copy Ghana Card ID.");
    }
  };

  return (
    <div className="admin-shell-stack">
      <section className="admin-panel space-y-2.5">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">Add courier</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <input
            className="admin-input"
            placeholder="Full name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <input
            className="admin-input"
            placeholder="Mobile (024...)"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
          />
          <input
            className="admin-input"
            placeholder="Zone"
            value={newZone}
            onChange={(e) => setNewZone(e.target.value)}
          />
          <button
            type="button"
            className="admin-icon-btn admin-icon-btn--primary"
            disabled={adding || !newName.trim() || !newPhone.trim()}
            onClick={async () => {
              setAdding(true);
              try {
                await addDispatchCourierPhoneFn({
                  data: { fullName: newName, phone: newPhone, preferredZone: newZone },
                });
                setNewName("");
                setNewPhone("");
                await onRefresh();
                toast.success("Courier added.");
              } catch (err) {
                toast.error(
                  reportAndFormatError(
                    "admin.add-courier",
                    err,
                    "Could not add courier.",
                    "general",
                  ),
                );
              } finally {
                setAdding(false);
              }
            }}
          >
            <Plus size={13} /> {adding ? "Adding…" : "Add"}
          </button>
        </div>
      </section>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title">Couriers ({couriers.length})</h2>
        </div>
        {couriers.length === 0 ? (
          <p className="admin-hint">No couriers yet.</p>
        ) : (
          <div className="admin-list">
            {couriers.map((c) => {
              const isOpen = expandedId === c.id;
              const isEditing = editingId === c.id;
              const isBusy = securityBusyCourierId === c.id;
              const drops = orders.filter(
                (o) => o.assignedCourierId === c.id && o.status === "delivered",
              ).length;
              const bondOk = isCourierBondEligible(
                c.securityBondStatus,
                c.securityBondPesewas,
                settings.courierRequiredBondPesewas,
                settings.serviceChargePesewas,
              );
              const statusTone =
                c.status === "active"
                  ? "admin-status-text--success"
                  : c.status === "pending"
                    ? "admin-status-text--warning"
                    : "admin-status-text--danger";

              return (
                <div key={c.id} className="admin-row">
                  <button
                    type="button"
                    className="admin-row-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : c.id)}
                  >
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <strong className="truncate text-foreground">{c.fullName}</strong>
                      <span className="admin-hint hidden truncate sm:inline">
                        · {c.phone || "No phone"} ·{" "}
                        {c.courierTier === "institutional_foot"
                          ? `On-Foot (${c.assignedInstitutionName || "Institution"})`
                          : `Outside ${c.vehicleType}`}{" "}
                        · {drops} drops
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      <span className="admin-hint hidden sm:inline">
                        {c.isOnline ? "Online" : "Offline"}
                      </span>
                      <span className={`admin-status-text capitalize ${statusTone}`}>
                        {c.status}
                      </span>
                      <ChevronDown
                        size={14}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="admin-row-body space-y-3 text-xs">
                      {isEditing ? (
                        <div className="grid gap-2 sm:grid-cols-3">
                          <input
                            className="admin-input"
                            placeholder="Full name"
                            value={editDraft.fullName}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, fullName: e.target.value }))
                            }
                          />
                          <input
                            className="admin-input"
                            placeholder="Phone"
                            value={editDraft.phone}
                            onChange={(e) => setEditDraft((d) => ({ ...d, phone: e.target.value }))}
                          />
                          <input
                            className="admin-input"
                            placeholder="Zone"
                            value={editDraft.preferredZone}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, preferredZone: e.target.value }))
                            }
                          />
                          <select
                            className="admin-input"
                            value={editDraft.vehicleType}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                vehicleType: e.target.value as "bicycle" | "motorbike" | "walking",
                              }))
                            }
                          >
                            <option value="motorbike">Motorbike</option>
                            <option value="bicycle">Bicycle</option>
                            <option value="walking">Walking</option>
                          </select>
                          <input
                            className="admin-input"
                            placeholder="Plate number"
                            value={editDraft.plateNumber}
                            onChange={(e) =>
                              setEditDraft((d) => ({ ...d, plateNumber: e.target.value }))
                            }
                          />
                          <div className="flex justify-end gap-1.5 items-center">
                            <button
                              type="button"
                              className="admin-icon-btn admin-icon-btn--primary"
                              disabled={savingEdit}
                              onClick={async () => {
                                setSavingEdit(true);
                                try {
                                  await adminEditCourierFn({
                                    data: { courierId: c.id, ...editDraft },
                                  });
                                  await onRefresh();
                                  setEditingId(null);
                                  toast.success("Courier updated.");
                                } catch (err) {
                                  toast.error(
                                    reportAndFormatError(
                                      "admin.edit-courier",
                                      err,
                                      "Could not update courier.",
                                      "general",
                                    ),
                                  );
                                } finally {
                                  setSavingEdit(false);
                                }
                              }}
                            >
                              <Check size={12} /> Save
                            </button>
                            <button
                              type="button"
                              className="admin-icon-btn"
                              onClick={() => setEditingId(null)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid gap-2 sm:grid-cols-3">
                            <div>
                              <span className="admin-hint block">
                                Ghana Card (NIA) &amp; Guarantor
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <strong className="font-mono select-all">
                                  {c.ghanaCardId || "—"}
                                </strong>
                                {c.ghanaCardId && c.ghanaCardId !== "—" && (
                                  <button
                                    type="button"
                                    className="admin-icon-btn px-1.5 py-0.5 text-[10.5px]"
                                    onClick={() => void copyGhanaCard(c.id, c.ghanaCardId)}
                                  >
                                    {copiedIdKey === c.id ? (
                                      <Check size={11} className="text-emerald-600" />
                                    ) : (
                                      <Copy size={11} />
                                    )}
                                    {copiedIdKey === c.id ? "Copied" : "Copy ID"}
                                  </button>
                                )}
                              </div>
                              <span className="admin-hint block capitalize">
                                NIA status: {c.livenessStatus.replaceAll("_", " ")} ·{" "}
                                {c.guarantorName || "—"} ({c.guarantorPhone || "—"})
                              </span>
                            </div>
                            <div>
                              <span className="admin-hint block">Security bond</span>
                              <strong className="tabular-nums">
                                {money(c.securityBondPesewas)}
                              </strong>{" "}
                              / {money(settings.courierRequiredBondPesewas)}
                              <span className="admin-hint block capitalize">
                                {c.securityBondStatus.replaceAll("_", " ")}
                              </span>
                            </div>
                            <div>
                              <span className="admin-hint block">Probation &amp; Zone</span>
                              <strong>
                                {c.probationGraduated
                                  ? "Graduated"
                                  : `${c.probationCompletedDrops}/${c.probationLimitDrops} drops`}
                              </strong>
                              <span className="admin-hint block">
                                {c.preferredZone}
                                {c.phone ? (
                                  <>
                                    {" · "}
                                    <a
                                      href={`tel:${c.phone}`}
                                      className="underline text-foreground"
                                    >
                                      <Phone size={10} className="inline mr-0.5" />
                                      {c.phone}
                                    </a>
                                  </>
                                ) : null}
                              </span>
                            </div>
                          </div>

                          {c.livenessStatus !== "verified" && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
                              <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 rounded accent-[var(--primary)]"
                                  checked={Boolean(niaCheckedByCourier[c.id])}
                                  onChange={(e) =>
                                    setNiaCheckedByCourier((prev) => ({
                                      ...prev,
                                      [c.id]: e.target.checked,
                                    }))
                                  }
                                />
                                <span>Verified Ghana Card via NIA &amp; spoke with courier</span>
                              </label>
                              <button
                                type="button"
                                className="admin-icon-btn"
                                disabled={isBusy || !niaCheckedByCourier[c.id]}
                                onClick={() =>
                                  void onRunCourierSecurityAction(
                                    {
                                      courierId: c.id,
                                      action: "verify_liveness",
                                      note: `NIA check completed for ${c.ghanaCardId || "courier"}.`,
                                    },
                                    `${c.fullName} Ghana Card verified.`,
                                  )
                                }
                              >
                                <ShieldCheck size={12} /> Mark NIA Verified
                              </button>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
                            <button
                              type="button"
                              className="admin-icon-btn"
                              onClick={() => {
                                setEditingId(c.id);
                                setEditDraft({
                                  fullName: c.fullName,
                                  phone: c.phone,
                                  preferredZone: c.preferredZone,
                                  vehicleType:
                                    c.vehicleType === "bicycle" || c.vehicleType === "walking"
                                      ? c.vehicleType
                                      : "motorbike",
                                  plateNumber: c.plateNumber,
                                });
                              }}
                            >
                              <Pencil size={12} /> Edit
                            </button>

                            {c.status !== "active" ? (
                              <button
                                type="button"
                                className="admin-icon-btn admin-icon-btn--primary"
                                disabled={c.livenessStatus !== "verified"}
                                onClick={async () => {
                                  await updatePartnerManagementFn({
                                    data: {
                                      partnerId: c.id,
                                      partnerKind: "courier",
                                      status: "active",
                                    },
                                  });
                                  await onRefresh();
                                  toast.success(
                                    `${c.fullName} approved. Bond deposit is now unlocked.`,
                                  );
                                }}
                              >
                                <CheckCircle2 size={12} /> Approve
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="admin-icon-btn"
                                onClick={async () => {
                                  await updatePartnerManagementFn({
                                    data: {
                                      partnerId: c.id,
                                      partnerKind: "courier",
                                      status: "suspended",
                                    },
                                  });
                                  await onRefresh();
                                  toast.warning(`${c.fullName} suspended.`);
                                }}
                              >
                                Suspend
                              </button>
                            )}

                            {c.livenessStatus === "verified" && (
                              <button
                                type="button"
                                className="admin-icon-btn"
                                disabled={isBusy}
                                onClick={() =>
                                  void onRunCourierSecurityAction(
                                    { courierId: c.id, action: "reject_liveness" },
                                    "ID recheck requested.",
                                  )
                                }
                              >
                                <Camera size={12} /> Recheck ID
                              </button>
                            )}

                            {c.status === "active" && !bondOk && (
                              <button
                                type="button"
                                className="admin-icon-btn"
                                disabled={isBusy}
                                onClick={() =>
                                  void onRunCourierSecurityAction(
                                    {
                                      courierId: c.id,
                                      action: "confirm_bond",
                                      amountPesewas: settings.courierRequiredBondPesewas,
                                      ...(c.securityBondReference
                                        ? { reference: c.securityBondReference }
                                        : {}),
                                    },
                                    "Bond confirmed.",
                                  )
                                }
                              >
                                <CreditCard size={12} /> Confirm bond
                              </button>
                            )}

                            {c.securityBondPesewas > 0 && (
                              <>
                                <button
                                  type="button"
                                  className="admin-icon-btn admin-icon-btn--danger"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setSlashCourierId((p) => (p === c.id ? null : c.id));
                                    setSlashAmount(
                                      String(
                                        Math.min(100, Math.round(c.securityBondPesewas / 100)),
                                      ),
                                    );
                                    setSlashReason("");
                                  }}
                                >
                                  <Ban size={12} /> Slash
                                </button>
                                <button
                                  type="button"
                                  className="admin-icon-btn"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onRunCourierSecurityAction(
                                      {
                                        courierId: c.id,
                                        action: "refund_bond",
                                        note: "Clean exit",
                                      },
                                      "Bond refunded.",
                                    )
                                  }
                                >
                                  Refund bond
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              className="admin-icon-btn"
                              disabled={isBusy}
                              onClick={() =>
                                void onRunCourierSecurityAction(
                                  {
                                    courierId: c.id,
                                    action: c.probationGraduated
                                      ? "reset_probation"
                                      : "graduate_probation",
                                  },
                                  c.probationGraduated ? "Reset to probation." : "Graduated.",
                                )
                              }
                            >
                              <Award size={12} />
                              {c.probationGraduated ? "Reset probation" : "Graduate"}
                            </button>

                            <button
                              type="button"
                              className="admin-icon-btn admin-icon-btn--danger ml-auto"
                              aria-label={`Delete courier ${c.fullName}`}
                              onClick={() => onRequestDeleteCourier({ id: c.id, name: c.fullName })}
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          </div>

                          {slashCourierId === c.id && (
                            <div className="flex flex-wrap gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-2.5">
                              <input
                                type="number"
                                min="1"
                                className="admin-input w-28"
                                placeholder="GH¢"
                                value={slashAmount}
                                onChange={(e) => setSlashAmount(e.target.value)}
                              />
                              <input
                                className="admin-input flex-1 min-w-[160px]"
                                placeholder="Reason"
                                value={slashReason}
                                onChange={(e) => setSlashReason(e.target.value)}
                              />
                              <button
                                type="button"
                                className="admin-icon-btn admin-icon-btn--danger"
                                disabled={isBusy}
                                onClick={async () => {
                                  const amt = Math.round(Number(slashAmount) * 100);
                                  if (!Number.isFinite(amt) || amt <= 0) {
                                    toast.error("Enter valid GH¢ amount.");
                                    return;
                                  }
                                  await onRunCourierSecurityAction(
                                    {
                                      courierId: c.id,
                                      action: "slash_bond",
                                      amountPesewas: amt,
                                      note: slashReason.trim() || "Bond deduction",
                                    },
                                    `Slashed ${money(amt)}.`,
                                  );
                                  setSlashCourierId(null);
                                }}
                              >
                                Confirm slash
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {courierBondLedger.length > 0 && (
        <section className="admin-panel">
          <button
            type="button"
            className="flex w-full items-center justify-between text-left"
            onClick={() => setShowLedger((v) => !v)}
          >
            <span className="admin-panel-title">Bond ledger ({courierBondLedger.length})</span>
            <ChevronDown
              size={14}
              className={`text-muted-foreground transition-transform ${
                showLedger ? "rotate-180" : ""
              }`}
            />
          </button>
          {showLedger && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-1.5 pr-3">Courier</th>
                    <th className="py-1.5 pr-3">Action</th>
                    <th className="py-1.5 pr-3">Amount</th>
                    <th className="py-1.5 pr-3">Balance</th>
                    <th className="py-1.5">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {courierBondLedger.map((entry) => (
                    <tr key={entry.id} className="border-b border-border/50">
                      <td className="py-1.5 pr-3 font-semibold">
                        {couriers.find((c) => c.id === entry.courierId)?.fullName ??
                          entry.courierId}
                      </td>
                      <td className="py-1.5 pr-3 capitalize">{entry.kind.replaceAll("_", " ")}</td>
                      <td className="py-1.5 pr-3 tabular-nums">{money(entry.amountPesewas)}</td>
                      <td className="py-1.5 pr-3 font-semibold tabular-nums">
                        {money(entry.balanceAfterPesewas)}
                      </td>
                      <td className="py-1.5 admin-hint">{entry.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* -------------------------------- Customers -------------------------------- */

export function AdminCustomersSection({
  customers,
  onRefresh,
  onRequestDeleteCustomer,
}: {
  customers: RegisteredCustomerSummary[];
  onRefresh: () => Promise<void>;
  onRequestDeleteCustomer: (target: { id: string; name: string }) => void;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    fullName: "",
    phone: "",
    email: "",
    defaultDropPoint: "",
  });

  return (
    <section className="admin-panel space-y-3">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title">Customers ({customers.length})</h2>
      </div>
      {customers.length === 0 ? (
        <p className="admin-hint">No customers yet.</p>
      ) : (
        <div className="admin-list">
          {customers.map((cust) => {
            const isOpen = expandedId === cust.id;
            const isEditing = editingId === cust.id;
            return (
              <div key={cust.id} className="admin-row">
                <button
                  type="button"
                  className="admin-row-trigger"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : cust.id)}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs">
                    <strong className="truncate text-foreground">{cust.fullName}</strong>
                    <span className="admin-hint hidden truncate sm:inline">
                      · {cust.phone || cust.email || "—"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <span className="cg-mono-num font-semibold text-foreground">
                      {money(cust.totalSpentPesewas)}
                    </span>
                    <span className="admin-hint tabular-nums">{cust.ordersCount} ord</span>
                    <ChevronDown
                      size={14}
                      className={`text-muted-foreground transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>
                {isOpen && (
                  <div className="admin-row-body space-y-2.5 text-xs">
                    {isEditing ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          className="admin-input"
                          placeholder="Full name"
                          value={draft.fullName}
                          onChange={(e) => setDraft((d) => ({ ...d, fullName: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Phone"
                          value={draft.phone}
                          onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Email"
                          value={draft.email}
                          onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
                        />
                        <input
                          className="admin-input"
                          placeholder="Default drop point"
                          value={draft.defaultDropPoint}
                          onChange={(e) =>
                            setDraft((d) => ({ ...d, defaultDropPoint: e.target.value }))
                          }
                        />
                        <div className="sm:col-span-2 flex justify-end gap-1.5">
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--primary"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await adminEditCustomerFn({
                                  data: { customerId: cust.id, ...draft },
                                });
                                await onRefresh();
                                setEditingId(null);
                                toast.success("Customer updated.");
                              } catch (err) {
                                toast.error(
                                  reportAndFormatError(
                                    "admin.edit-customer",
                                    err,
                                    "Could not update customer.",
                                    "general",
                                  ),
                                );
                              } finally {
                                setBusy(false);
                              }
                            }}
                          >
                            <Check size={12} /> Save
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn"
                            onClick={() => setEditingId(null)}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <div>
                            {cust.phone || "—"} {cust.email ? `· ${cust.email}` : ""}
                          </div>
                          <div className="admin-hint">Drop: {cust.defaultDropPoint}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            className="admin-icon-btn"
                            onClick={() => {
                              setEditingId(cust.id);
                              setDraft({
                                fullName: cust.fullName,
                                phone: cust.phone,
                                email: cust.email,
                                defaultDropPoint: cust.defaultDropPoint,
                              });
                            }}
                          >
                            <Pencil size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="admin-icon-btn admin-icon-btn--danger"
                            aria-label={`Delete customer ${cust.fullName}`}
                            onClick={() =>
                              onRequestDeleteCustomer({ id: cust.id, name: cust.fullName })
                            }
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

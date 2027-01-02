import { useMemo, useState } from "react";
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
  ExternalLink,
  MapPin,
  PauseCircle,
  Pencil,
  Phone,
  PlayCircle,
  Plus,
  Save,
  ShieldCheck,
  Star,
  Store,
  Trash2,
  Users,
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
import {
  AdminEmptyState,
  AdminFilterTabs,
  AdminInitials,
  AdminPageHeader,
  AdminSearchInput,
  AdminStatStrip,
  AdminStatusLabel,
  AdminSurface,
} from "@/components/chopgate/admin-ui";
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
  const [filter, setFilter] = useState<"all" | "active" | "paused">("all");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [instructions, setInstructions] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const activeCount = handoverPoints.filter((hp) => hp.active).length;
  const pausedCount = handoverPoints.length - activeCount;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return handoverPoints.filter((hp) => {
      if (filter === "active" && !hp.active) return false;
      if (filter === "paused" && hp.active) return false;
      if (!q) return true;
      return `${hp.name} ${hp.area} ${hp.instructions}`.toLowerCase().includes(q);
    });
  }, [handoverPoints, filter, query]);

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
    <div className="space-y-5">
      <AdminPageHeader
        title="Handover points"
        description="Manage approved pickup gates, office delivery guidance, and meeting instructions shown at checkout."
        action={
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            onClick={() => {
              if (showAdd) resetForm();
              else setShowAdd(true);
            }}
          >
            {showAdd ? <X size={14} /> : <Plus size={14} />}
            {showAdd ? "Close form" : "Add point"}
          </button>
        }
      />

      <AdminStatStrip
        items={[
          { label: "Total points", value: handoverPoints.length, detail: "Configured gates" },
          {
            label: "Active at checkout",
            value: activeCount,
            detail: `${pausedCount} paused`,
            tone: activeCount > 0 ? "success" : "warning",
          },
          {
            label: "Office delivery",
            value: settings.allowOfficeDelivery ? "Enabled" : "Disabled",
            detail: "Direct desk drop-off option",
            tone: settings.allowOfficeDelivery ? "success" : "default",
          },
        ]}
      />

      <AdminSurface className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
              <Building2 size={17} />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Office delivery settings</h2>
              <p className="text-xs text-muted-foreground">
                Allow customers to enter an office location and guide couriers at checkout.
              </p>
            </div>
          </div>
          <button
            type="button"
            className={`inline-flex h-9 items-center rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              settings.allowOfficeDelivery
                ? "bg-primary text-primary-foreground hover:opacity-90"
                : "border border-border bg-background text-foreground hover:bg-muted"
            }`}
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
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <input
            className="h-10 flex-1 min-w-[220px] rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            value={officeNote}
            onChange={(e) => setOfficeNote(e.target.value)}
            placeholder="Checkout guidance for office delivery..."
            aria-label="Office delivery guidance"
          />
          <button
            type="button"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted whitespace-nowrap shrink-0"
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
            <Save size={13} /> Save guidance
          </button>
        </div>
      </AdminSurface>

      {showAdd && (
        <AdminSurface className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              {editingId ? "Edit handover point" : "New handover point"}
            </h2>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close form"
            >
              <X size={15} />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-xs">
              <span className="block font-medium text-foreground">Point name</span>
              <input
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                placeholder="e.g. Main Gate"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="block font-medium text-foreground">Zone / area</span>
              <input
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                placeholder="e.g. Accra Central"
                value={area}
                onChange={(e) => setArea(e.target.value)}
              />
            </label>
          </div>
          <label className="block space-y-1.5 text-xs">
            <span className="block font-medium text-foreground">Meeting instructions</span>
            <input
              className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              placeholder="Where couriers wait to hand over orders..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 rounded accent-[var(--primary)]"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              Active at checkout
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                className="inline-flex h-9 items-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted"
                onClick={resetForm}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                <Check size={13} /> {saving ? "Saving…" : editingId ? "Save point" : "Add point"}
              </button>
            </div>
          </div>
        </AdminSurface>
      )}

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <AdminFilterTabs
            ariaLabel="Filter handover points"
            value={filter}
            onChange={setFilter}
            items={[
              { id: "all", label: "All", count: handoverPoints.length },
              { id: "active", label: "Active", count: activeCount },
              { id: "paused", label: "Paused", count: pausedCount },
            ]}
          />
          <AdminSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search gate or area..."
            className="w-full sm:w-64"
          />
        </div>

        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={<MapPin size={20} />}
            title="No handover points found"
            description="Add a pickup gate so customers can select a verified meeting point at checkout."
            action={
              handoverPoints.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
                >
                  <Plus size={13} /> Add first point
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((hp) => {
              const isOpen = expandedId === hp.id;
              return (
                <div key={hp.id} className={isOpen ? "bg-muted/25" : ""}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : hp.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AdminInitials name={hp.name} size="md" />
                      <div className="min-w-0">
                        <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                          {hp.name}
                        </strong>
                        <span className="block truncate text-xs text-muted-foreground">
                          {hp.area}
                          {hp.instructions ? ` · ${hp.instructions}` : ""}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <AdminStatusLabel
                        label={hp.active ? "Active" : "Paused"}
                        tone={hp.active ? "success" : "neutral"}
                      />
                      <ChevronDown
                        size={15}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-border/70 px-4 py-4 space-y-3.5 text-xs sm:px-5">
                      <p className="leading-relaxed text-foreground">
                        {hp.instructions || "No meeting instructions added yet."}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                          onClick={() => openEdit(hp)}
                        >
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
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
                          {hp.active ? <PauseCircle size={12} /> : <PlayCircle size={12} />}
                          {hp.active ? "Pause" : "Activate"}
                        </button>
                        <button
                          type="button"
                          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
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
        )}
      </AdminSurface>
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
  const [filter, setFilter] = useState<"all" | "active" | "pending" | "paused">("all");
  const [query, setQuery] = useState("");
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

  const activeCount = vendors.filter((v) => v.status === "active").length;
  const pendingCount = vendors.filter((v) => v.status === "pending").length;
  const pausedCount = vendors.filter((v) => v.status === "paused").length;
  const ratedVendors = vendors.filter((v) => (v.ratingCount ?? 0) > 0 && v.ratingAverage != null);
  const avgRating =
    ratedVendors.length > 0
      ? (
          ratedVendors.reduce((acc, v) => acc + (v.ratingAverage ?? 0), 0) / ratedVendors.length
        ).toFixed(1)
      : "—";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vendors.filter((v) => {
      if (filter === "active" && v.status !== "active") return false;
      if (filter === "pending" && v.status !== "pending") return false;
      if (filter === "paused" && v.status !== "paused") return false;
      if (!q) return true;
      return `${v.name} ${v.ownerName} ${v.cuisine} ${v.phone} ${v.shopAddress}`
        .toLowerCase()
        .includes(q);
    });
  }, [vendors, filter, query]);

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
    <div className="space-y-5">
      <AdminPageHeader
        title="Vendors"
        description="Manage partner kitchens, commission tiers, payout schedules, operating status, and hygiene compliance."
      />

      <AdminStatStrip
        items={[
          { label: "Total kitchens", value: vendors.length, detail: "Registered partners" },
          {
            label: "Active",
            value: activeCount,
            detail: "Visible on storefront",
            tone: "success",
          },
          {
            label: "Pending / Paused",
            value: pendingCount + pausedCount,
            detail: `${pendingCount} pending · ${pausedCount} paused`,
            tone: pendingCount > 0 ? "warning" : "default",
          },
          {
            label: "Avg rating",
            value: avgRating === "—" ? "—" : `${avgRating} ★`,
            detail: `${ratedVendors.length} rated kitchens`,
          },
        ]}
      />

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <AdminFilterTabs
            ariaLabel="Filter vendors"
            value={filter}
            onChange={setFilter}
            items={[
              { id: "all", label: "All", count: vendors.length },
              { id: "active", label: "Active", count: activeCount },
              { id: "pending", label: "Pending", count: pendingCount },
              { id: "paused", label: "Paused", count: pausedCount },
            ]}
          />
          <AdminSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search kitchen, owner, or cuisine..."
            className="w-full sm:w-64"
          />
        </div>

        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={<Store size={20} />}
            title="No vendors found"
            description={
              vendors.length === 0
                ? "Partner kitchens appear here once they complete onboarding."
                : "Try changing your status filter or search query."
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((v) => {
              const isOpen = expandedId === v.id;
              const isEditing = editingId === v.id;
              const isBusy = busyId === v.id;
              const statusTone =
                v.status === "active" ? "success" : v.status === "pending" ? "warning" : "neutral";
              const liveLabel = v.holidayMode
                ? `Holiday${v.holidayUntil ? ` until ${v.holidayUntil}` : ""}`
                : v.ordersPaused
                  ? "Paused by vendor"
                  : v.busyMode
                    ? "Busy mode"
                    : "Open";

              return (
                <div key={v.id} className={isOpen ? "bg-muted/25" : ""}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : v.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AdminInitials name={v.name} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <strong className="truncate text-[13.5px] font-semibold text-foreground">
                            {v.name}
                          </strong>
                          {(v.ratingCount ?? 0) > 0 && v.ratingAverage != null && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                              <Star size={11} fill="currentColor" />
                              {v.ratingAverage.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span>{v.cuisine}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {v.commissionBps / 100}% fee
                          </span>
                          <span className="hidden sm:inline" aria-hidden="true">
                            ·
                          </span>
                          <span className="hidden sm:inline">
                            {v.payoutMode === "instant_momo"
                              ? "Instant MoMo"
                              : "Auto-verified next-day"}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <AdminStatusLabel
                        label={v.status === "active" ? liveLabel : v.status}
                        tone={
                          v.status === "active"
                            ? v.ordersPaused || v.holidayMode
                              ? "neutral"
                              : v.busyMode
                                ? "warning"
                                : "success"
                            : statusTone
                        }
                      />
                      <ChevronDown
                        size={15}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-border/70 px-4 py-4 space-y-4 text-xs sm:px-5">
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Shop name
                              </span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={draft.shopName}
                                onChange={(e) =>
                                  setDraft((d) => ({ ...d, shopName: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Owner name
                              </span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={draft.ownerName}
                                onChange={(e) =>
                                  setDraft((d) => ({ ...d, ownerName: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">Phone</span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={draft.phone}
                                onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Cuisine
                              </span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={draft.cuisine}
                                onChange={(e) =>
                                  setDraft((d) => ({ ...d, cuisine: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Shop address
                              </span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={draft.shopAddress}
                                onChange={(e) =>
                                  setDraft((d) => ({ ...d, shopAddress: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                MoMo number &amp; network
                              </span>
                              <div className="flex gap-1.5">
                                <input
                                  className="h-9 flex-1 rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                  value={draft.momoNumber}
                                  onChange={(e) =>
                                    setDraft((d) => ({ ...d, momoNumber: e.target.value }))
                                  }
                                />
                                <select
                                  className="h-9 w-24 rounded-xl border border-border bg-background px-2 text-xs text-foreground focus:border-primary focus:outline-none"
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
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Commission tier (%)
                              </span>
                              <div className="flex gap-1.5">
                                <select
                                  aria-label="Commission tier presets"
                                  className="h-9 flex-1 rounded-xl border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                  value={
                                    [500, 800, 1000, 1200, 1500, 1800, 2000, 2500].includes(
                                      draft.commissionBps,
                                    )
                                      ? draft.commissionBps
                                      : "custom"
                                  }
                                  onChange={(e) => {
                                    if (e.target.value !== "custom") {
                                      setDraft((d) => ({
                                        ...d,
                                        commissionBps: Number(e.target.value),
                                      }));
                                    }
                                  }}
                                >
                                  <option value={500}>5%</option>
                                  <option value={800}>8%</option>
                                  <option value={1000}>10%</option>
                                  <option value={1200}>12%</option>
                                  <option value={1500}>15%</option>
                                  <option value={1800}>18%</option>
                                  <option value={2000}>20%</option>
                                  <option value={2500}>25%</option>
                                  <option value="custom">Custom</option>
                                </select>
                                <div className="relative w-20">
                                  <input
                                    type="number"
                                    min={0}
                                    max={50}
                                    step={0.5}
                                    aria-label="Custom commission percentage"
                                    className="h-9 w-full rounded-xl border border-border bg-background pl-2.5 pr-6 text-xs font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                                    value={Number((draft.commissionBps / 100).toFixed(2))}
                                    onChange={(e) => {
                                      const pct = Math.max(
                                        0,
                                        Math.min(50, Number(e.target.value) || 0),
                                      );
                                      setDraft((d) => ({
                                        ...d,
                                        commissionBps: Math.round(pct * 100),
                                      }));
                                    }}
                                  />
                                  <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">
                                    %
                                  </span>
                                </div>
                              </div>
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Payout schedule
                              </span>
                              <select
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={draft.payoutMode}
                                onChange={(e) =>
                                  setDraft((d) => ({
                                    ...d,
                                    payoutMode: e.target.value as VendorPayoutMode,
                                  }))
                                }
                              >
                                <option value="instant_momo">Instant MoMo</option>
                                <option value="korapay_next_day">Auto-verified</option>
                              </select>
                            </label>
                          </div>
                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              className="inline-flex h-9 items-center gap-1 rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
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
                                    queryClient.invalidateQueries({
                                      queryKey: ["vendor-portal-data"],
                                    }),
                                    queryClient.invalidateQueries({
                                      queryKey: ["public-ops-config"],
                                    }),
                                  ]);
                                  setEditingId(null);
                                  toast.success(
                                    `${draft.shopName || v.name} saved (${Number((draft.commissionBps / 100).toFixed(2))}% commission applied).`,
                                  );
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
                              <Check size={13} /> Save changes
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid gap-4 sm:grid-cols-3">
                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                Owner &amp; contact
                              </span>
                              <strong className="block text-foreground">
                                {v.ownerName || "—"}
                              </strong>
                              <span className="block tabular-nums text-muted-foreground">
                                {v.phone || "No phone"}
                              </span>
                            </div>
                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                Payout account
                              </span>
                              <strong className="block font-mono tabular-nums text-foreground">
                                {v.momoNumber || "—"}
                              </strong>
                              <span className="block text-muted-foreground">
                                {v.payoutMode === "instant_momo"
                                  ? "Instant MoMo"
                                  : "Auto-verified next-day"}{" "}
                                · {v.commissionBps / 100}% commission
                              </span>
                            </div>
                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                Address &amp; hygiene cert
                              </span>
                              <strong className="block text-foreground">
                                {v.shopAddress || "—"}
                              </strong>
                              <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                                <span className="font-mono">
                                  {v.hygieneCertNumber || "No cert"}
                                </span>
                                {v.hygieneCertUrl &&
                                  (v.hygieneCertUrl.startsWith("https://") ||
                                    v.hygieneCertUrl.startsWith("http://")) && (
                                    <a
                                      href={v.hygieneCertUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                                    >
                                      View cert <ExternalLink size={11} />
                                    </a>
                                  )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-y border-border/70 py-2.5 text-[11.5px] text-muted-foreground tabular-nums">
                            <span className="font-medium text-foreground">
                              Prep {v.prepMinutes ?? 25} min
                            </span>
                            {v.maxActiveOrders ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Max {v.maxActiveOrders} active</span>
                              </>
                            ) : null}
                            {v.maxPlatesPerBatch ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Cap {v.maxPlatesPerBatch} plates</span>
                              </>
                            ) : null}
                            <span aria-hidden="true">·</span>
                            <span>Min {money(v.minOrderPesewas ?? 0)}</span>
                            <span aria-hidden="true">·</span>
                            <span>Pack {money(v.defaultPackagingFeePesewas ?? 0)}</span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {v.activePromosCount ?? 0} promos · {v.activeAddonsCount ?? 0} add-ons
                              · {v.staffCount ?? 0} staff
                            </span>
                            {v.autoPauseMinutes ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Auto-pause {v.autoPauseMinutes}m</span>
                              </>
                            ) : null}
                          </div>

                          {(v.landmarkNote || v.handoverInstructions) && (
                            <p className="text-[11.5px] text-muted-foreground">
                              {v.landmarkNote ? (
                                <>
                                  <span className="font-medium text-foreground">Landmark:</span>{" "}
                                  {v.landmarkNote}
                                </>
                              ) : null}
                              {v.landmarkNote && v.handoverInstructions ? " · " : ""}
                              {v.handoverInstructions ? (
                                <>
                                  <span className="font-medium text-foreground">Handover:</span>{" "}
                                  {v.handoverInstructions}
                                </>
                              ) : null}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                              onClick={() => startEdit(v)}
                            >
                              <Pencil size={12} /> Edit
                            </button>

                            {v.status !== "active" ? (
                              <button
                                type="button"
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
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
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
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
      </AdminSurface>
    </div>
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
  const [showAdd, setShowAdd] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "pending" | "foot" | "outside">("all");
  const [query, setQuery] = useState("");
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

  const onlineCount = couriers.filter((c) => c.isOnline).length;
  const verifiedCount = couriers.filter((c) => c.livenessStatus === "verified").length;
  const totalDrops = orders.filter((o) => o.status === "delivered" && o.assignedCourierId).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return couriers.filter((c) => {
      if (filter === "active" && c.status !== "active") return false;
      if (filter === "pending" && c.status !== "pending") return false;
      if (filter === "foot" && c.courierTier !== "institutional_foot") return false;
      if (filter === "outside" && c.courierTier === "institutional_foot") return false;
      if (!q) return true;
      return `${c.fullName} ${c.phone} ${c.preferredZone} ${c.ghanaCardId} ${c.vehicleType}`
        .toLowerCase()
        .includes(q);
    });
  }, [couriers, filter, query]);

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
    <div className="space-y-5">
      <AdminPageHeader
        title="Couriers"
        description="Onboard dispatch riders and institutional foot runners, verify Ghana Card IDs, manage security bonds, and track completed drops."
        action={
          <button
            type="button"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            onClick={() => setShowAdd((v) => !v)}
          >
            {showAdd ? <X size={14} /> : <Plus size={14} />}
            {showAdd ? "Close form" : "Add courier"}
          </button>
        }
      />

      <AdminStatStrip
        items={[
          { label: "Total couriers", value: couriers.length, detail: "Registered fleet" },
          {
            label: "Online now",
            value: onlineCount,
            detail: "Accepting live runs",
            tone: onlineCount > 0 ? "success" : "default",
          },
          {
            label: "NIA verified",
            value: `${verifiedCount}/${couriers.length}`,
            detail: "Identity cleared",
          },
          {
            label: "Completed drops",
            value: totalDrops,
            detail: "Delivered by fleet",
          },
        ]}
      />

      {showAdd && (
        <AdminSurface className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Register a new courier</h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close form"
            >
              <X size={15} />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              placeholder="Full name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <input
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              placeholder="Mobile (024...)"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
            />
            <input
              className="h-10 rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              placeholder="Preferred zone"
              value={newZone}
              onChange={(e) => setNewZone(e.target.value)}
            />
            <button
              type="button"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              disabled={adding || !newName.trim() || !newPhone.trim()}
              onClick={async () => {
                setAdding(true);
                try {
                  await addDispatchCourierPhoneFn({
                    data: { fullName: newName, phone: newPhone, preferredZone: newZone },
                  });
                  setNewName("");
                  setNewPhone("");
                  setShowAdd(false);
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
              <Plus size={13} /> {adding ? "Adding…" : "Add courier"}
            </button>
          </div>
        </AdminSurface>
      )}

      <AdminSurface className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between sm:px-5">
          <AdminFilterTabs
            ariaLabel="Filter couriers"
            value={filter}
            onChange={setFilter}
            items={[
              { id: "all", label: "All", count: couriers.length },
              {
                id: "active",
                label: "Active",
                count: couriers.filter((c) => c.status === "active").length,
              },
              {
                id: "pending",
                label: "Pending",
                count: couriers.filter((c) => c.status === "pending").length,
              },
              {
                id: "foot",
                label: "On-foot",
                count: couriers.filter((c) => c.courierTier === "institutional_foot").length,
              },
              {
                id: "outside",
                label: "Outside",
                count: couriers.filter((c) => c.courierTier !== "institutional_foot").length,
              },
            ]}
          />
          <AdminSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search name, phone, or zone..."
            className="w-full lg:w-64"
          />
        </div>

        {filtered.length === 0 ? (
          <AdminEmptyState
            icon={<Users size={20} />}
            title="No couriers found"
            description={
              couriers.length === 0
                ? "Add a dispatch courier to begin assigning live deliveries."
                : "Try changing your filter or search query."
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {filtered.map((c) => {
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
              const bondPct =
                settings.courierRequiredBondPesewas > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (c.securityBondPesewas / settings.courierRequiredBondPesewas) * 100,
                      ),
                    )
                  : 100;
              const statusTone =
                c.status === "active" ? "success" : c.status === "pending" ? "warning" : "danger";

              return (
                <div key={c.id} className={isOpen ? "bg-muted/25" : ""}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedId(isOpen ? null : c.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AdminInitials name={c.fullName} size="md" />
                      <div className="min-w-0">
                        <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                          {c.fullName}
                        </strong>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span>
                            {c.courierTier === "institutional_foot"
                              ? `On-foot (${c.assignedInstitutionName || "Institution"})`
                              : `Outside ${c.vehicleType}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{c.phone || "No phone"}</span>
                          <span className="hidden sm:inline" aria-hidden="true">
                            ·
                          </span>
                          <span className="hidden tabular-nums sm:inline">{drops} drops</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="hidden text-xs text-muted-foreground sm:inline">
                        {c.isOnline ? "Online" : "Offline"}
                      </span>
                      <AdminStatusLabel label={c.status} tone={statusTone} />
                      <ChevronDown
                        size={15}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-border/70 px-4 py-4 space-y-4 text-xs sm:px-5">
                      {isEditing ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-3">
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Full name
                              </span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={editDraft.fullName}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, fullName: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">Phone</span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={editDraft.phone}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, phone: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">Zone</span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={editDraft.preferredZone}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, preferredZone: e.target.value }))
                                }
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Vehicle type
                              </span>
                              <select
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={editDraft.vehicleType}
                                onChange={(e) =>
                                  setEditDraft((d) => ({
                                    ...d,
                                    vehicleType: e.target.value as
                                      "bicycle" | "motorbike" | "walking",
                                  }))
                                }
                              >
                                <option value="motorbike">Motorbike</option>
                                <option value="bicycle">Bicycle</option>
                                <option value="walking">Walking</option>
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="block font-medium text-muted-foreground">
                                Plate number
                              </span>
                              <input
                                className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                                value={editDraft.plateNumber}
                                onChange={(e) =>
                                  setEditDraft((d) => ({ ...d, plateNumber: e.target.value }))
                                }
                              />
                            </label>
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              className="inline-flex h-9 items-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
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
                              <Check size={13} /> Save changes
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid gap-4 sm:grid-cols-3">
                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                Ghana Card (NIA) &amp; guarantor
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                <strong className="font-mono text-foreground select-all">
                                  {c.ghanaCardId || "—"}
                                </strong>
                                {c.ghanaCardId && c.ghanaCardId !== "—" && (
                                  <button
                                    type="button"
                                    className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-background px-2 text-[10.5px] font-medium text-foreground hover:bg-muted"
                                    onClick={() => void copyGhanaCard(c.id, c.ghanaCardId)}
                                  >
                                    {copiedIdKey === c.id ? (
                                      <Check size={10} className="text-emerald-600" />
                                    ) : (
                                      <Copy size={10} />
                                    )}
                                    {copiedIdKey === c.id ? "Copied" : "Copy"}
                                  </button>
                                )}
                              </div>
                              <span className="block capitalize text-muted-foreground">
                                NIA: {c.livenessStatus.replaceAll("_", " ")} · Guarantor:{" "}
                                {c.guarantorName || "—"} ({c.guarantorPhone || "—"})
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                Security bond coverage
                              </span>
                              <div className="flex items-baseline gap-1 font-mono tabular-nums">
                                <strong className="text-foreground">
                                  {money(c.securityBondPesewas)}
                                </strong>
                                <span className="text-muted-foreground">
                                  / {money(settings.courierRequiredBondPesewas)}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    bondOk ? "bg-emerald-600" : "bg-amber-500"
                                  }`}
                                  style={{ width: `${bondPct}%` }}
                                />
                              </div>
                              <span className="block capitalize text-[11px] text-muted-foreground">
                                {c.securityBondStatus.replaceAll("_", " ")}
                              </span>
                            </div>

                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-muted-foreground">
                                Probation &amp; zone
                              </span>
                              <strong className="block text-foreground tabular-nums">
                                {c.probationGraduated
                                  ? "Graduated"
                                  : `${c.probationCompletedDrops}/${c.probationLimitDrops} drops completed`}
                              </strong>
                              <span className="block text-muted-foreground">
                                {c.preferredZone}
                                {c.phone ? (
                                  <>
                                    {" · "}
                                    <a
                                      href={`tel:${c.phone}`}
                                      className="inline-flex items-center gap-0.5 font-medium text-foreground underline"
                                    >
                                      <Phone size={10} />
                                      {c.phone}
                                    </a>
                                  </>
                                ) : null}
                              </span>
                            </div>
                          </div>

                          {c.livenessStatus !== "verified" && (
                            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-background px-3.5 py-2.5">
                              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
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
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                                <ShieldCheck size={12} /> Mark NIA verified
                              </button>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-3">
                            <button
                              type="button"
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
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
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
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
                                className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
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
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 disabled:opacity-50"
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
                                  className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                              className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                              aria-label={`Delete courier ${c.fullName}`}
                              onClick={() => onRequestDeleteCourier({ id: c.id, name: c.fullName })}
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          </div>

                          {slashCourierId === c.id && (
                            <div className="flex flex-wrap gap-2 rounded-xl border border-red-200 bg-red-50/60 p-3 dark:border-red-900/60 dark:bg-red-950/25">
                              <input
                                type="number"
                                min="1"
                                className="h-9 w-28 rounded-xl border border-border bg-background px-3 text-xs font-mono tabular-nums text-foreground focus:border-primary focus:outline-none"
                                placeholder="GH¢"
                                value={slashAmount}
                                onChange={(e) => setSlashAmount(e.target.value)}
                              />
                              <input
                                className="h-9 flex-1 min-w-[160px] rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                                placeholder="Reason for deduction"
                                value={slashReason}
                                onChange={(e) => setSlashReason(e.target.value)}
                              />
                              <button
                                type="button"
                                className="inline-flex h-9 items-center rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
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
      </AdminSurface>

      {courierBondLedger.length > 0 && (
        <AdminSurface className="overflow-hidden">
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-muted/30 sm:px-5"
            onClick={() => setShowLedger((v) => !v)}
          >
            <div>
              <span className="block text-sm font-semibold text-foreground">
                Bond ledger ({courierBondLedger.length})
              </span>
              <span className="block text-[11.5px] text-muted-foreground">
                Deposits, deductions, and refunds history.
              </span>
            </div>
            <ChevronDown
              size={15}
              className={`text-muted-foreground transition-transform ${
                showLedger ? "rotate-180" : ""
              }`}
            />
          </button>
          {showLedger && (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[11px] font-semibold text-muted-foreground">
                    <th className="py-2.5 pl-4 pr-3 sm:pl-5">Courier</th>
                    <th className="py-2.5 pr-3">Action</th>
                    <th className="py-2.5 pr-3 text-right">Amount</th>
                    <th className="py-2.5 pr-3 text-right">Balance</th>
                    <th className="py-2.5 pr-4 sm:pr-5">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {courierBondLedger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-muted/25">
                      <td className="py-2.5 pl-4 pr-3 font-semibold text-foreground sm:pl-5">
                        {couriers.find((c) => c.id === entry.courierId)?.fullName ??
                          entry.courierId}
                      </td>
                      <td className="py-2.5 pr-3 capitalize text-foreground">
                        {entry.kind.replaceAll("_", " ")}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-foreground">
                        {money(entry.amountPesewas)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-foreground">
                        {money(entry.balanceAfterPesewas)}
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground sm:pr-5">{entry.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AdminSurface>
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
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    fullName: "",
    phone: "",
    email: "",
    defaultDropPoint: "",
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      `${c.fullName} ${c.phone} ${c.email} ${c.defaultDropPoint}`.toLowerCase().includes(q),
    );
  }, [customers, query]);

  return (
    <AdminSurface className="overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Customers ({customers.length})</h2>
          <p className="text-[11.5px] text-muted-foreground">
            Directory of registered accounts and total order spend.
          </p>
        </div>
        <AdminSearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search customer, phone, or email..."
          className="w-full sm:w-64"
        />
      </div>

      {filtered.length === 0 ? (
        <AdminEmptyState
          icon={<Users size={20} />}
          title="No customers found"
          description={
            customers.length === 0
              ? "Registered customers will appear here."
              : "Adjust your search query to find a customer."
          }
        />
      ) : (
        <div className="divide-y divide-border">
          {filtered.map((cust) => {
            const isOpen = expandedId === cust.id;
            const isEditing = editingId === cust.id;
            return (
              <div key={cust.id} className={isOpen ? "bg-muted/25" : ""}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : cust.id)}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <AdminInitials name={cust.fullName} size="md" />
                    <div className="min-w-0">
                      <strong className="block truncate text-[13.5px] font-semibold text-foreground">
                        {cust.fullName}
                      </strong>
                      <span className="block truncate text-xs text-muted-foreground">
                        {cust.phone || cust.email || "—"}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-xs">
                    <div className="text-right">
                      <strong className="block font-mono tabular-nums text-foreground">
                        {money(cust.totalSpentPesewas)}
                      </strong>
                      <span className="block tabular-nums text-[11px] text-muted-foreground">
                        {cust.ordersCount} {cust.ordersCount === 1 ? "order" : "orders"}
                      </span>
                    </div>
                    <ChevronDown
                      size={15}
                      className={`text-muted-foreground transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>
                {isOpen && (
                  <div className="border-t border-border/70 px-4 py-4 space-y-3 text-xs sm:px-5">
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="space-y-1">
                            <span className="block font-medium text-muted-foreground">
                              Full name
                            </span>
                            <input
                              className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                              value={draft.fullName}
                              onChange={(e) =>
                                setDraft((d) => ({ ...d, fullName: e.target.value }))
                              }
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block font-medium text-muted-foreground">Phone</span>
                            <input
                              className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                              value={draft.phone}
                              onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block font-medium text-muted-foreground">Email</span>
                            <input
                              className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                              value={draft.email}
                              onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block font-medium text-muted-foreground">
                              Default drop point
                            </span>
                            <input
                              className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                              value={draft.defaultDropPoint}
                              onChange={(e) =>
                                setDraft((d) => ({ ...d, defaultDropPoint: e.target.value }))
                              }
                            />
                          </label>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            className="inline-flex h-8 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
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
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="text-foreground">
                            {cust.phone || "—"} {cust.email ? `· ${cust.email}` : ""}
                          </div>
                          <div className="text-muted-foreground">
                            Default drop: {cust.defaultDropPoint || "—"}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted"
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
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-background px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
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
    </AdminSurface>
  );
}

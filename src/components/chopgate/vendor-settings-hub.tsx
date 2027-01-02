import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  BellRing,
  CalendarOff,
  ChevronDown,
  Headphones,
  LayoutDashboard,
  MapPin,
  Printer,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import { updateVendorKitchenControlsFn, uploadVendorDishImageFn } from "@/lib/ops.functions";
import type { VendorKitchenControlState, VendorStaffMember } from "@/lib/ops-types";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { InlineChopifyMapPicker } from "@/components/chopgate/delivery-pinpoint-modal";
import type { VendorLocationValue } from "@/components/chopgate/vendor-location-picker";

const DAYS = [
  { id: "mon", label: "Mon" },
  { id: "tue", label: "Tue" },
  { id: "wed", label: "Wed" },
  { id: "thu", label: "Thu" },
  { id: "fri", label: "Fri" },
  { id: "sat", label: "Sat" },
  { id: "sun", label: "Sun" },
];

type SettingsSection =
  | "hours"
  | "location"
  | "payouts"
  | "alerts"
  | "compliance"
  | "rules"
  | "team"
  | "display"
  | "support";

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export type VendorSettingsHubProps = {
  vendorId: string;
  isPending: boolean;
  controls: VendorKitchenControlState;
  openingHours: string;
  onOpeningHoursChange: (next: string) => void;
  momoNumber: string;
  momoNetwork: string;
  momoAccountName: string;
  payoutModeLabel: string;
  commissionBps: number;
  dashboardMode: "simple" | "full";
  switchingDashboardMode: boolean;
  onSwitchDashboardMode: (mode: "simple" | "full") => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onTestChime: () => void;
  wakeLockSupported: boolean;
  keepAwake: boolean;
  wakeLockActive: boolean;
  onToggleKeepAwake: () => void;
  ghanaCardId: string;
  hygieneCertNumber: string;
  hygieneCertExpiry: string;
  onOpenPayouts: () => void;
  onOpenSupport: () => void;
  onMutated: () => Promise<void> | void;
  shopLocation?: VendorLocationValue;
  onShopLocationChange?: (next: VendorLocationValue) => void;
  onSaveShopLocation?: () => Promise<void> | void;
};

export function VendorSettingsHub({
  vendorId,
  isPending,
  controls,
  openingHours,
  onOpeningHoursChange,
  momoNumber,
  momoNetwork,
  momoAccountName,
  payoutModeLabel,
  commissionBps,
  dashboardMode,
  switchingDashboardMode,
  onSwitchDashboardMode,
  soundEnabled,
  onToggleSound,
  onTestChime,
  wakeLockSupported,
  keepAwake,
  wakeLockActive,
  onToggleKeepAwake,
  ghanaCardId,
  hygieneCertNumber,
  hygieneCertExpiry,
  onOpenPayouts,
  onOpenSupport,
  onMutated,
  shopLocation,
  onShopLocationChange,
  onSaveShopLocation,
}: VendorSettingsHubProps) {
  const [openKey, setOpenKey] = useState<SettingsSection | null>("hours");
  const [saving, setSaving] = useState(false);
  const [uploadingCert, setUploadingCert] = useState(false);

  // Hours & Holiday
  const [breakHours, setBreakHours] = useState(controls.breakHours ?? "");
  const [holidayUntil, setHolidayUntil] = useState(controls.holidayUntil ?? "");

  // Location notes
  const [landmarkNote, setLandmarkNote] = useState(controls.landmarkNote ?? "");
  const [handoverInstructions, setHandoverInstructions] = useState(
    controls.handoverInstructions ?? "",
  );

  // Order rules (stored in integer pesewas)
  const [autoPauseDraft, setAutoPauseDraft] = useState(
    controls.autoPauseMinutes ? String(controls.autoPauseMinutes) : "",
  );
  const [packagingFeeDraft, setPackagingFeeDraft] = useState(
    controls.defaultPackagingFeePesewas
      ? (controls.defaultPackagingFeePesewas / 100).toFixed(2)
      : "",
  );
  const [minOrderDraft, setMinOrderDraft] = useState(
    controls.minOrderPesewas ? (controls.minOrderPesewas / 100).toFixed(2) : "",
  );

  // Team staff invite
  const [staffName, setStaffName] = useState("");
  const [staffContact, setStaffContact] = useState("");
  const [staffRole, setStaffRole] = useState<"kitchen" | "cashier">("kitchen");

  const operatingDays = controls.operatingDays ?? ["mon", "tue", "wed", "thu", "fri", "sat"];
  const staffMembers = controls.staffMembers ?? [];
  const feePct = Math.round(commissionBps / 100);

  const saveControls = async (
    patch: Parameters<typeof updateVendorKitchenControlsFn>[0]["data"],
    okMessage?: string,
  ) => {
    setSaving(true);
    try {
      await updateVendorKitchenControlsFn({ data: patch });
      await onMutated();
      if (okMessage) toast.success(okMessage);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDay = (dayId: string) => {
    const next = operatingDays.includes(dayId)
      ? operatingDays.filter((d) => d !== dayId)
      : [...operatingDays, dayId];
    void saveControls({ operatingDays: next.length > 0 ? next : [dayId] });
  };

  const handleUploadHygieneCert = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Upload a JPG, PNG, or WebP photo of your certificate.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast.error("File must be under 4 MB.");
      return;
    }
    setUploadingCert(true);
    try {
      const base64Data = await readFileAsBase64(file);
      const res = await uploadVendorDishImageFn({
        data: {
          vendorId,
          fileName: file.name,
          contentType: file.type,
          base64Data,
        },
      });
      if (!res?.imageUrl) {
        throw new Error("Certificate upload returned no image URL.");
      }
      await saveControls({ hygieneCertUrl: res.imageUrl }, "Certificate uploaded.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Certificate upload failed.");
    } finally {
      setUploadingCert(false);
    }
  };

  const handleInviteStaff = () => {
    const cleanName = staffName.trim();
    const cleanContact = staffContact.trim();
    if (!cleanName || !cleanContact) {
      toast.error("Enter staff name and phone or email.");
      return;
    }
    const next: VendorStaffMember[] = [
      ...staffMembers,
      {
        id: `staff_${Date.now()}`,
        name: cleanName,
        contact: cleanContact,
        role: staffRole,
        active: true,
        invitedAt: new Date().toISOString(),
      },
    ];
    setStaffName("");
    setStaffContact("");
    void saveControls({ staffMembers: next }, "Staff member added (order-only access).");
  };

  const toggleSection = (key: SettingsSection) => setOpenKey((prev) => (prev === key ? null : key));

  return (
    <section className="space-y-2.5" aria-label="Vendor settings options">
      {/* 1. Operating Hours & Holiday Mode */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "hours"}
          onClick={() => toggleSection("hours")}
        >
          <span className="cg-vendor-settings-icon">
            <CalendarOff size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Hours &amp; Holiday Mode
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {controls.holidayMode
                ? `Holiday ON${controls.holidayUntil ? ` until ${controls.holidayUntil}` : ""}`
                : openingHours || "08:00 – 15:00"}
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "hours" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "hours" && (
          <div className="cg-vendor-settings-panel space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {DAYS.map((day) => {
                const active = operatingDays.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    disabled={saving}
                    onClick={() => handleToggleDay(day.id)}
                    className={`min-h-[34px] rounded-xl border px-2.5 text-xs font-bold transition ${
                      active
                        ? "border-[var(--vendor-green)] bg-[var(--vendor-green)] text-white"
                        : "border-[#dce7df] bg-[#f6faf7] text-muted-foreground"
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                <span>Daily open hours</span>
                <input
                  className="auth-text-input !h-10"
                  value={openingHours}
                  placeholder="08:00 – 15:00"
                  onChange={(e) => onOpeningHoursChange(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                <span>Break window</span>
                <input
                  className="auth-text-input !h-10"
                  value={breakHours}
                  placeholder="e.g. 14:00 – 15:00"
                  onChange={(e) => setBreakHours(e.target.value)}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2.5">
              <span className="text-xs font-extrabold text-foreground">Holiday closure</span>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void saveControls(
                    {
                      holidayMode: !controls.holidayMode,
                      holidayUntil: !controls.holidayMode ? holidayUntil || null : null,
                    },
                    !controls.holidayMode ? "Holiday mode enabled." : "Holiday mode off.",
                  )
                }
                className={`cg-vendor-pill-toggle ${controls.holidayMode ? "is-yellow" : ""}`}
              >
                {controls.holidayMode ? "Closed (Holiday)" : "Active"}
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="date"
                className="auth-text-input !h-10 flex-1"
                aria-label="Reopen date"
                value={holidayUntil}
                onChange={(e) => setHolidayUntil(e.target.value)}
              />
              <button
                type="button"
                disabled={saving}
                className="primary-button !min-h-[40px] !py-1.5 !px-4 text-xs font-extrabold"
                onClick={() =>
                  void saveControls(
                    { breakHours, holidayUntil: holidayUntil || null },
                    "Hours saved.",
                  )
                }
              >
                Save hours
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 2. Location & Pickup Instructions */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "location"}
          onClick={() => toggleSection("location")}
        >
          <span className="cg-vendor-settings-icon">
            <MapPin size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Location &amp; Handover Pin
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {shopLocation?.address?.trim() ||
                controls.landmarkNote ||
                "Pin kitchen on Chopify Map & add pickup notes"}
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "location" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "location" && (
          <div className="cg-vendor-settings-panel space-y-3">
            {shopLocation && onShopLocationChange && (
              <InlineChopifyMapPicker
                value={shopLocation}
                onChange={onShopLocationChange}
                addressLabel="Kitchen pickup address (picked from Chopify Map)"
              />
            )}
            <input
              className="auth-text-input !h-10"
              placeholder="Landmark (e.g. Opposite Total Fuel Station)"
              value={landmarkNote}
              onChange={(e) => setLandmarkNote(e.target.value)}
            />
            <input
              className="auth-text-input !h-10"
              placeholder="Courier handover instructions (e.g. Back counter)"
              value={handoverInstructions}
              onChange={(e) => setHandoverInstructions(e.target.value)}
            />
            <button
              type="button"
              disabled={saving}
              className="primary-button min-h-[42px] w-full text-xs font-extrabold"
              onClick={async () => {
                await saveControls(
                  { landmarkNote, handoverInstructions },
                  onSaveShopLocation
                    ? "Kitchen location & handover notes saved."
                    : "Handover instructions saved.",
                );
                if (onSaveShopLocation) {
                  await onSaveShopLocation();
                }
              }}
            >
              {saving ? "Saving…" : "Save location & pickup notes"}
            </button>
          </div>
        )}
      </div>

      {/* 3. Payouts & Wallet Summary */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "payouts"}
          onClick={() => toggleSection("payouts")}
        >
          <span className="cg-vendor-settings-icon is-yellow">
            <Wallet size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Payouts &amp; MoMo Wallet
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
              {momoNumber
                ? `${(momoNetwork || "MoMo").toUpperCase()} · ${momoNumber}`
                : "Setup needed"}{" "}
              · {feePct}% fee
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "payouts" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "payouts" && (
          <div className="cg-vendor-settings-panel space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] p-2.5">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Account
                </span>
                <strong className="mt-0.5 block truncate text-foreground">
                  {momoAccountName || "Not set"}
                </strong>
              </div>
              <div className="rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] p-2.5">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Mode
                </span>
                <strong className="mt-0.5 block truncate text-foreground">{payoutModeLabel}</strong>
              </div>
              <div className="rounded-xl border border-[#16a34a]/30 bg-[#ecfdf5] p-2.5">
                <span className="block text-[10px] font-bold uppercase text-[#166534]">
                  Platform fee
                </span>
                <strong className="mt-0.5 block tabular-nums text-[#14532d]">
                  {feePct}% on withdrawal
                </strong>
              </div>
              <div className="rounded-xl border border-[#eab308]/40 bg-[#fef9c3] p-2.5">
                <span className="block text-[10px] font-bold uppercase text-[#713f12]">
                  Withdrawal window
                </span>
                <strong className="mt-0.5 block text-[#1a2e05]">6:00 PM – 10:00 PM GMT</strong>
              </div>
            </div>

            <div className="rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-foreground">
                  Automatic payout schedule
                </span>
                <span className="text-[11px] font-bold text-[#14532d]">
                  {(controls.payoutFrequency ?? "daily") === "weekly"
                    ? "Weekly (Day 7 · 12 PM)"
                    : "Daily (6:00 PM)"}
                </span>
              </div>
              <div
                className="cg-vendor-seg-tabs"
                role="tablist"
                aria-label="Automatic payout schedule"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={(controls.payoutFrequency ?? "daily") === "daily"}
                  disabled={saving}
                  className={`cg-vendor-seg-btn ${(controls.payoutFrequency ?? "daily") === "daily" ? "is-active" : ""}`}
                  onClick={() =>
                    void saveControls(
                      { payoutFrequency: "daily" },
                      "Daily auto-payout active (6:00 PM GMT; manual window 6:00 PM – 10:00 PM GMT).",
                    )
                  }
                >
                  Daily · 6:00 PM
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={controls.payoutFrequency === "weekly"}
                  disabled={saving}
                  className={`cg-vendor-seg-btn ${controls.payoutFrequency === "weekly" ? "is-active" : ""}`}
                  onClick={() =>
                    void saveControls(
                      { payoutFrequency: "weekly" },
                      "Weekly auto-payout active (accumulates 7 days net, pays Day 7 at 12:00 PM GMT).",
                    )
                  }
                >
                  Weekly · Day 7 Noon
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {(controls.payoutFrequency ?? "daily") === "weekly"
                  ? "Verified sales accumulate across 7 days (minus platform commission) and auto-disburse to your MoMo on Day 7 at 12:00 PM GMT."
                  : "Eligible daily sales auto-disburse at 6:00 PM GMT. Any additional orders delivered between 6:00 PM and 10:00 PM GMT can be withdrawn immediately."}
              </p>
            </div>

            <button
              type="button"
              className="primary-button min-h-[40px] w-full text-xs font-extrabold"
              onClick={onOpenPayouts}
            >
              Open Payouts &amp; Withdraw
            </button>
          </div>
        )}
      </div>

      {/* 4. Alerts & Sounds */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "alerts"}
          onClick={() => toggleSection("alerts")}
        >
          <span className="cg-vendor-settings-icon">
            <BellRing size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Alerts &amp; Order Alarm
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {soundEnabled ? "Alarm ON" : "Muted"} · Repeat {controls.repeatChimeSeconds ?? 20}s
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "alerts" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "alerts" && (
          <div className="cg-vendor-settings-panel space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={`cg-vendor-toggle-tile ${soundEnabled ? "is-on" : ""}`}
                onClick={onToggleSound}
              >
                {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
                <span>{soundEnabled ? "Alarm ON" : "Alarm Muted"}</span>
              </button>
              <button type="button" className="cg-vendor-toggle-tile" onClick={onTestChime}>
                <BellRing size={16} />
                <span>Test chime</span>
              </button>
              {wakeLockSupported && (
                <button
                  type="button"
                  className={`cg-vendor-toggle-tile ${keepAwake ? "is-on" : ""}`}
                  onClick={onToggleKeepAwake}
                >
                  <Smartphone size={16} />
                  <span>{keepAwake && wakeLockActive ? "Screen Awake" : "Keep Awake"}</span>
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                className={`cg-vendor-toggle-tile ${(controls.payoutAlertsEnabled ?? true) ? "is-on" : ""}`}
                onClick={() =>
                  void saveControls({
                    payoutAlertsEnabled: !(controls.payoutAlertsEnabled ?? true),
                  })
                }
              >
                <Wallet size={16} />
                <span>Payout alerts</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground">Repeat chime</span>
              <div className="flex gap-1.5">
                {[10, 20, 30, 60].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={saving}
                    onClick={() => void saveControls({ repeatChimeSeconds: sec })}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums transition ${
                      (controls.repeatChimeSeconds ?? 20) === sec
                        ? "border-[var(--vendor-green)] bg-[var(--vendor-green)] text-white"
                        : "border-[#dce7df] bg-[#f6faf7] text-foreground"
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2">
              <span className="text-xs font-bold text-foreground">Low-rating alerts</span>
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  void saveControls({
                    lowRatingAlertsEnabled: !(controls.lowRatingAlertsEnabled ?? true),
                  })
                }
                className={`cg-vendor-pill-toggle ${(controls.lowRatingAlertsEnabled ?? true) ? "is-on" : ""}`}
              >
                {(controls.lowRatingAlertsEnabled ?? true) ? "On" : "Off"}
              </button>
            </div>

            <WebPushCard isAuthenticated roleLabel="instant order alerts" compact />
          </div>
        )}
      </div>

      {/* 5. Verification & Compliance */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "compliance"}
          onClick={() => toggleSection("compliance")}
        >
          <span className="cg-vendor-settings-icon">
            <ShieldCheck size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Verification &amp; Hygiene
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {isPending ? "Pending Admin approval" : "Verified"} ·{" "}
              {ghanaCardId ? "ID on file" : "ID needed"}
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "compliance" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "compliance" && (
          <div className="cg-vendor-settings-panel space-y-2.5">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] p-2.5">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Ghana Card
                </span>
                <strong className="mt-0.5 block truncate">{ghanaCardId || "Not added"}</strong>
              </div>
              <div className="rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] p-2.5">
                <span className="block text-[10px] font-bold uppercase text-muted-foreground">
                  Hygiene cert
                </span>
                <strong className="mt-0.5 block truncate">
                  {hygieneCertNumber || "Not added"}
                  {hygieneCertExpiry ? ` · ${hygieneCertExpiry}` : ""}
                </strong>
              </div>
            </div>
            <label className="outline-button min-h-[42px] w-full cursor-pointer justify-center text-xs font-bold">
              <Upload size={14} />
              {uploadingCert
                ? "Uploading certificate…"
                : controls.hygieneCertUrl
                  ? "Replace certificate photo"
                  : "Upload hygiene certificate"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploadingCert}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadHygieneCert(file);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        )}
      </div>

      {/* 6. Order & Kitchen Rules */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "rules"}
          onClick={() => toggleSection("rules")}
        >
          <span className="cg-vendor-settings-icon">
            <SlidersHorizontal size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Order &amp; Kitchen Rules
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
              Pack {money(controls.defaultPackagingFeePesewas ?? 0)} · Min{" "}
              {money(controls.minOrderPesewas ?? 0)}
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "rules" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "rules" && (
          <div className="cg-vendor-settings-panel space-y-2.5">
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                <span>Auto-pause (min)</span>
                <input
                  type="number"
                  min={5}
                  max={180}
                  placeholder="Off"
                  className="auth-text-input !h-10 tabular-nums"
                  value={autoPauseDraft}
                  onChange={(e) => setAutoPauseDraft(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                <span>Packaging fee (GH¢)</span>
                <input
                  type="number"
                  min={0}
                  step="0.50"
                  placeholder="0.00"
                  className="auth-text-input !h-10 tabular-nums"
                  value={packagingFeeDraft}
                  onChange={(e) => setPackagingFeeDraft(e.target.value)}
                />
              </label>
              <label className="space-y-1 text-[11px] font-bold text-muted-foreground">
                <span>Min order (GH¢)</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  placeholder="0.00"
                  className="auth-text-input !h-10 tabular-nums"
                  value={minOrderDraft}
                  onChange={(e) => setMinOrderDraft(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              disabled={saving}
              className="primary-button min-h-[40px] w-full text-xs font-extrabold"
              onClick={() =>
                void saveControls(
                  {
                    autoPauseMinutes: autoPauseDraft.trim()
                      ? Math.max(5, Math.min(180, Math.round(Number(autoPauseDraft))))
                      : null,
                    defaultPackagingFeePesewas: Math.max(
                      0,
                      Math.round((Number(packagingFeeDraft) || 0) * 100),
                    ),
                    minOrderPesewas: Math.max(0, Math.round((Number(minOrderDraft) || 0) * 100)),
                  },
                  "Order rules saved.",
                )
              }
            >
              Save rules
            </button>
          </div>
        )}
      </div>

      {/* 7. Team / Staff Access */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "team"}
          onClick={() => toggleSection("team")}
        >
          <span className="cg-vendor-settings-icon">
            <Users size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Team &amp; Staff Access
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {staffMembers.length} {staffMembers.length === 1 ? "member" : "members"} · Order-only
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "team" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "team" && (
          <div className="cg-vendor-settings-panel space-y-2.5">
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                className="auth-text-input !h-10"
                placeholder="Staff name"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
              />
              <input
                className="auth-text-input !h-10"
                placeholder="Phone or email"
                value={staffContact}
                onChange={(e) => setStaffContact(e.target.value)}
              />
              <select
                className="auth-text-input !h-10"
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as "kitchen" | "cashier")}
              >
                <option value="kitchen">Kitchen staff</option>
                <option value="cashier">Cashier</option>
              </select>
            </div>
            <button
              type="button"
              disabled={saving}
              className="primary-button min-h-[40px] w-full text-xs font-extrabold"
              onClick={handleInviteStaff}
            >
              <UserPlus size={14} /> Add staff member
            </button>

            {staffMembers.length > 0 && (
              <div className="space-y-2">
                {staffMembers.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <strong className="block truncate text-xs font-extrabold text-foreground">
                        {member.name}
                      </strong>
                      <span className="text-[11px] text-muted-foreground">
                        {member.contact} · {member.role}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void saveControls({
                            staffMembers: staffMembers.map((m) =>
                              m.id === member.id ? { ...m, active: !m.active } : m,
                            ),
                          })
                        }
                        className={`cg-vendor-pill-toggle ${member.active ? "is-on" : ""}`}
                      >
                        {member.active ? "Active" : "Paused"}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        aria-label={`Remove ${member.name}`}
                        onClick={() =>
                          void saveControls({
                            staffMembers: staffMembers.filter((m) => m.id !== member.id),
                          })
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e2ebe5] bg-white text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 8. Display & Printing Preferences */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "display"}
          onClick={() => toggleSection("display")}
        >
          <span className="cg-vendor-settings-icon">
            <LayoutDashboard size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Display &amp; Receipt Print
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              {dashboardMode === "simple" ? "Simple View" : "Full View"} ·{" "}
              {(controls.compactReceiptMode ?? "a6").toUpperCase()}
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "display" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "display" && (
          <div className="cg-vendor-settings-panel space-y-3">
            <div className="cg-vendor-seg-tabs" role="tablist" aria-label="Dashboard mode">
              <button
                type="button"
                role="tab"
                aria-selected={dashboardMode === "simple"}
                disabled={switchingDashboardMode}
                className={`cg-vendor-seg-btn ${dashboardMode === "simple" ? "is-active" : ""}`}
                onClick={() => onSwitchDashboardMode("simple")}
              >
                Simple View
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={dashboardMode === "full"}
                disabled={switchingDashboardMode}
                className={`cg-vendor-seg-btn ${dashboardMode === "full" ? "is-active" : ""}`}
                onClick={() => onSwitchDashboardMode("full")}
              >
                Full View
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Printer size={14} className="text-primary" />
                Receipt size
              </span>
              <div className="flex gap-1.5">
                {(["a6", "80mm", "58mm"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      void saveControls(
                        { compactReceiptMode: fmt },
                        `Receipt format set to ${fmt.toUpperCase()}.`,
                      )
                    }
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold uppercase transition ${
                      (controls.compactReceiptMode ?? "a6") === fmt
                        ? "border-[var(--vendor-green)] bg-[var(--vendor-green)] text-white"
                        : "border-[#dce7df] bg-[#f6faf7] text-foreground"
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 9. Help & Support */}
      <div className="cg-vendor-settings-item">
        <button
          type="button"
          className="cg-vendor-settings-trigger"
          aria-expanded={openKey === "support"}
          onClick={() => toggleSection("support")}
        >
          <span className="cg-vendor-settings-icon is-yellow">
            <Headphones size={17} />
          </span>
          <span className="min-w-0 flex-1 text-left">
            <strong className="block truncate text-sm font-extrabold text-foreground">
              Help &amp; Platform Terms
            </strong>
            <span className="block truncate text-[11px] text-muted-foreground">
              Disputes, payout help &amp; fee policy
            </span>
          </span>
          <ChevronDown
            size={16}
            className={`shrink-0 text-muted-foreground transition-transform ${openKey === "support" ? "rotate-180" : ""}`}
          />
        </button>

        {openKey === "support" && (
          <div className="cg-vendor-settings-panel space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="primary-button min-h-[40px] text-xs font-extrabold"
                onClick={onOpenSupport}
              >
                <Headphones size={14} /> Report issue
              </button>
              <button
                type="button"
                className="outline-button min-h-[40px] text-xs font-bold"
                onClick={onOpenPayouts}
              >
                <Wallet size={14} /> Payout help
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#e2ebe5] bg-[#f8fbf9] px-3 py-2 text-[11px] font-bold text-muted-foreground">
              <span>{feePct}% fee · Withdraw 6 PM – 10 PM GMT</span>
              <span className="flex items-center gap-3">
                <Link to="/terms" className="text-[var(--vendor-green)] underline">
                  Terms
                </Link>
                <Link to="/privacy" className="text-[var(--vendor-green)] underline">
                  Privacy
                </Link>
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

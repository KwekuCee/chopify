import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Megaphone, Send, Store } from "lucide-react";
import { toast } from "sonner";
import { buildVendorSpotlightCopy } from "@/lib/growth";
import { broadcastVendorMarketingCampaignFn } from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import type { AdminDashboardData, RegisteredVendorSummary } from "@/lib/ops-types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AdminMarketingPanel({ data }: { data: AdminDashboardData }) {
  const queryClient = useQueryClient();
  const vendors = [...data.vendors].sort((a, b) => {
    if (a.source === "signup" && b.source !== "signup") return -1;
    if (b.source === "signup" && a.source !== "signup") return 1;
    return a.name.localeCompare(b.name);
  });

  const [selectedVendorId, setSelectedVendorId] = useState<string>(() => vendors[0]?.id ?? "");
  const selectedVendor = vendors.find((v) => v.id === selectedVendorId) ?? vendors[0] ?? null;

  const defaultForVendor = (vendor: RegisteredVendorSummary | null) =>
    vendor
      ? buildVendorSpotlightCopy({
          vendorId: vendor.id,
          vendorName: vendor.name,
          cuisine: vendor.cuisine,
        })
      : { headline: "", description: "", menuUrl: "", smsMessage: "", emailSubject: "" };

  const [headline, setHeadline] = useState<string>(() => defaultForVendor(selectedVendor).headline);
  const [description, setDescription] = useState<string>(
    () => defaultForVendor(selectedVendor).description,
  );
  const [sending, setSending] = useState(false);
  const [expandedCampId, setExpandedCampId] = useState<string | null>(null);

  const customerEmails = new Set(
    data.customers.map((c) => c.email.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)),
  );
  const customerPhones = new Set(
    data.customers.map((c) => c.phone.trim()).filter((p) => p.replace(/\D/g, "").length >= 9),
  );

  const handleSelectVendor = (vendor: RegisteredVendorSummary) => {
    setSelectedVendorId(vendor.id);
    const nextCopy = defaultForVendor(vendor);
    setHeadline(nextCopy.headline);
    setDescription(nextCopy.description);
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendor) {
      toast.error("Select a vendor first.");
      return;
    }
    setSending(true);
    try {
      const trimmedHeadline = headline.trim();
      const trimmedDescription = description.trim();
      const res = await broadcastVendorMarketingCampaignFn({
        data: {
          vendorId: selectedVendor.id,
          ...(trimmedHeadline ? { headline: trimmedHeadline } : {}),
          ...(trimmedDescription ? { description: trimmedDescription } : {}),
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
      ]);
      toast.success(
        `Sent: ${res.campaign.emailRecipientCount} email · ${res.campaign.smsRecipientCount} SMS.`,
      );
    } catch (err) {
      toast.error(
        reportAndFormatError(
          "admin.marketing-broadcast",
          err,
          "Could not send campaign.",
          "general",
        ),
      );
    } finally {
      setSending(false);
    }
  };

  const campaigns = data.marketingCampaigns ?? [];

  return (
    <div className="admin-shell-stack">
      <div className="grid grid-cols-3 gap-2.5">
        <div className="admin-panel py-3">
          <span className="admin-hint block">Customers</span>
          <strong className="cg-mono-num text-lg font-extrabold text-foreground">
            {data.customers.length}
          </strong>
        </div>
        <div className="admin-panel py-3">
          <span className="admin-hint block">Email reach</span>
          <strong className="cg-mono-num text-lg font-extrabold text-foreground">
            {customerEmails.size}
          </strong>
        </div>
        <div className="admin-panel py-3">
          <span className="admin-hint block">SMS reach</span>
          <strong className="cg-mono-num text-lg font-extrabold text-foreground">
            {customerPhones.size}
          </strong>
        </div>
      </div>

      <section className="admin-panel space-y-3">
        <div className="admin-panel-head mb-0">
          <h2 className="admin-panel-title flex items-center gap-1.5">
            <Megaphone size={15} className="text-primary" />
            Promote kitchen
          </h2>
          <span className="admin-hint">
            {customerEmails.size} email · {customerPhones.size} SMS
          </span>
        </div>

        <form className="space-y-3" onSubmit={(e) => void handleBroadcast(e)}>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label className="admin-hint block mb-1" htmlFor="mkt-vendor">
                Kitchen
              </label>
              <select
                id="mkt-vendor"
                value={selectedVendor?.id ?? ""}
                onChange={(e) => {
                  const found = vendors.find((v) => v.id === e.target.value);
                  if (found) handleSelectVendor(found);
                }}
                className="admin-input"
              >
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.cuisine})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="admin-hint block mb-1" htmlFor="mkt-headline">
                Headline
              </label>
              <input
                id="mkt-headline"
                type="text"
                maxLength={120}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="New kitchen on Chopify"
                className="admin-input"
                required
              />
            </div>
          </div>

          <div>
            <label className="admin-hint block mb-1" htmlFor="mkt-desc">
              Message
            </label>
            <textarea
              id="mkt-desc"
              rows={2}
              maxLength={320}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short pitch sent via Email and SMS..."
              className="admin-input min-h-[68px]"
              required
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending || !selectedVendor}
              className="admin-icon-btn admin-icon-btn--primary"
            >
              <Send size={13} />
              {sending ? "Sending…" : "Send campaign"}
            </button>
          </div>
        </form>
      </section>

      {campaigns.length > 0 && (
        <section className="admin-panel space-y-2.5">
          <div className="admin-panel-head mb-0">
            <h2 className="admin-panel-title flex items-center gap-1.5">
              <Store size={14} className="text-primary" />
              Sent ({campaigns.length})
            </h2>
          </div>
          <div className="admin-list">
            {campaigns.map((camp) => {
              const isOpen = expandedCampId === camp.id;
              return (
                <div key={camp.id} className="admin-row">
                  <button
                    type="button"
                    className="admin-row-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedCampId(isOpen ? null : camp.id)}
                  >
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <strong className="truncate text-foreground">{camp.headline}</strong>
                      <span className="admin-hint shrink-0">{camp.vendorName}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-xs">
                      <span className="admin-hint tabular-nums">
                        {camp.emailRecipientCount}E · {camp.smsRecipientCount}S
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
                    <div className="admin-row-body space-y-1 text-xs">
                      <p className="text-foreground">{camp.description}</p>
                      <span className="admin-hint block">
                        {new Date(camp.createdAt).toLocaleString("en-GB")}
                      </span>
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

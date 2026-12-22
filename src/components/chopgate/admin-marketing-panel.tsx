import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Mail, Megaphone, Send, Smartphone, Sparkles, Store, Users } from "lucide-react";
import { toast } from "sonner";
import { buildVendorSpotlightCopy } from "@/lib/growth";
import { broadcastVendorMarketingCampaignFn } from "@/lib/ops.functions";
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

  const previewCopy = selectedVendor
    ? buildVendorSpotlightCopy({
        vendorId: selectedVendor.id,
        vendorName: selectedVendor.name,
        cuisine: selectedVendor.cuisine,
        headline,
        description,
      })
    : null;

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendor) {
      toast.error("Select a vendor to promote first.");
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
        `Spotlight sent for ${res.campaign.vendorName}: ${res.campaign.emailRecipientCount} email(s) & ${res.campaign.smsRecipientCount} SMS queued.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send vendor spotlight.");
    } finally {
      setSending(false);
    }
  };

  const campaigns = data.marketingCampaigns ?? [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="metric-card">
          <span>
            <Users size={15} className="inline mr-1 text-primary" />
            Registered Customers
          </span>
          <b className="tabular-nums">{data.customers.length}</b>
          <p>Active customer accounts on Chopify</p>
        </div>
        <div className="metric-card">
          <span>
            <Mail size={15} className="inline mr-1 text-primary" />
            Email Reach (Resend)
          </span>
          <b className="tabular-nums">{customerEmails.size}</b>
          <p>Verified customer email addresses</p>
        </div>
        <div className="metric-card">
          <span>
            <Smartphone size={15} className="inline mr-1 text-primary" />
            SMS Reach (mNotify BMS)
          </span>
          <b className="tabular-nums">{customerPhones.size}</b>
          <p>Active Ghana mobile numbers</p>
        </div>
      </div>

      <section className="checkout-section space-y-4">
        <div className="section-heading">
          <div>
            <h2>
              <Megaphone size={18} className="inline mr-2 text-primary" />
              Promote a New or Featured Kitchen
            </h2>
            <p className="small muted">
              Send an email and SMS together to all customers introducing a kitchen, sharing what
              they serve, and linking directly to their menu.
            </p>
          </div>
          <span className="subtle-tag">EMAIL + SMS TOGETHER</span>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Quick-pick a kitchen ({vendors.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {vendors.map((v) => {
              const isSelected = selectedVendor?.id === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleSelectVendor(v)}
                  className={`flex items-start justify-between gap-2 rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-card text-foreground hover:bg-muted/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-sm truncate">
                      <Store size={14} className="shrink-0 text-primary" />
                      <span className="truncate">{v.name}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground truncate">
                      {v.cuisine} · {v.status.toUpperCase()}
                    </div>
                  </div>
                  {v.source === "signup" && <span className="subtle-tag shrink-0">NEW SIGNUP</span>}
                </button>
              );
            })}
          </div>
        </div>

        <form
          className="space-y-3 border-t border-border pt-4"
          onSubmit={(e) => void handleBroadcast(e)}
        >
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block space-y-1 text-xs font-semibold text-foreground">
              Selected kitchen
              <select
                value={selectedVendor?.id ?? ""}
                onChange={(e) => {
                  const found = vendors.find((v) => v.id === e.target.value);
                  if (found) handleSelectVendor(found);
                }}
                className="auth-text-input w-full text-sm"
              >
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.cuisine})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-xs font-semibold text-foreground">
              Campaign headline
              <input
                type="text"
                maxLength={120}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="New Kitchen on Chopify!"
                className="auth-text-input w-full text-sm"
                required
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-semibold text-foreground">
            Short description of this kitchen (included in Email &amp; SMS)
            <textarea
              rows={3}
              maxLength={320}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe signature dishes, portion sizes, or special lunch items so customers explore their menu."
              className="auth-text-input w-full text-sm"
              required
            />
          </label>

          {previewCopy && (
            <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold text-foreground">
                <Sparkles size={14} className="text-primary" />
                Live SMS &amp; Email preview
              </div>
              <p className="text-muted-foreground">
                <strong className="text-foreground">SMS:</strong> {previewCopy.smsMessage}
              </p>
              <p className="text-muted-foreground">
                <strong className="text-foreground">Email Subject:</strong>{" "}
                {previewCopy.emailSubject}
              </p>
              <p className="text-muted-foreground">
                <strong className="text-foreground">Menu Link:</strong> {previewCopy.menuUrl}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-muted-foreground">
              Will notify <strong>{customerEmails.size}</strong> email subscriber(s) and{" "}
              <strong>{customerPhones.size}</strong> SMS customer number(s) together.
            </span>
            <button
              type="submit"
              disabled={sending || !selectedVendor}
              className="primary-button min-h-[46px]"
            >
              <Send size={16} />
              {sending ? "Sending Email & SMS…" : "Send Email & SMS to All Customers"}
            </button>
          </div>
        </form>
      </section>

      <section className="checkout-section space-y-3">
        <div className="section-heading">
          <h2>Sent Marketing Spotlights ({campaigns.length})</h2>
          <span className="subtle-tag">CAMPAIGN LOG</span>
        </div>
        {campaigns.length === 0 ? (
          <p className="small muted">
            No vendor spotlight campaigns sent yet. Pick a newly added kitchen above to announce
            them to customers.
          </p>
        ) : (
          <div className="space-y-2.5">
            {campaigns.map((camp) => (
              <article key={camp.id} className="ops-order space-y-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <strong className="text-sm text-foreground">{camp.headline}</strong>
                    <div className="text-xs text-muted-foreground">
                      {camp.vendorName} · {new Date(camp.createdAt).toLocaleString("en-GB")}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    <span className="subtle-tag">
                      Email: {camp.emailRecipientCount} ({camp.emailChannel})
                    </span>
                    <span className="subtle-tag">
                      SMS: {camp.smsRecipientCount} ({camp.smsChannel})
                    </span>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">{camp.description}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

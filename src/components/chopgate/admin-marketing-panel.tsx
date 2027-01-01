import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Mail, Megaphone, MessageSquare, Send, Store } from "lucide-react";
import { toast } from "sonner";
import { buildVendorSpotlightCopy } from "@/lib/growth";
import { broadcastVendorMarketingCampaignFn } from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";
import {
  AdminEmptyState,
  AdminInitials,
  AdminPageHeader,
  AdminStatStrip,
  AdminSurface,
} from "@/components/chopgate/admin-ui";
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
    <div className="space-y-5">
      <AdminPageHeader
        title="Marketing"
        description="Spotlight a kitchen to customers via Email and SMS, preview your message live, and track sent campaigns."
      />

      <AdminStatStrip
        items={[
          {
            label: "Total customers",
            value: data.customers.length,
            detail: "Registered audience",
          },
          {
            label: "Email reach",
            value: customerEmails.size,
            detail: "Verified email addresses",
          },
          {
            label: "SMS reach",
            value: customerPhones.size,
            detail: "Reachable phone numbers",
          },
          {
            label: "Campaigns sent",
            value: campaigns.length,
            detail: "Spotlight broadcasts",
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)] lg:items-stretch">
        <AdminSurface className="flex flex-col p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-0.5">
              <h2 className="text-sm font-semibold text-foreground">Promote a kitchen</h2>
              <p className="text-xs text-muted-foreground">
                Broadcasts simultaneously to your email and SMS audience.
              </p>
            </div>
            <Megaphone size={17} className="shrink-0 text-primary" aria-hidden="true" />
          </div>

          <form
            className="flex flex-1 flex-col gap-4 pt-4"
            onSubmit={(e) => void handleBroadcast(e)}
          >
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-foreground" htmlFor="mkt-vendor">
                Featured kitchen
              </label>
              <select
                id="mkt-vendor"
                value={selectedVendor?.id ?? ""}
                onChange={(e) => {
                  const found = vendors.find((v) => v.id === e.target.value);
                  if (found) handleSelectVendor(found);
                }}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
              >
                {vendors.length === 0 ? (
                  <option value="">No kitchens available</option>
                ) : (
                  vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.cuisine})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  className="block text-xs font-semibold text-foreground"
                  htmlFor="mkt-headline"
                >
                  Headline
                </label>
                <span className="tabular-nums font-mono text-[11px] text-muted-foreground">
                  {headline.length}/120
                </span>
              </div>
              <input
                id="mkt-headline"
                type="text"
                maxLength={120}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Fresh waakye now open on Chopify"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-foreground" htmlFor="mkt-desc">
                  Message
                </label>
                <span className="tabular-nums font-mono text-[11px] text-muted-foreground">
                  {description.length}/320
                </span>
              </div>
              <textarea
                id="mkt-desc"
                rows={4}
                maxLength={320}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Write a crisp, appetizing announcement for Email and SMS..."
                className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                required
              />
            </div>

            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Mail size={13} /> {customerEmails.size} email
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <MessageSquare size={13} /> {customerPhones.size} SMS
                </span>
              </div>
              <button
                type="submit"
                disabled={sending || !selectedVendor}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send size={13} />
                {sending ? "Sending…" : "Send campaign"}
              </button>
            </div>
          </form>
        </AdminSurface>

        <AdminSurface className="flex flex-col p-5 sm:p-6">
          <div className="border-b border-border pb-4">
            <h2 className="text-sm font-semibold text-foreground">Live message preview</h2>
            <p className="text-xs text-muted-foreground">
              How this spotlight appears to customers.
            </p>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-5 pt-4">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <AdminInitials name={selectedVendor?.name || "Kitchen"} size="lg" />
                <div className="min-w-0">
                  <strong className="block truncate text-sm font-bold text-foreground">
                    {selectedVendor?.name || "Select a kitchen"}
                  </strong>
                  <span className="block truncate text-xs text-muted-foreground">
                    {selectedVendor?.cuisine || "Cuisine"}
                  </span>
                </div>
              </div>

              <div className="space-y-2 border-y border-border py-4">
                <p className="text-[15px] font-bold leading-snug text-foreground text-balance">
                  {headline.trim() || "Your headline appears here"}
                </p>
                <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                  {description.trim() ||
                    "Write a short message on the left to preview your broadcast copy."}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 text-[11.5px] text-muted-foreground">
              <div className="flex items-center justify-between gap-2">
                <span>Delivery channels</span>
                <span className="font-medium text-foreground">Email + SMS</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Estimated recipients</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {customerEmails.size} E · {customerPhones.size} S
                </span>
              </div>
            </div>
          </div>
        </AdminSurface>
      </div>

      <AdminSurface className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Campaign history</h2>
            <p className="text-[11.5px] text-muted-foreground">
              Previously sent kitchen spotlight broadcasts.
            </p>
          </div>
          <span className="tabular-nums font-mono text-xs text-muted-foreground">
            {campaigns.length} total
          </span>
        </div>

        {campaigns.length === 0 ? (
          <AdminEmptyState
            icon={<Store size={20} />}
            title="No campaigns sent yet"
            description="Select a kitchen above and send your first spotlight email and SMS broadcast."
          />
        ) : (
          <div className="divide-y divide-border">
            {campaigns.map((camp) => {
              const isOpen = expandedCampId === camp.id;
              return (
                <div key={camp.id} className={isOpen ? "bg-muted/25" : ""}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 sm:px-5"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedCampId(isOpen ? null : camp.id)}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <AdminInitials name={camp.vendorName} size="sm" />
                      <div className="min-w-0">
                        <strong className="block truncate text-[13px] font-semibold text-foreground">
                          {camp.headline}
                        </strong>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                          <span>{camp.vendorName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(camp.createdAt).toLocaleDateString("en-GB", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {camp.emailRecipientCount}E · {camp.smsRecipientCount}S
                      </span>
                      <ChevronDown
                        size={15}
                        className={`text-muted-foreground transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-border/70 px-4 py-3.5 space-y-1.5 text-xs sm:px-5">
                      <p className="leading-relaxed text-foreground">{camp.description}</p>
                      <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                        Sent {new Date(camp.createdAt).toLocaleString("en-GB")}
                      </span>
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

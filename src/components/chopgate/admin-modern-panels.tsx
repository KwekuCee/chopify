import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bike,
  CheckCircle2,
  Command,
  CreditCard,
  Download,
  ReceiptText,
  Search,
  Store,
  TrendingUp,
  X,
} from "lucide-react";
import { money } from "@/lib/money";
import { buildCsvDocument, downloadCsvFile, pesewasToCsvGhs } from "@/lib/csv-export";
import type {
  ConnectedOrder,
  RegisteredDispatchCourier,
  RegisteredVendorSummary,
  VendorPayoutRecord,
} from "@/lib/ops-types";
import {
  buildAdminGlobalSearchResults,
  computeAdminDailyUnitEconomics,
  computeAdminSlaExceptions,
  type AdminCommandSearchResult,
} from "@/lib/portal-modernization";
import type { AdminTab } from "@/components/chopgate/provider";
import { toast } from "sonner";

export function AdminCommandPalette({
  open,
  onOpenChange,
  orders,
  vendors,
  couriers,
  payouts,
  onNavigateTab,
  onFocusOrderSearch,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  orders: ConnectedOrder[];
  vendors: RegisteredVendorSummary[];
  couriers: RegisteredDispatchCourier[];
  payouts: VendorPayoutRecord[];
  onNavigateTab: (tab: AdminTab) => void;
  onFocusOrderSearch: (query: string) => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const results = useMemo(
    () => buildAdminGlobalSearchResults(query, { orders, vendors, couriers, payouts }, 14),
    [query, orders, vendors, couriers, payouts],
  );

  const handleSelect = (item: AdminCommandSearchResult) => {
    onNavigateTab(item.targetTab);
    if (item.kind === "order") {
      const orderNum = item.title.split(" · ")[0] ?? "";
      onFocusOrderSearch(orderNum);
    }
    onOpenChange(false);
  };

  if (!open) return null;

  return (
    <div
      className="cg-cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Global admin search"
      onClick={() => onOpenChange(false)}
    >
      <div className="cg-cmdk-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search size={17} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search #CH- orders, phone numbers, vendors, couriers, or Moolre refs..."
            className="w-full border-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            aria-label="Search orders, vendors, couriers, and payouts"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close global search"
          >
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {query.trim().length === 0 ? (
            <div className="space-y-2 px-3 py-5 text-center">
              <p className="text-sm font-semibold text-foreground">
                Jump directly to any order, kitchen, courier, or Moolre payout
              </p>
              <p className="text-xs text-muted-foreground">
                Try typing an order code (e.g. CH-), a MoMo number, a kitchen name, or a payout
                reference.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {[
                  { label: "Dispatch board", tab: "dispatch" as AdminTab },
                  { label: "Vendors", tab: "vendors" as AdminTab },
                  { label: "Couriers", tab: "couriers" as AdminTab },
                  { label: "Finance ledger", tab: "ledger" as AdminTab },
                  { label: "Support tickets", tab: "tickets" as AdminTab },
                ].map((shortcut) => (
                  <button
                    key={shortcut.tab}
                    type="button"
                    className="outline-button min-h-[36px] text-xs"
                    onClick={() => {
                      onNavigateTab(shortcut.tab);
                      onOpenChange(false);
                    }}
                  >
                    {shortcut.label}
                  </button>
                ))}
              </div>
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No orders, vendors, couriers, or payouts matched “{query.trim()}”.
            </div>
          ) : (
            <ul className="space-y-1">
              {results.map((item) => {
                const Icon =
                  item.kind === "order"
                    ? ReceiptText
                    : item.kind === "vendor"
                      ? Store
                      : item.kind === "courier"
                        ? Bike
                        : CreditCard;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelect(item)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-primary">
                          <Icon size={15} />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-foreground">
                            {item.title}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="cg-mono-num text-[11px] font-semibold uppercase text-muted-foreground">
                          {item.meta}
                        </span>
                        <ArrowRight size={14} className="text-muted-foreground" />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground">
          <span>Press Esc to close</span>
          <span className="inline-flex items-center gap-1 font-semibold">
            <Command size={11} />K Global Search
          </span>
        </div>
      </div>
    </div>
  );
}

export function AdminSlaExceptionsFeed({
  orders,
  payouts,
  onInspect,
}: {
  orders: ConnectedOrder[];
  payouts: VendorPayoutRecord[];
  onInspect: (targetTab: AdminTab, referenceId: string) => void;
}) {
  const exceptions = useMemo(() => computeAdminSlaExceptions(orders, payouts), [orders, payouts]);

  if (exceptions.length === 0) {
    return (
      <div
        className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50/60 px-4 py-3 text-xs dark:bg-emerald-950/20"
        role="status"
      >
        <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          <span>
            SLA health: All live orders, pickups, and Moolre payouts are within target windows.
          </span>
        </div>
        <span className="cg-mono-num font-bold text-emerald-700 dark:text-emerald-300">
          0 exceptions
        </span>
      </div>
    );
  }

  const criticalCount = exceptions.filter((e) => e.severity === "critical").length;

  return (
    <section className="cg-sla-strip" aria-label="Operations SLA exceptions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-foreground">
          <AlertTriangle size={16} className="shrink-0 text-destructive" />
          <span>Needs attention now</span>
        </div>
        <span className="cg-mono-num text-xs font-bold text-destructive">
          {criticalCount > 0 ? `${criticalCount} critical · ` : ""}
          {exceptions.length} open SLA alert{exceptions.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="space-y-2">
        {exceptions.slice(0, 6).map((item) => (
          <div key={item.id} className="cg-sla-row">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                    item.severity === "critical" ? "bg-red-600" : "bg-amber-500"
                  }`}
                  aria-hidden="true"
                />
                <strong className="text-xs font-bold text-foreground">{item.title}</strong>
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {item.severity}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">{item.detail}</p>
            </div>
            <button
              type="button"
              className="outline-button min-h-[38px] shrink-0 whitespace-nowrap text-xs"
              onClick={() => onInspect(item.targetTab, item.referenceId)}
            >
              Inspect
              <ArrowRight size={13} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AdminUnitEconomicsCard({
  orders,
  payouts,
}: {
  orders: ConnectedOrder[];
  payouts: VendorPayoutRecord[];
}) {
  const [scope, setScope] = useState<"today" | "all">("all");
  const todayPrefix = new Date().toISOString().slice(0, 10);

  const metrics = useMemo(
    () =>
      computeAdminDailyUnitEconomics(orders, payouts, scope === "today" ? todayPrefix : undefined),
    [orders, payouts, scope, todayPrefix],
  );

  const handleExportCsv = () => {
    const todayMetrics = computeAdminDailyUnitEconomics(orders, payouts, todayPrefix);
    const allMetrics = computeAdminDailyUnitEconomics(orders, payouts);
    const headers = [
      "Period",
      "Valid Orders",
      "Gross GMV (GHS)",
      "Food Subtotal (GHS)",
      "Platform Commission (GHS)",
      "Vendor Net Share (GHS)",
      "Delivery Fee Pool (GHS)",
      "Promo & Referral Burn (GHS)",
      "Net Platform Contribution (GHS)",
      "Moolre Payouts Paid (GHS)",
      "Moolre Payouts Pending (GHS)",
    ];
    const rows = [
      [
        `Today (${todayPrefix})`,
        todayMetrics.orderCount,
        pesewasToCsvGhs(todayMetrics.grossGmvPesewas),
        pesewasToCsvGhs(todayMetrics.foodGmvPesewas),
        pesewasToCsvGhs(todayMetrics.platformCommissionPesewas),
        pesewasToCsvGhs(todayMetrics.vendorNetSharePesewas),
        pesewasToCsvGhs(todayMetrics.deliveryFeesPesewas),
        pesewasToCsvGhs(todayMetrics.promoBurnPesewas),
        pesewasToCsvGhs(todayMetrics.netPlatformContributionPesewas),
        pesewasToCsvGhs(todayMetrics.moolrePaidPayoutsPesewas),
        pesewasToCsvGhs(todayMetrics.moolrePendingPayoutsPesewas),
      ],
      [
        "All-Time Recorded",
        allMetrics.orderCount,
        pesewasToCsvGhs(allMetrics.grossGmvPesewas),
        pesewasToCsvGhs(allMetrics.foodGmvPesewas),
        pesewasToCsvGhs(allMetrics.platformCommissionPesewas),
        pesewasToCsvGhs(allMetrics.vendorNetSharePesewas),
        pesewasToCsvGhs(allMetrics.deliveryFeesPesewas),
        pesewasToCsvGhs(allMetrics.promoBurnPesewas),
        pesewasToCsvGhs(allMetrics.netPlatformContributionPesewas),
        pesewasToCsvGhs(allMetrics.moolrePaidPayoutsPesewas),
        pesewasToCsvGhs(allMetrics.moolrePendingPayoutsPesewas),
      ],
    ];
    const csv = buildCsvDocument(headers, rows);
    downloadCsvFile(`chopify-unit-economics-${todayPrefix}.csv`, csv);
    toast.success("Downloaded Chopify Unit Economics & P&L CSV.");
  };

  return (
    <section className="cg-surface-panel mb-5 space-y-4" aria-label="Unit economics and daily P&L">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <TrendingUp size={18} className="text-primary" />
            Unit economics &amp; net platform contribution
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Real-time integer-pesewa breakdown of GMV, retained commission, vendor net share, promo
            burn, and Moolre settlements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl border border-border bg-muted p-1"
            role="group"
            aria-label="P&L period"
          >
            <button
              type="button"
              onClick={() => setScope("today")}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                scope === "today"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Today ({todayPrefix})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-bold transition-colors ${
                scope === "all"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All-time
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="outline-button min-h-[40px] whitespace-nowrap text-xs"
          >
            <Download size={14} />
            Export P&amp;L CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-background p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Gross GMV ({metrics.orderCount} orders)
          </div>
          <div className="cg-mono-num mt-1 text-xl font-extrabold text-foreground">
            {money(metrics.grossGmvPesewas)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Food {money(metrics.foodGmvPesewas)} · Delivery {money(metrics.deliveryFeesPesewas)}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Net platform contribution
          </div>
          <div
            className={`cg-mono-num mt-1 text-xl font-extrabold ${
              metrics.netPlatformContributionPesewas >= 0 ? "text-emerald-700" : "text-destructive"
            }`}
          >
            {metrics.netPlatformContributionPesewas < 0 ? "-" : ""}
            {money(Math.abs(metrics.netPlatformContributionPesewas))}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Commission {money(metrics.platformCommissionPesewas)} − Promo burn{" "}
            {money(metrics.promoBurnPesewas)}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Vendor net share &amp; Moolre payouts
          </div>
          <div className="cg-mono-num mt-1 text-xl font-extrabold text-foreground">
            {money(metrics.vendorNetSharePesewas)}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Paid {money(metrics.moolrePaidPayoutsPesewas)} · Processing{" "}
            <span className="cg-mono-num font-semibold text-foreground">
              {money(metrics.moolrePendingPayoutsPesewas)}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

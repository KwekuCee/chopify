import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bike,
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
          <Search size={16} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search order, phone, vendor, courier, payout..."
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

        <div className="max-h-[360px] overflow-y-auto p-2">
          {query.trim().length === 0 ? (
            <div className="flex flex-wrap justify-center gap-2 px-3 py-4">
              {[
                { label: "Orders", tab: "dispatch" as AdminTab },
                { label: "Handover", tab: "handover" as AdminTab },
                { label: "Vendors", tab: "vendors" as AdminTab },
                { label: "Couriers", tab: "couriers" as AdminTab },
                { label: "Finances", tab: "ledger" as AdminTab },
                { label: "Tickets", tab: "tickets" as AdminTab },
              ].map((shortcut) => (
                <button
                  key={shortcut.tab}
                  type="button"
                  className="admin-icon-btn"
                  onClick={() => {
                    onNavigateTab(shortcut.tab);
                    onOpenChange(false);
                  }}
                >
                  {shortcut.label}
                </button>
              ))}
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-7 text-center text-xs text-muted-foreground">
              No match for “{query.trim()}”.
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
                      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-muted"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-primary">
                          <Icon size={14} />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-foreground">
                            {item.title}
                          </div>
                          <div className="admin-hint truncate">{item.subtitle}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="cg-mono-num text-[11px] font-semibold uppercase text-muted-foreground">
                          {item.meta}
                        </span>
                        <ArrowRight size={13} className="text-muted-foreground" />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground">
          <span>Esc to close</span>
          <span className="inline-flex items-center gap-1 font-semibold">
            <Command size={11} />K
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
    return null;
  }

  return (
    <section className="admin-panel border-destructive/30" aria-label="Urgent alerts">
      <div className="admin-panel-head mb-2">
        <div className="flex items-center gap-2 text-xs font-bold text-destructive">
          <AlertTriangle size={14} className="shrink-0" />
          <span>Alerts ({exceptions.length})</span>
        </div>
      </div>

      <div className="admin-list">
        {exceptions.slice(0, 5).map((item) => (
          <div
            key={item.id}
            className="admin-row flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  item.severity === "critical" ? "bg-destructive" : "bg-amber-500"
                }`}
                aria-hidden="true"
              />
              <strong className="truncate text-foreground">{item.title}</strong>
              <span className="admin-hint hidden truncate sm:inline">{item.detail}</span>
            </div>
            <button
              type="button"
              className="admin-icon-btn shrink-0"
              onClick={() => onInspect(item.targetTab, item.referenceId)}
            >
              Open
              <ArrowRight size={12} />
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
        "All-Time",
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
    toast.success("Unit economics CSV exported.");
  };

  return (
    <section className="admin-panel space-y-3" aria-label="Unit economics">
      <div className="admin-panel-head mb-0">
        <h2 className="admin-panel-title flex items-center gap-2">
          <TrendingUp size={15} className="text-primary" />
          Unit economics
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted p-0.5" role="group">
            <button
              type="button"
              onClick={() => setScope("today")}
              className={`min-h-[30px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                scope === "today"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`min-h-[30px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                scope === "all"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All-time
            </button>
          </div>

          <button type="button" onClick={handleExportCsv} className="admin-icon-btn">
            <Download size={13} />
            CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-background p-3">
          <div className="admin-hint">GMV ({metrics.orderCount})</div>
          <div className="cg-mono-num mt-0.5 text-lg font-extrabold text-foreground">
            {money(metrics.grossGmvPesewas)}
          </div>
          <div className="admin-hint mt-0.5">
            Food {money(metrics.foodGmvPesewas)} · Del {money(metrics.deliveryFeesPesewas)}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background p-3">
          <div className="admin-hint">Net contribution</div>
          <div
            className={`cg-mono-num mt-0.5 text-lg font-extrabold ${
              metrics.netPlatformContributionPesewas >= 0 ? "text-emerald-700" : "text-destructive"
            }`}
          >
            {metrics.netPlatformContributionPesewas < 0 ? "-" : ""}
            {money(Math.abs(metrics.netPlatformContributionPesewas))}
          </div>
          <div className="admin-hint mt-0.5">
            Comm {money(metrics.platformCommissionPesewas)} − Promo{" "}
            {money(metrics.promoBurnPesewas)}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-background p-3">
          <div className="admin-hint">Vendor share</div>
          <div className="cg-mono-num mt-0.5 text-lg font-extrabold text-foreground">
            {money(metrics.vendorNetSharePesewas)}
          </div>
          <div className="admin-hint mt-0.5">
            Paid {money(metrics.moolrePaidPayoutsPesewas)} · Pending{" "}
            {money(metrics.moolrePendingPayoutsPesewas)}
          </div>
        </div>
      </div>
    </section>
  );
}

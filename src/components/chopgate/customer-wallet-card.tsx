import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bike,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Utensils,
  Wallet,
  Wifi,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  CUSTOMER_WALLET_DEPOSIT_PRESETS_PESEWAS,
  CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS,
  CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS,
  CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS,
  deriveChopifyCardLast4,
  filterCustomerWalletTransactions,
  type CustomerWalletHistoryFilter,
} from "@/lib/customer-wallet";
import { reportAndFormatError } from "@/lib/user-errors";
import { money } from "@/lib/money";
import type { CustomerWalletTransaction, MomoNetwork } from "@/lib/ops-types";
import {
  getCustomerWalletFn,
  initiateCustomerWalletDepositFn,
  verifyCustomerWalletDepositFn,
  withdrawCustomerWalletFn,
} from "@/lib/ops.functions";

type CustomerWalletCardProps = {
  accountId: string;
  customerName?: string;
  defaultEmail?: string;
  defaultPhone?: string;
};

type ActivePanel = "none" | "deposit" | "withdraw";

function formatShortTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GH", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function getTxPresentation(tx: CustomerWalletTransaction) {
  switch (tx.type) {
    case "deposit":
      return {
        label: "Wallet Deposit",
        icon: ArrowDownLeft,
        badgeClass: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        amountClass: "text-emerald-700 dark:text-emerald-400",
      };
    case "withdrawal":
      return {
        label: "MoMo Withdrawal",
        icon: ArrowUpRight,
        badgeClass: "bg-amber-500/14 text-amber-800 dark:text-amber-300",
        amountClass: "text-foreground",
      };
    case "dispatch_payment":
      return {
        label: "Dispatch Payment",
        icon: Bike,
        badgeClass: "bg-primary/10 text-primary",
        amountClass: "text-foreground",
      };
    case "refund":
      return {
        label: "Wallet Refund",
        icon: RotateCcw,
        badgeClass: "bg-sky-500/12 text-sky-700 dark:text-sky-300",
        amountClass: "text-emerald-700 dark:text-emerald-400",
      };
    case "order_payment":
    default:
      return {
        label: "Meal Payment",
        icon: ShoppingBag,
        badgeClass: "bg-primary/10 text-primary",
        amountClass: "text-foreground",
      };
  }
}

export function CustomerWalletCard({
  accountId,
  customerName,
  defaultEmail,
  defaultPhone,
}: CustomerWalletCardProps) {
  const qc = useQueryClient();

  // Balance is covered by default for privacy — tap the eye (peek) icon to reveal
  const [showBalance, setShowBalance] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>("none");
  const [historyFilter, setHistoryFilter] = useState<CustomerWalletHistoryFilter>("all");

  // Deposit form state
  const [depositAmountGhs, setDepositAmountGhs] = useState<string>("50");
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const autoVerifiedRef = useRef<string | null>(null);

  // Withdrawal form state
  const [withdrawAmountGhs, setWithdrawAmountGhs] = useState<string>("");
  const [withdrawPhone, setWithdrawPhone] = useState<string>(defaultPhone ?? "");
  const [withdrawNetwork, setWithdrawNetwork] = useState<MomoNetwork>("mtn");

  useEffect(() => {
    if (defaultPhone && !withdrawPhone) {
      setWithdrawPhone(defaultPhone);
    }
  }, [defaultPhone, withdrawPhone]);

  const {
    data: wallet,
    isLoading,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["customer-wallet", accountId],
    queryFn: () => getCustomerWalletFn(),
    enabled: Boolean(accountId),
    staleTime: 10_000,
  });

  const depositMutation = useMutation({
    mutationFn: async (pesewas: number) =>
      initiateCustomerWalletDepositFn({
        data: {
          amountPesewas: pesewas,
          ...(defaultEmail?.trim() ? { customerEmail: defaultEmail.trim() } : {}),
        },
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["customer-wallet", accountId] });
      if (res.checkoutUrl && typeof window !== "undefined") {
        toast.info("Opening secure deposit checkout...");
        window.location.assign(res.checkoutUrl);
      } else {
        toast.success(`Deposit started (${res.reference}).`);
      }
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError(
          "customer-wallet.deposit",
          err,
          "Could not start wallet deposit right now. Please try again.",
          "payment",
        ),
      );
    },
  });

  const verifyMutation = useMutation({
    mutationFn: async (reference: string) => {
      setVerifyingRef(reference);
      return verifyCustomerWalletDepositFn({ data: { reference } });
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["customer-wallet", accountId] });
      if (res.ok && res.status === "success") {
        toast.success(res.message || "Deposit confirmed and added to your Chopify Wallet!");
      } else if (res.status === "pending") {
        toast.info(res.message || "Deposit is still confirming. Tap Verify again shortly.");
      } else {
        toast.error(res.message || "Deposit did not complete.");
      }
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError(
          "customer-wallet.verify",
          err,
          "We couldn't verify this deposit yet. Please try again shortly.",
          "payment",
        ),
      );
    },
    onSettled: () => {
      setVerifyingRef(null);
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: async (payload: {
      amountPesewas: number;
      momoNumber: string;
      momoNetwork: MomoNetwork;
    }) => withdrawCustomerWalletFn({ data: payload }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["customer-wallet", accountId] });
      toast.success(res.message);
      setWithdrawAmountGhs("");
      setActivePanel("none");
      setHistoryFilter("withdrawals");
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError(
          "customer-wallet.withdraw",
          err,
          "Could not process your withdrawal right now. Please try again.",
          "payment",
        ),
      );
    },
  });

  const { mutate: verifyDeposit } = verifyMutation;

  // Auto-verify returning deposit redirect (?walletRef=CWALLET...)
  useEffect(() => {
    if (typeof window === "undefined" || !accountId) return;
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get("walletRef")?.trim();
    if (!refParam || autoVerifiedRef.current === refParam) return;
    autoVerifiedRef.current = refParam;
    verifyDeposit(refParam);
    params.delete("walletRef");
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);
  }, [accountId, verifyDeposit]);

  const balancePesewas = wallet?.balancePesewas ?? 0;
  const totalDepositedPesewas = wallet?.totalDepositedPesewas ?? 0;
  const totalSpentPesewas = wallet?.totalSpentPesewas ?? 0;
  const totalWithdrawnPesewas = wallet?.totalWithdrawnPesewas ?? 0;
  const transactions = useMemo(() => wallet?.transactions ?? [], [wallet?.transactions]);
  const pendingTopups = useMemo(() => wallet?.pendingTopups ?? [], [wallet?.pendingTopups]);

  const parsedDepositPesewas = Math.round(Number(depositAmountGhs || "0") * 100);
  const depositAmountValid =
    Number.isFinite(parsedDepositPesewas) &&
    parsedDepositPesewas >= CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS &&
    parsedDepositPesewas <= CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS;

  const parsedWithdrawPesewas = Math.round(Number(withdrawAmountGhs || "0") * 100);
  const withdrawAmountValid =
    Number.isFinite(parsedWithdrawPesewas) &&
    parsedWithdrawPesewas >= CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS &&
    parsedWithdrawPesewas <= balancePesewas;
  const withdrawPhoneValid = withdrawPhone.replace(/\D/g, "").length >= 9;

  const filteredTransactions = useMemo(
    () => filterCustomerWalletTransactions(transactions, historyFilter),
    [transactions, historyFilter],
  );

  const counts = useMemo(
    () => ({
      all: transactions.length,
      deposits: filterCustomerWalletTransactions(transactions, "deposits").length,
      withdrawals: filterCustomerWalletTransactions(transactions, "withdrawals").length,
      payments: filterCustomerWalletTransactions(transactions, "payments").length,
    }),
    [transactions],
  );

  const cardHolderDisplay = (customerName?.trim() || "CHOPIFY MEMBER").toUpperCase();
  const cardLast4 = useMemo(() => deriveChopifyCardLast4(accountId), [accountId]);

  const maskMoney = (pesewas: number) => (showBalance ? money(pesewas) : "GH¢ •••••");

  return (
    <div className="space-y-5">
      {/* Virtual Visa-Style Chopify Wallet Card */}
      <div className="mx-auto w-full max-w-[440px]">
        <div
          className="relative overflow-hidden rounded-[24px] p-5 sm:p-6 text-white shadow-[0_22px_50px_-14px_rgba(125,18,32,0.48)] ring-1 ring-white/15 select-none"
          style={{
            background:
              "linear-gradient(135deg, #16090b 0%, #4b0c16 44%, #8d1323 78%, #b51b2b 100%)",
          }}
        >
          {/* Decorative guilloché rings & warm gold shimmer */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-14 -top-14 h-56 w-56 rounded-full border border-white/10"
            style={{
              background:
                "radial-gradient(circle, rgba(251,191,36,0.22) 0%, rgba(251,191,36,0) 68%)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-16 h-60 w-60 rounded-full border border-white/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-10 bottom-10 h-32 w-32 rounded-full border border-amber-300/15"
          />

          {/* Top Row: Brand & Contactless */}
          <div className="relative flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/14 backdrop-blur-sm ring-1 ring-white/20">
                <Wallet size={16} className="text-amber-300" />
              </span>
              <div>
                <p className="text-[14px] font-black tracking-tight leading-none text-white">
                  Chopify<span className="text-amber-300">.</span>
                </p>
                <p className="mt-0.5 text-[9.5px] font-bold uppercase tracking-[0.2em] text-white/70">
                  Virtual Wallet
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-white/12 px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.14em] text-amber-200 ring-1 ring-white/15">
                GHS
              </span>
              <Wifi
                size={18}
                className="rotate-90 text-white/75"
                strokeWidth={2}
                aria-hidden="true"
              />
            </div>
          </div>

          {/* Center Row: Metallic EMV Chip + Covered Balance with Peek Icon */}
          <div className="relative mt-5 flex items-center justify-between gap-3">
            {/* Metallic EMV Chip */}
            <div
              aria-hidden="true"
              className="relative h-9 w-12 shrink-0 overflow-hidden rounded-[8px] border border-amber-200/60 shadow-inner"
              style={{
                background:
                  "linear-gradient(135deg, #fde68a 0%, #d99b26 48%, #fef08a 76%, #b47712 100%)",
              }}
            >
              <span className="absolute inset-x-0 top-1/2 h-[1px] -translate-y-1/2 bg-amber-950/35" />
              <span className="absolute inset-y-0 left-1/3 w-[1px] bg-amber-950/35" />
              <span className="absolute inset-y-0 right-1/3 w-[1px] bg-amber-950/35" />
              <span className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border border-amber-950/30" />
            </div>

            <div className="min-w-0 flex-1 text-right">
              <span className="block text-[9.5px] font-bold uppercase tracking-[0.16em] text-white/65">
                Available Balance
              </span>
              <div className="mt-1 flex items-center justify-end gap-2">
                <strong
                  data-testid="wallet-card-balance"
                  className="text-[26px] sm:text-[30px] font-black leading-none tracking-tight tabular-nums text-white"
                >
                  {isLoading ? "GH¢ •••••" : showBalance ? money(balancePesewas) : "GH¢ •••••"}
                </strong>
                <button
                  type="button"
                  onClick={() => setShowBalance((v) => !v)}
                  aria-label={showBalance ? "Hide balance" : "Show balance"}
                  aria-pressed={showBalance}
                  title={showBalance ? "Hide balance" : "Reveal balance"}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/14 text-white transition hover:bg-white/24 focus:outline-none focus:ring-2 focus:ring-amber-300/70"
                >
                  {showBalance ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          {/* Masked Virtual Card Number */}
          <div className="relative mt-5 flex items-center justify-between font-mono text-[13px] sm:text-[14px] tracking-[0.22em] text-white/85">
            <span>••••</span>
            <span>••••</span>
            <span>••••</span>
            <span className="font-bold text-white">{cardLast4}</span>
          </div>

          {/* Bottom Row: Cardholder Name + Chopify Pay Mark */}
          <div className="relative mt-5 flex items-end justify-between gap-3 border-t border-white/12 pt-3.5">
            <div className="min-w-0">
              <span className="block text-[8.5px] font-bold uppercase tracking-[0.18em] text-white/60">
                Cardholder
              </span>
              <p className="mt-0.5 truncate text-[12.5px] font-extrabold tracking-[0.09em] text-white">
                {cardHolderDisplay}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="flex items-center -space-x-2" aria-hidden="true">
                <span className="h-5 w-5 rounded-full bg-amber-400/90 ring-1 ring-white/20" />
                <span className="h-5 w-5 rounded-full bg-rose-400/85 ring-1 ring-white/20" />
              </div>
              <span className="text-[11px] font-black italic tracking-[0.1em] text-white/95">
                CHOPIFY PAY
              </span>
            </div>
          </div>
        </div>

        {/* Right underneath the Virtual Card: Deposit & Withdraw */}
        <div className="mt-3.5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setActivePanel((prev) => (prev === "deposit" ? "none" : "deposit"))}
            className={`inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold transition shadow-sm ${
              activePanel === "deposit"
                ? "bg-primary text-primary-foreground ring-2 ring-primary/35"
                : "bg-primary text-primary-foreground hover:opacity-95"
            }`}
          >
            <ArrowDownLeft size={17} strokeWidth={2.4} />
            Deposit
          </button>

          <button
            type="button"
            onClick={() => setActivePanel((prev) => (prev === "withdraw" ? "none" : "withdraw"))}
            className={`inline-flex items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-extrabold transition shadow-sm ${
              activePanel === "withdraw"
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-card text-foreground hover:bg-muted/60"
            }`}
          >
            <ArrowUpRight size={17} strokeWidth={2.4} />
            Withdraw
          </button>
        </div>

        {/* Expandable Deposit Drawer */}
        {activePanel === "deposit" && (
          <section className="mt-3.5 rounded-2xl border border-primary/20 bg-card p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">
                  Deposit to Chopify Wallet
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Top up via Mobile Money or Card · Instant credit
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePanel("none")}
                aria-label="Close deposit panel"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {CUSTOMER_WALLET_DEPOSIT_PRESETS_PESEWAS.map((preset) => {
                const ghsValue = String(preset / 100);
                const selected = depositAmountGhs === ghsValue;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDepositAmountGhs(ghsValue)}
                    className={`rounded-xl border px-2 py-2 text-xs font-extrabold tabular-nums transition ${
                      selected
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-border bg-background text-foreground hover:border-primary/40"
                    }`}
                  >
                    GH¢{preset / 100}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                  GH¢
                </span>
                <input
                  type="number"
                  min={CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS / 100}
                  max={CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS / 100}
                  step="1"
                  inputMode="decimal"
                  value={depositAmountGhs}
                  onChange={(e) => setDepositAmountGhs(e.target.value)}
                  placeholder="Enter amount"
                  aria-label="Deposit amount in Ghana Cedis"
                  className="w-full rounded-xl border border-input bg-background py-2.5 pl-11 pr-3 text-sm font-bold tabular-nums text-foreground outline-none focus:border-primary"
                />
              </div>
              <button
                type="button"
                disabled={!depositAmountValid || depositMutation.isPending}
                onClick={() => {
                  if (!depositAmountValid) return;
                  depositMutation.mutate(parsedDepositPesewas);
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground shadow-sm transition hover:opacity-95 disabled:opacity-50"
              >
                {depositMutation.isPending ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Opening...
                  </>
                ) : (
                  <>
                    <ArrowDownLeft size={15} />
                    Deposit {depositAmountValid ? money(parsedDepositPesewas) : ""}
                  </>
                )}
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Min {money(CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS)} · Max{" "}
              {money(CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS)}. Zero fees on Chopify orders &amp;
              dispatch.
            </p>
          </section>
        )}

        {/* Expandable Withdraw Drawer */}
        {activePanel === "withdraw" && (
          <section className="mt-3.5 rounded-2xl border border-border bg-card p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-foreground">Withdraw to Mobile Money</h3>
                <p className="text-[11px] text-muted-foreground">
                  Available: <strong className="tabular-nums">{money(balancePesewas)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePanel("none")}
                aria-label="Close withdraw panel"
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2.5">
              {/* Amount input with Max button */}
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                  <label htmlFor="wallet-withdraw-amount">Amount (GH¢)</label>
                  {balancePesewas >= CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS && (
                    <button
                      type="button"
                      onClick={() => setWithdrawAmountGhs((balancePesewas / 100).toFixed(2))}
                      className="font-bold text-primary hover:underline"
                    >
                      Use max ({money(balancePesewas)})
                    </button>
                  )}
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                    GH¢
                  </span>
                  <input
                    id="wallet-withdraw-amount"
                    type="number"
                    min={CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS / 100}
                    max={Math.max(CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS, balancePesewas) / 100}
                    step="0.50"
                    inputMode="decimal"
                    value={withdrawAmountGhs}
                    onChange={(e) => setWithdrawAmountGhs(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-input bg-background py-2.5 pl-11 pr-3 text-sm font-bold tabular-nums text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Network choice */}
              <div>
                <span className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                  Mobile Money Network
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "mtn", label: "MTN MoMo" },
                      { id: "telecel", label: "Telecel" },
                      { id: "airteltigo", label: "AT Money" },
                    ] as const
                  ).map((net) => (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => setWithdrawNetwork(net.id)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                        withdrawNetwork === net.id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-foreground hover:bg-muted/40"
                      }`}
                    >
                      {net.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* MoMo number */}
              <div>
                <label
                  htmlFor="wallet-withdraw-phone"
                  className="mb-1 block text-[11px] font-semibold text-muted-foreground"
                >
                  Mobile Money Number
                </label>
                <div className="relative">
                  <Smartphone
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    id="wallet-withdraw-phone"
                    type="tel"
                    inputMode="tel"
                    value={withdrawPhone}
                    onChange={(e) => setWithdrawPhone(e.target.value)}
                    placeholder="024 000 0000"
                    className="w-full rounded-xl border border-input bg-background py-2.5 pl-9 pr-3 text-sm font-semibold text-foreground outline-none focus:border-primary"
                  />
                </div>
              </div>

              {balancePesewas < CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] font-medium text-amber-900 dark:text-amber-200">
                  Minimum withdrawal is {money(CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS)}. Deposit
                  funds first to build your balance.
                </p>
              )}

              <button
                type="button"
                disabled={!withdrawAmountValid || !withdrawPhoneValid || withdrawMutation.isPending}
                onClick={() => {
                  if (!withdrawAmountValid || !withdrawPhoneValid) return;
                  withdrawMutation.mutate({
                    amountPesewas: parsedWithdrawPesewas,
                    momoNumber: withdrawPhone.trim(),
                    momoNetwork: withdrawNetwork,
                  });
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-foreground px-4 py-2.5 text-sm font-bold text-background transition hover:opacity-90 disabled:opacity-45"
              >
                {withdrawMutation.isPending ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Processing withdrawal...
                  </>
                ) : (
                  <>
                    <ArrowUpRight size={15} />
                    Withdraw {withdrawAmountValid ? money(parsedWithdrawPesewas) : "to MoMo"}
                  </>
                )}
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Pending Deposits Verification Banner */}
      {pendingTopups.length > 0 && (
        <div className="mx-auto w-full max-w-[440px] rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
            <Clock size={14} />
            Pending deposits awaiting confirmation
          </div>
          {pendingTopups.map((item) => (
            <div
              key={item.reference}
              className="flex items-center justify-between gap-2 rounded-xl bg-background/85 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <strong className="font-bold tabular-nums text-foreground">
                  {money(item.amountPesewas)}
                </strong>
                <span className="ml-2 font-mono text-[10.5px] text-muted-foreground">
                  {item.reference}
                </span>
              </div>
              <button
                type="button"
                disabled={verifyingRef === item.reference}
                onClick={() => verifyMutation.mutate(item.reference)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground disabled:opacity-60"
              >
                {verifyingRef === item.reference ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={12} />
                )}
                Verify
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Compact Wallet Overview Strip */}
      <div className="mx-auto grid w-full max-w-[440px] grid-cols-3 gap-2">
        <div className="rounded-2xl border border-border bg-card px-3 py-2.5">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            Deposited
          </span>
          <strong className="mt-0.5 block truncate text-[13px] font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
            {maskMoney(totalDepositedPesewas)}
          </strong>
        </div>
        <div className="rounded-2xl border border-border bg-card px-3 py-2.5">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            Spent
          </span>
          <strong className="mt-0.5 block truncate text-[13px] font-extrabold tabular-nums text-foreground">
            {maskMoney(totalSpentPesewas)}
          </strong>
        </div>
        <div className="rounded-2xl border border-border bg-card px-3 py-2.5">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            Withdrawn
          </span>
          <strong className="mt-0.5 block truncate text-[13px] font-extrabold tabular-nums text-foreground">
            {maskMoney(totalWithdrawnPesewas)}
          </strong>
        </div>
      </div>

      {/* Transaction History */}
      <section
        aria-label="Transaction History"
        className="mx-auto w-full max-w-[440px] rounded-2xl border border-border bg-card p-4 shadow-sm space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold tracking-tight text-foreground">
              Transaction History
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Deposits, withdrawals, meal &amp; dispatch payments
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            aria-label="Refresh wallet transactions"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition hover:text-foreground disabled:opacity-50"
          >
            <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
          </button>
        </div>

        {/* Filter Tabs: All | Deposits | Withdrawals | Payments */}
        <div
          role="tablist"
          aria-label="Filter transactions"
          className="grid grid-cols-4 gap-1 rounded-xl bg-muted/65 p-1"
        >
          {(
            [
              { id: "all", label: "All", count: counts.all },
              { id: "deposits", label: "Deposits", count: counts.deposits },
              { id: "withdrawals", label: "Withdraw", count: counts.withdrawals },
              { id: "payments", label: "Payments", count: counts.payments },
            ] as const
          ).map((tab) => {
            const active = historyFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setHistoryFilter(tab.id)}
                className={`rounded-lg px-1.5 py-1.5 text-[11px] font-bold transition ${
                  active
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
                {tab.count > 0 && (
                  <span className="ml-1 text-[10px] opacity-70 tabular-nums">{tab.count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Transaction Feed */}
        {isLoading ? (
          <div className="space-y-2 py-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-14 animate-pulse rounded-xl bg-muted/50"
                aria-hidden="true"
              />
            ))}
          </div>
        ) : filteredTransactions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-7 text-center space-y-2">
            <p className="text-xs font-bold text-foreground">
              {historyFilter === "deposits"
                ? "No deposits yet"
                : historyFilter === "withdrawals"
                  ? "No withdrawals yet"
                  : historyFilter === "payments"
                    ? "No card payments yet"
                    : "No wallet transactions yet"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {historyFilter === "withdrawals"
                ? "Withdrawals to MTN MoMo, Telecel Cash, or AT Money will appear here."
                : "Deposit funds into your Chopify Wallet to pay for lunch and dispatch rides in one tap."}
            </p>
            {historyFilter !== "withdrawals" && (
              <button
                type="button"
                onClick={() => setActivePanel("deposit")}
                className="mt-1 inline-flex items-center gap-1 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground"
              >
                <ArrowDownLeft size={13} />
                Make your first deposit
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-border/80">
            {filteredTransactions.map((tx) => {
              const ui = getTxPresentation(tx);
              const Icon = ui.icon;
              const isCredit = tx.amountPesewas > 0;
              return (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${ui.badgeClass}`}
                    >
                      <Icon size={16} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <strong className="truncate text-[12.5px] font-bold text-foreground">
                          {tx.description || ui.label}
                        </strong>
                        {tx.status !== "completed" && (
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                              tx.status === "pending"
                                ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                                : "bg-destructive/15 text-destructive"
                            }`}
                          >
                            {tx.status}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[10.5px] text-muted-foreground">
                        {formatShortTimestamp(tx.createdAt)} ·{" "}
                        <span className="font-mono text-[10px]">{tx.reference}</span>
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <strong
                      className={`block text-[13px] font-extrabold tabular-nums ${ui.amountClass}`}
                    >
                      {isCredit ? "+" : "−"}
                      {money(Math.abs(tx.amountPesewas))}
                    </strong>
                    <span className="block text-[10px] text-muted-foreground tabular-nums">
                      Bal {showBalance ? money(tx.balanceAfterPesewas) : "••••"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Spend Links + Security Assurance */}
      <div className="mx-auto w-full max-w-[440px] space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Link
            to="/"
            className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-muted/40"
          >
            <Utensils size={14} className="text-primary" />
            Order Lunch
          </Link>
          <Link
            to="/orders"
            className="flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-muted/40"
          >
            <Bike size={14} className="text-primary" />
            Track Orders
          </Link>
        </div>

        <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-muted-foreground">
          <ShieldCheck size={13} className="text-emerald-600" />
          Protected Chopify Wallet · Zero checkout fees · Instant payment
        </p>
      </div>
    </div>
  );
}

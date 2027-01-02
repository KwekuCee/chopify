import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS,
  CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS,
} from "@/lib/customer-wallet";
import {
  getCustomerWalletFn,
  initiateCustomerWalletDepositFn,
  verifyCustomerWalletDepositFn,
} from "@/lib/ops.functions";
import { reportAndFormatError } from "@/lib/user-errors";

const PRESET_AMOUNTS_PESEWAS = [2_000, 5_000, 10_000, 20_000];

export function CustomerWalletCard({
  accountId,
  defaultEmail,
}: {
  accountId: string;
  defaultEmail?: string;
}) {
  const queryClient = useQueryClient();
  const [amountGhs, setAmountGhs] = useState("50");
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const autoVerifiedRef = useRef<string | null>(null);

  const {
    data: wallet,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["customer-wallet", accountId],
    queryFn: () => getCustomerWalletFn(),
    enabled: Boolean(accountId),
    staleTime: 10_000,
  });

  const depositMutation = useMutation({
    mutationFn: async (pesewas: number) => {
      return initiateCustomerWalletDepositFn({
        data: {
          amountPesewas: pesewas,
          customerEmail: defaultEmail?.trim() || undefined,
        },
      });
    },
    onSuccess: (res) => {
      toast.success("Opening secure deposit checkout…");
      void queryClient.invalidateQueries({ queryKey: ["customer-wallet", accountId] });
      window.location.assign(res.checkoutUrl);
    },
    onError: (err) => {
      toast.error(
        reportAndFormatError(
          "customer-wallet.deposit",
          err,
          "We couldn't start your wallet deposit right now. Please try again.",
          "payment",
        ),
      );
    },
  });

  const verifyMutation = useMutation({
    mutationFn: (reference: string) => {
      setVerifyingRef(reference);
      return verifyCustomerWalletDepositFn({ data: { reference } });
    },
    onSuccess: (res) => {
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.info(res.message);
      }
      void queryClient.invalidateQueries({ queryKey: ["customer-wallet", accountId] });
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

  const parsedPesewas = Math.round(Number(amountGhs || "0") * 100);
  const amountValid =
    Number.isFinite(parsedPesewas) &&
    parsedPesewas >= CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS &&
    parsedPesewas <= CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS;

  const balancePesewas = wallet?.balancePesewas ?? 0;
  const totalDepositedPesewas = wallet?.totalDepositedPesewas ?? 0;
  const totalSpentPesewas = wallet?.totalSpentPesewas ?? 0;
  const transactions = wallet?.transactions ?? [];
  const pendingDeposits = wallet?.pendingDeposits ?? [];

  return (
    <section className="space-y-4" aria-labelledby="chopify-wallet-heading">
      {/* Wallet Hero */}
      <div className="rounded-3xl bg-gradient-to-br from-[#064e3b] via-[#065f46] to-[#047857] p-5 text-white shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-200/90">
              Chopify Wallet
            </p>
            <h2
              id="chopify-wallet-heading"
              className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums text-white"
            >
              {isLoading ? "…" : money(balancePesewas)}
            </h2>
            <p className="mt-1 text-xs text-emerald-100/90">
              Pay instantly for meals, delivery fees, and courier pickups — zero cash at drop.
            </p>
          </div>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white">
            <Wallet size={22} />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-white/15 pt-3.5">
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-200/80">
              Total Deposited
            </span>
            <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
              {money(totalDepositedPesewas)}
            </span>
          </div>
          <div>
            <span className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-200/80">
              Total Spent
            </span>
            <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
              {money(totalSpentPesewas)}
            </span>
          </div>
        </div>
      </div>

      {/* Pending deposits verification banner */}
      {pendingDeposits.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-3.5 dark:border-amber-800/40 dark:bg-amber-950/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
              <Clock size={14} />
              <span>Pending deposits ({pendingDeposits.length})</span>
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              className="text-[11px] font-semibold text-amber-800 underline dark:text-amber-300"
            >
              Refresh
            </button>
          </div>
          <div className="mt-2.5 space-y-2">
            {pendingDeposits.map((pending) => (
              <div
                key={pending.reference}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 px-3 py-2 text-xs dark:bg-zinc-900/60"
              >
                <div>
                  <span className="font-bold tabular-nums text-foreground">
                    {money(pending.amountPesewas)}
                  </span>
                  <span className="ml-2 font-mono text-[10px] text-muted-foreground">
                    {pending.reference.slice(0, 14)}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={verifyMutation.isPending}
                  onClick={() => verifyMutation.mutate(pending.reference)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                >
                  <RefreshCw
                    size={12}
                    className={verifyingRef === pending.reference ? "animate-spin" : ""}
                  />
                  {verifyingRef === pending.reference ? "Checking…" : "Verify deposit"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Deposit card */}
      <div className="account-card space-y-4">
        <div>
          <h3 className="text-sm font-bold text-foreground">Deposit to Chopify Wallet</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Top up via Mobile Money or card (GH¢5.00 – GH¢5,000.00). Funds are available immediately
            once confirmed.
          </p>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {PRESET_AMOUNTS_PESEWAS.map((preset) => {
            const label = String(preset / 100);
            const active = Number(amountGhs) === preset / 100;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => setAmountGhs(label)}
                className={`rounded-xl border px-2 py-2.5 text-xs font-bold tabular-nums transition ${
                  active
                    ? "border-emerald-600 bg-emerald-600 text-white shadow-xs"
                    : "border-border bg-card text-foreground hover:border-emerald-500/60"
                }`}
              >
                GH¢{label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
              GH¢
            </span>
            <input
              type="number"
              min={5}
              max={5000}
              step="1"
              inputMode="decimal"
              value={amountGhs}
              onChange={(e) => setAmountGhs(e.target.value)}
              placeholder="50.00"
              aria-label="Deposit amount in Ghana Cedis"
              className="auth-text-input w-full pl-11 tabular-nums"
            />
          </div>
          <button
            type="button"
            disabled={!amountValid || depositMutation.isPending}
            onClick={() => {
              if (!amountValid) {
                toast.error("Enter an amount between GH¢5.00 and GH¢5,000.00.");
                return;
              }
              depositMutation.mutate(parsedPesewas);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
          >
            <Wallet size={16} />
            {depositMutation.isPending
              ? "Opening checkout…"
              : amountValid
                ? `Deposit ${money(parsedPesewas)}`
                : "Deposit funds"}
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck size={14} className="shrink-0 text-emerald-600" />
          <span>Protected balance · Server-verified deposits & instant receipts</span>
        </div>
      </div>

      {/* Transaction history */}
      <div className="account-card space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-foreground">Wallet activity</h3>
          <span className="text-[11px] text-muted-foreground">
            {transactions.length} {transactions.length === 1 ? "entry" : "entries"}
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-5 text-center">
            <CheckCircle2 size={20} className="mx-auto text-muted-foreground/60" />
            <p className="mt-2 text-xs font-semibold text-foreground">No wallet activity yet</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Deposit funds above to pay for lunch orders and dispatch pickups in one tap.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/70">
            {transactions.slice(0, 25).map((tx) => {
              const isCredit = tx.amountPesewas > 0;
              return (
                <div key={tx.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        isCredit
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                          : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {isCredit ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {tx.description}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(tx.createdAt).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                        {" · "}
                        Bal {money(tx.balanceAfterPesewas)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-xs font-bold tabular-nums ${
                      isCredit ? "text-emerald-700 dark:text-emerald-400" : "text-foreground"
                    }`}
                  >
                    {isCredit ? "+" : "−"}
                    {money(Math.abs(tx.amountPesewas))}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

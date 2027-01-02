import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, Eye, ShieldCheck, Wallet, Wifi } from "lucide-react";
import { CustomerWalletCard } from "@/components/chopgate/customer-wallet-card";
import { useChopGate } from "@/components/chopgate/provider";
import { BRAND_NAME, pageHead } from "@/lib/catalog";

export const Route = createFileRoute("/wallet")({
  head: () =>
    pageHead(
      "My Wallet",
      "Manage your Chopify Wallet virtual card, deposits, withdrawals, and payment history.",
      undefined,
      "/wallet",
      { noindex: true },
    ),
  component: CustomerWalletPage,
});

function CustomerWalletPage() {
  const { user, account, ready, openAuthForRole } = useChopGate();
  const isSignedIn = Boolean(account || user);

  return (
    <div className="page-stack">
      <div className="mx-auto w-full max-w-[540px] space-y-5 pb-6">
        {/* Compact Page Header */}
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
              {BRAND_NAME} Wallet
            </p>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-foreground">
              My Wallet
            </h1>
          </div>
          {isSignedIn && (
            <Link
              to="/checkout"
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground transition hover:border-primary/40 hover:bg-muted/40"
            >
              Pay Checkout
            </Link>
          )}
        </header>

        {!ready ? (
          <div className="mx-auto w-full max-w-[440px] space-y-4">
            <div className="h-[220px] animate-pulse rounded-[24px] bg-muted/60" />
            <div className="grid grid-cols-2 gap-3">
              <div className="h-12 animate-pulse rounded-2xl bg-muted/50" />
              <div className="h-12 animate-pulse rounded-2xl bg-muted/50" />
            </div>
            <div className="h-44 animate-pulse rounded-2xl bg-muted/40" />
          </div>
        ) : !isSignedIn || !account ? (
          <div className="mx-auto w-full max-w-[440px] space-y-4">
            {/* Guest Preview of the Chopify Virtual Card */}
            <div
              className="relative overflow-hidden rounded-[24px] p-6 text-white shadow-[0_22px_50px_-14px_rgba(125,18,32,0.45)] ring-1 ring-white/15"
              style={{
                background:
                  "linear-gradient(135deg, #16090b 0%, #4b0c16 44%, #8d1323 78%, #b51b2b 100%)",
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/14 ring-1 ring-white/20">
                    <Wallet size={16} className="text-amber-300" />
                  </span>
                  <div>
                    <p className="text-[14px] font-black leading-none text-white">
                      Chopify<span className="text-amber-300">.</span>
                    </p>
                    <p className="mt-0.5 text-[9.5px] font-bold uppercase tracking-[0.2em] text-white/70">
                      Virtual Wallet
                    </p>
                  </div>
                </div>
                <Wifi size={18} className="rotate-90 text-white/75" aria-hidden="true" />
              </div>

              <div className="mt-6 flex items-center justify-between">
                <div
                  aria-hidden="true"
                  className="h-9 w-12 rounded-[8px] border border-amber-200/60"
                  style={{
                    background:
                      "linear-gradient(135deg, #fde68a 0%, #d99b26 48%, #fef08a 76%, #b47712 100%)",
                  }}
                />
                <div className="text-right">
                  <span className="block text-[9.5px] font-bold uppercase tracking-[0.16em] text-white/65">
                    Available Balance
                  </span>
                  <div className="mt-1 flex items-center justify-end gap-2">
                    <strong className="text-[28px] font-black leading-none tracking-tight text-white">
                      GH¢ •••••
                    </strong>
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/14">
                      <Eye size={15} />
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between font-mono text-sm tracking-[0.22em] text-white/80">
                <span>••••</span>
                <span>••••</span>
                <span>••••</span>
                <span>4028</span>
              </div>

              <div className="mt-5 flex items-end justify-between border-t border-white/12 pt-3.5">
                <div>
                  <span className="block text-[8.5px] font-bold uppercase tracking-[0.18em] text-white/60">
                    Cardholder
                  </span>
                  <p className="mt-0.5 text-xs font-extrabold tracking-[0.1em] text-white">
                    YOUR NAME HERE
                  </p>
                </div>
                <span className="text-[11px] font-black italic tracking-[0.1em] text-white/95">
                  CHOPIFY PAY
                </span>
              </div>
            </div>

            <section className="rounded-2xl border border-border bg-card p-5 text-center shadow-sm space-y-3">
              <h2 className="text-base font-extrabold text-foreground">
                One-tap lunch &amp; dispatch payments
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Sign in to activate your personal Chopify Wallet card — deposit funds, withdraw to
                Mobile Money anytime, and track every order payment in one place.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1 rounded-lg bg-muted/60 px-2.5 py-1">
                  <ArrowDownLeft size={12} className="text-emerald-600" />
                  Instant Deposit
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-muted/60 px-2.5 py-1">
                  <ArrowUpRight size={12} className="text-primary" />
                  MoMo Withdrawal
                </span>
                <span className="inline-flex items-center gap-1 rounded-lg bg-muted/60 px-2.5 py-1">
                  <ShieldCheck size={12} className="text-emerald-600" />
                  Zero Fees
                </span>
              </div>
              <button
                type="button"
                onClick={() => openAuthForRole("customer", "signin")}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground shadow-sm transition hover:opacity-95"
              >
                <Wallet size={16} />
                Sign in to open My Wallet
              </button>
            </section>
          </div>
        ) : (
          <CustomerWalletCard
            accountId={account.id}
            customerName={account.fullName}
            defaultEmail={account.email || user?.email || ""}
            defaultPhone={account.phone || ""}
          />
        )}
      </div>
    </div>
  );
}

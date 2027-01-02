import { money } from "./money";
import type {
  CustomerWalletSummary,
  CustomerWalletTransaction,
  CustomerWalletTransactionType,
} from "./ops-types";

export const CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS = 500; // GH¢5.00
export const CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS = 500_000; // GH¢5,000.00
export const CUSTOMER_WALLET_DEPOSIT_PRESETS_PESEWAS = [2000, 5000, 10000, 20000] as const;

export const CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS = 500; // GH¢5.00
export const CUSTOMER_WALLET_MAX_WITHDRAWAL_PESEWAS = 500_000; // GH¢5,000.00

export type CustomerWalletHistoryFilter = "all" | "deposits" | "withdrawals" | "payments";

export function validateCustomerWalletDeposit(
  rawAmountPesewas: number,
): { ok: true; amountPesewas: number } | { ok: false; reason: string } {
  const amountPesewas = Math.round(Number(rawAmountPesewas));
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas < CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS) {
    return {
      ok: false,
      reason: `Minimum wallet deposit is ${money(CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS)}.`,
    };
  }
  if (amountPesewas > CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS) {
    return {
      ok: false,
      reason: `Maximum single wallet deposit is ${money(CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS)}.`,
    };
  }
  return { ok: true, amountPesewas };
}

export function validateCustomerWalletWithdrawal(
  rawAmountPesewas: number,
  availableBalancePesewas: number,
): { ok: true; amountPesewas: number } | { ok: false; reason: string } {
  const amountPesewas = Math.round(Number(rawAmountPesewas));
  const safeBalance = Math.max(0, Math.round(Number(availableBalancePesewas) || 0));
  if (
    !Number.isSafeInteger(amountPesewas) ||
    amountPesewas < CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS
  ) {
    return {
      ok: false,
      reason: `Minimum withdrawal is ${money(CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS)}.`,
    };
  }
  if (amountPesewas > CUSTOMER_WALLET_MAX_WITHDRAWAL_PESEWAS) {
    return {
      ok: false,
      reason: `Maximum single withdrawal is ${money(CUSTOMER_WALLET_MAX_WITHDRAWAL_PESEWAS)}.`,
    };
  }
  if (amountPesewas > safeBalance) {
    return {
      ok: false,
      reason: `Insufficient wallet balance. Available balance is ${money(safeBalance)}.`,
    };
  }
  return { ok: true, amountPesewas };
}

export function applyCustomerWalletDeposit(params: {
  currentBalancePesewas: number;
  existingTransactions: CustomerWalletTransaction[];
  accountId: string;
  amountPesewas: number;
  reference: string;
  description?: string;
  nowIso?: string;
  idFactory?: () => string;
}):
  | {
      ok: true;
      duplicate: boolean;
      nextBalancePesewas: number;
      transaction: CustomerWalletTransaction;
    }
  | {
      ok: false;
      reason: string;
    } {
  const cleanRef = params.reference.trim();
  if (!cleanRef) {
    return { ok: false, reason: "Deposit reference is required." };
  }
  const amountPesewas = Math.round(Number(params.amountPesewas));
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    return { ok: false, reason: "Deposit amount must be positive." };
  }
  const safeCurrent = Math.max(0, Math.round(params.currentBalancePesewas));
  const duplicateTx = params.existingTransactions.find(
    (tx) =>
      tx.accountId === params.accountId &&
      tx.reference === cleanRef &&
      tx.type === "deposit" &&
      tx.status === "completed",
  );
  if (duplicateTx) {
    return {
      ok: true,
      duplicate: true,
      nextBalancePesewas: safeCurrent,
      transaction: duplicateTx,
    };
  }
  const nextBalancePesewas = safeCurrent + amountPesewas;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const tx: CustomerWalletTransaction = {
    id: params.idFactory
      ? params.idFactory()
      : `cwtx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    accountId: params.accountId,
    type: "deposit",
    amountPesewas,
    balanceAfterPesewas: nextBalancePesewas,
    reference: cleanRef,
    description: params.description?.trim() || "Chopify Wallet deposit",
    status: "completed",
    createdAt: nowIso,
  };
  return {
    ok: true,
    duplicate: false,
    nextBalancePesewas,
    transaction: tx,
  };
}

export function applyCustomerWalletDebit(params: {
  currentBalancePesewas: number;
  existingTransactions: CustomerWalletTransaction[];
  accountId: string;
  amountPesewas: number;
  reference: string;
  type: Extract<CustomerWalletTransactionType, "order_payment" | "dispatch_payment" | "withdrawal">;
  description: string;
  status?: "completed" | "pending";
  nowIso?: string;
  idFactory?: () => string;
}):
  | {
      ok: true;
      duplicate: boolean;
      nextBalancePesewas: number;
      transaction: CustomerWalletTransaction;
    }
  | {
      ok: false;
      reason: string;
    } {
  const cleanRef = params.reference.trim();
  if (!cleanRef) {
    return { ok: false, reason: "Payment reference is required." };
  }
  const amountPesewas = Math.round(Number(params.amountPesewas));
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    return { ok: false, reason: "Charge amount must be greater than GH¢0.00." };
  }
  const safeCurrent = Math.max(0, Math.round(params.currentBalancePesewas));
  const duplicateTx = params.existingTransactions.find(
    (tx) =>
      tx.accountId === params.accountId &&
      tx.reference === cleanRef &&
      tx.type === params.type &&
      tx.status !== "failed",
  );
  if (duplicateTx) {
    return {
      ok: true,
      duplicate: true,
      nextBalancePesewas: safeCurrent,
      transaction: duplicateTx,
    };
  }
  if (safeCurrent < amountPesewas) {
    return {
      ok: false,
      reason: `Insufficient Chopify Wallet balance. You have ${money(safeCurrent)}, but ${money(amountPesewas)} is needed.`,
    };
  }
  const nextBalancePesewas = safeCurrent - amountPesewas;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const tx: CustomerWalletTransaction = {
    id: params.idFactory
      ? params.idFactory()
      : `cwtx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    accountId: params.accountId,
    type: params.type,
    amountPesewas: -amountPesewas,
    balanceAfterPesewas: nextBalancePesewas,
    reference: cleanRef,
    description: params.description.trim() || "Chopify Wallet payment",
    status: params.status ?? "completed",
    createdAt: nowIso,
  };
  return {
    ok: true,
    duplicate: false,
    nextBalancePesewas,
    transaction: tx,
  };
}

export function applyCustomerWalletRefund(params: {
  currentBalancePesewas: number;
  existingTransactions: CustomerWalletTransaction[];
  accountId: string;
  amountPesewas: number;
  reference: string;
  description?: string;
  nowIso?: string;
  idFactory?: () => string;
}):
  | {
      ok: true;
      duplicate: boolean;
      nextBalancePesewas: number;
      transaction: CustomerWalletTransaction;
    }
  | {
      ok: false;
      reason: string;
    } {
  const cleanRef = params.reference.trim();
  if (!cleanRef) {
    return { ok: false, reason: "Refund reference is required." };
  }
  const amountPesewas = Math.round(Number(params.amountPesewas));
  if (!Number.isSafeInteger(amountPesewas) || amountPesewas <= 0) {
    return { ok: false, reason: "Refund amount must be positive." };
  }
  const safeCurrent = Math.max(0, Math.round(params.currentBalancePesewas));
  const duplicateTx = params.existingTransactions.find(
    (tx) =>
      tx.accountId === params.accountId &&
      tx.reference === cleanRef &&
      tx.type === "refund" &&
      tx.status === "completed",
  );
  if (duplicateTx) {
    return {
      ok: true,
      duplicate: true,
      nextBalancePesewas: safeCurrent,
      transaction: duplicateTx,
    };
  }
  const nextBalancePesewas = safeCurrent + amountPesewas;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const tx: CustomerWalletTransaction = {
    id: params.idFactory
      ? params.idFactory()
      : `cwtx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    accountId: params.accountId,
    type: "refund",
    amountPesewas,
    balanceAfterPesewas: nextBalancePesewas,
    reference: cleanRef,
    description: params.description?.trim() || "Chopify Wallet refund",
    status: "completed",
    createdAt: nowIso,
  };
  return {
    ok: true,
    duplicate: false,
    nextBalancePesewas,
    transaction: tx,
  };
}

export function filterCustomerWalletTransactions(
  transactions: CustomerWalletTransaction[],
  filter: CustomerWalletHistoryFilter,
): CustomerWalletTransaction[] {
  switch (filter) {
    case "deposits":
      return transactions.filter((tx) => tx.type === "deposit");
    case "withdrawals":
      return transactions.filter((tx) => tx.type === "withdrawal");
    case "payments":
      return transactions.filter(
        (tx) =>
          tx.type === "order_payment" || tx.type === "dispatch_payment" || tx.type === "refund",
      );
    case "all":
    default:
      return transactions;
  }
}

/**
 * Deterministically derives a clean 4-digit virtual card suffix from the customer's account ID
 * (display-only identifier; never exposes raw account credentials).
 */
export function deriveChopifyCardLast4(accountId: string | undefined): string {
  const clean = (accountId || "").trim();
  if (!clean) return "4028";
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = Math.abs(hash) % 10000;
  return String(num).padStart(4, "0");
}

export function summarizeCustomerWallet(params: {
  accountId: string;
  storedBalancePesewas: number | undefined;
  transactions: CustomerWalletTransaction[];
  pendingTopups?: Array<{ reference: string; amountPesewas: number; createdAt: string }>;
}): CustomerWalletSummary {
  const mine = params.transactions
    .filter((tx) => tx.accountId === params.accountId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  let totalDepositedPesewas = 0;
  let totalSpentPesewas = 0;
  let totalWithdrawnPesewas = 0;
  for (const tx of mine) {
    if (tx.status === "failed") continue;
    if (tx.type === "deposit" && tx.status === "completed" && tx.amountPesewas > 0) {
      totalDepositedPesewas += tx.amountPesewas;
    } else if (tx.type === "withdrawal" && tx.amountPesewas < 0) {
      totalWithdrawnPesewas += Math.abs(tx.amountPesewas);
    } else if (
      (tx.type === "order_payment" || tx.type === "dispatch_payment") &&
      tx.amountPesewas < 0
    ) {
      totalSpentPesewas += Math.abs(tx.amountPesewas);
    }
  }

  return {
    accountId: params.accountId,
    balancePesewas: Math.max(0, Math.round(params.storedBalancePesewas ?? 0)),
    totalDepositedPesewas,
    totalSpentPesewas,
    totalWithdrawnPesewas,
    transactions: mine.slice(0, 60),
    pendingTopups: (params.pendingTopups ?? []).slice(0, 5),
  };
}

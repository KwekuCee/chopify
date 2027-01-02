import { money } from "./money";
import type {
  CustomerWalletSummary,
  CustomerWalletTransaction,
  CustomerWalletTransactionType,
} from "./ops-types";

export const CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS = 500; // GH¢5.00
export const CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS = 500_000; // GH¢5,000.00
export const CUSTOMER_WALLET_DEPOSIT_PRESETS_PESEWAS = [2000, 5000, 10000, 20000] as const;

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
  type: Extract<CustomerWalletTransactionType, "order_payment" | "dispatch_payment">;
  description: string;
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
  for (const tx of mine) {
    if (tx.status !== "completed") continue;
    if (tx.amountPesewas > 0) {
      totalDepositedPesewas += tx.amountPesewas;
    } else if (tx.amountPesewas < 0) {
      totalSpentPesewas += Math.abs(tx.amountPesewas);
    }
  }

  return {
    accountId: params.accountId,
    balancePesewas: Math.max(0, Math.round(params.storedBalancePesewas ?? 0)),
    totalDepositedPesewas,
    totalSpentPesewas,
    transactions: mine.slice(0, 40),
    pendingTopups: (params.pendingTopups ?? []).slice(0, 5),
  };
}

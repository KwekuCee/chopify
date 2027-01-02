import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCustomerWalletDebit,
  applyCustomerWalletDeposit,
  applyCustomerWalletRefund,
  CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS,
  CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS,
  CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS,
  deriveChopifyCardLast4,
  filterCustomerWalletTransactions,
  summarizeCustomerWallet,
  validateCustomerWalletDeposit,
  validateCustomerWalletWithdrawal,
} from "./customer-wallet";
import type { CustomerWalletTransaction } from "./ops-types";

test("validateCustomerWalletDeposit enforces min/max bounds in integer pesewas", () => {
  assert.equal(validateCustomerWalletDeposit(0).ok, false);
  assert.equal(validateCustomerWalletDeposit(CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS - 1).ok, false);
  assert.equal(validateCustomerWalletDeposit(CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS + 1).ok, false);
  assert.equal(validateCustomerWalletDeposit(Number.NaN).ok, false);

  const valid = validateCustomerWalletDeposit(5000);
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.amountPesewas, 5000);
});

test("validateCustomerWalletWithdrawal enforces minimum and available balance", () => {
  assert.equal(validateCustomerWalletWithdrawal(0, 5000).ok, false);
  assert.equal(
    validateCustomerWalletWithdrawal(CUSTOMER_WALLET_MIN_WITHDRAWAL_PESEWAS - 1, 5000).ok,
    false,
  );
  assert.equal(validateCustomerWalletWithdrawal(6000, 5000).ok, false);

  const ok = validateCustomerWalletWithdrawal(2500, 5000);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.amountPesewas, 2500);
});

test("applyCustomerWalletDeposit credits once and is idempotent on replay", () => {
  const existing: CustomerWalletTransaction[] = [];
  const first = applyCustomerWalletDeposit({
    currentBalancePesewas: 0,
    existingTransactions: existing,
    accountId: "acc-1",
    amountPesewas: 5000,
    reference: "CWALLET123",
    nowIso: "2026-01-01T10:00:00.000Z",
    idFactory: () => "tx-1",
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.duplicate, false);
  assert.equal(first.nextBalancePesewas, 5000);
  existing.push(first.transaction);

  const replay = applyCustomerWalletDeposit({
    currentBalancePesewas: first.nextBalancePesewas,
    existingTransactions: existing,
    accountId: "acc-1",
    amountPesewas: 5000,
    reference: "CWALLET123",
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.duplicate, true);
  assert.equal(replay.nextBalancePesewas, 5000);
});

test("applyCustomerWalletDeposit rejects invalid amounts without a credit result", () => {
  for (const amountPesewas of [0, -500, Number.NaN, Number.POSITIVE_INFINITY]) {
    const result = applyCustomerWalletDeposit({
      currentBalancePesewas: 5000,
      existingTransactions: [],
      accountId: "acc-1",
      amountPesewas,
      reference: "CWALLET-INVALID",
    });
    assert.equal(result.ok, false);
    assert.equal("nextBalancePesewas" in result, false);
    assert.equal("transaction" in result, false);
  }
});

test("applyCustomerWalletDebit enforces sufficient balance, supports withdrawals, and prevents double-charge", () => {
  const existing: CustomerWalletTransaction[] = [];
  const insufficient = applyCustomerWalletDebit({
    currentBalancePesewas: 2000,
    existingTransactions: existing,
    accountId: "acc-1",
    amountPesewas: 4500,
    reference: "CH-101",
    type: "order_payment",
    description: "Order #CH-101",
  });
  assert.equal(insufficient.ok, false);

  const paid = applyCustomerWalletDebit({
    currentBalancePesewas: 5000,
    existingTransactions: existing,
    accountId: "acc-1",
    amountPesewas: 3500,
    reference: "CH-101",
    type: "order_payment",
    description: "Order #CH-101",
    idFactory: () => "tx-order-1",
  });
  assert.equal(paid.ok, true);
  if (!paid.ok) return;
  assert.equal(paid.duplicate, false);
  assert.equal(paid.nextBalancePesewas, 1500);
  assert.equal(paid.transaction.amountPesewas, -3500);
  existing.push(paid.transaction);

  const withdrawn = applyCustomerWalletDebit({
    currentBalancePesewas: 1500,
    existingTransactions: existing,
    accountId: "acc-1",
    amountPesewas: 1000,
    reference: "CWDR-101",
    type: "withdrawal",
    description: "MoMo withdrawal to 0240000001",
    idFactory: () => "tx-wdr-1",
  });
  assert.equal(withdrawn.ok, true);
  if (!withdrawn.ok) return;
  assert.equal(withdrawn.nextBalancePesewas, 500);
  existing.push(withdrawn.transaction);

  const refunded = applyCustomerWalletRefund({
    currentBalancePesewas: 500,
    existingTransactions: existing,
    accountId: "acc-1",
    amountPesewas: 1000,
    reference: "CWDR-101",
    description: "Withdrawal refund",
    idFactory: () => "tx-ref-1",
  });
  assert.equal(refunded.ok, true);
  if (!refunded.ok) return;
  assert.equal(refunded.nextBalancePesewas, 1500);
});

test("summarizeCustomerWallet and filterCustomerWalletTransactions separate deposits, withdrawals, and payments", () => {
  const txs: CustomerWalletTransaction[] = [
    {
      id: "t1",
      accountId: "acc-1",
      type: "deposit",
      amountPesewas: 10000,
      balanceAfterPesewas: 10000,
      reference: "DEP1",
      description: "Deposit",
      status: "completed",
      createdAt: "2026-01-01T10:00:00.000Z",
    },
    {
      id: "t2",
      accountId: "acc-1",
      type: "order_payment",
      amountPesewas: -3500,
      balanceAfterPesewas: 6500,
      reference: "CH-1",
      description: "Lunch order",
      status: "completed",
      createdAt: "2026-01-01T11:00:00.000Z",
    },
    {
      id: "t3",
      accountId: "acc-1",
      type: "withdrawal",
      amountPesewas: -2000,
      balanceAfterPesewas: 4500,
      reference: "CWDR1",
      description: "MoMo withdrawal",
      status: "completed",
      createdAt: "2026-01-01T12:00:00.000Z",
    },
    {
      id: "t4",
      accountId: "acc-other",
      type: "deposit",
      amountPesewas: 99999,
      balanceAfterPesewas: 99999,
      reference: "DEP-OTHER",
      description: "Other account",
      status: "completed",
      createdAt: "2026-01-01T13:00:00.000Z",
    },
  ];

  const summary = summarizeCustomerWallet({
    accountId: "acc-1",
    storedBalancePesewas: 4500,
    transactions: txs,
  });
  assert.equal(summary.balancePesewas, 4500);
  assert.equal(summary.totalDepositedPesewas, 10000);
  assert.equal(summary.totalSpentPesewas, 3500);
  assert.equal(summary.totalWithdrawnPesewas, 2000);
  assert.equal(summary.transactions.length, 3);

  assert.equal(filterCustomerWalletTransactions(summary.transactions, "all").length, 3);
  assert.equal(filterCustomerWalletTransactions(summary.transactions, "deposits").length, 1);
  assert.equal(filterCustomerWalletTransactions(summary.transactions, "withdrawals").length, 1);
  assert.equal(filterCustomerWalletTransactions(summary.transactions, "payments").length, 1);

  const last4A = deriveChopifyCardLast4("acc-1");
  const last4B = deriveChopifyCardLast4("acc-1");
  assert.equal(last4A, last4B);
  assert.match(last4A, /^\d{4}$/);
});

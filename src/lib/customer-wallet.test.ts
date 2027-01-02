import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCustomerWalletDebit,
  applyCustomerWalletDeposit,
  CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS,
  CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS,
  summarizeCustomerWallet,
  validateCustomerWalletDeposit,
} from "./customer-wallet";
import type { CustomerWalletTransaction } from "./ops-types";

test("validateCustomerWalletDeposit enforces min/max bounds in integer pesewas", () => {
  assert.equal(validateCustomerWalletDeposit(CUSTOMER_WALLET_MIN_DEPOSIT_PESEWAS - 1).ok, false);
  assert.equal(validateCustomerWalletDeposit(CUSTOMER_WALLET_MAX_DEPOSIT_PESEWAS + 1).ok, false);
  assert.equal(validateCustomerWalletDeposit(Number.NaN).ok, false);

  const ok = validateCustomerWalletDeposit(5000);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.amountPesewas, 5000);
});

test("applyCustomerWalletDeposit credits once and is idempotent on replay", () => {
  const txs: CustomerWalletTransaction[] = [];
  const first = applyCustomerWalletDeposit({
    currentBalancePesewas: 0,
    existingTransactions: txs,
    accountId: "cust-1",
    amountPesewas: 5000,
    reference: "CWALLET-ABC123",
    nowIso: "2026-04-01T10:00:00.000Z",
    idFactory: () => "tx-1",
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.duplicate, false);
  assert.equal(first.nextBalancePesewas, 5000);
  txs.push(first.transaction);

  // Replay same reference must NOT double-credit
  const replay = applyCustomerWalletDeposit({
    currentBalancePesewas: first.nextBalancePesewas,
    existingTransactions: txs,
    accountId: "cust-1",
    amountPesewas: 5000,
    reference: "CWALLET-ABC123",
    nowIso: "2026-04-01T10:01:00.000Z",
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.duplicate, true);
  assert.equal(replay.nextBalancePesewas, 5000);
});

test("applyCustomerWalletDebit enforces sufficient balance and prevents double-charge", () => {
  const txs: CustomerWalletTransaction[] = [];
  const tooLarge = applyCustomerWalletDebit({
    currentBalancePesewas: 4000,
    existingTransactions: txs,
    accountId: "cust-1",
    amountPesewas: 4500,
    reference: "CH-1001",
    type: "order_payment",
    description: "Food order CH-1001",
  });
  assert.equal(tooLarge.ok, false);

  const ok = applyCustomerWalletDebit({
    currentBalancePesewas: 5000,
    existingTransactions: txs,
    accountId: "cust-1",
    amountPesewas: 3500,
    reference: "CH-1001",
    type: "order_payment",
    description: "Food order CH-1001",
    nowIso: "2026-04-01T11:00:00.000Z",
    idFactory: () => "tx-2",
  });
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(ok.duplicate, false);
  assert.equal(ok.nextBalancePesewas, 1500);
  assert.equal(ok.transaction.amountPesewas, -3500);
  txs.push(ok.transaction);

  // Replay debit must be idempotent
  const replay = applyCustomerWalletDebit({
    currentBalancePesewas: ok.nextBalancePesewas,
    existingTransactions: txs,
    accountId: "cust-1",
    amountPesewas: 3500,
    reference: "CH-1001",
    type: "order_payment",
    description: "Food order CH-1001",
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.duplicate, true);
  assert.equal(replay.nextBalancePesewas, 1500);
});

test("summarizeCustomerWallet computes totals and scopes strictly by accountId", () => {
  const summary = summarizeCustomerWallet({
    accountId: "cust-1",
    storedBalancePesewas: 800,
    transactions: [
      {
        id: "t1",
        accountId: "cust-1",
        type: "deposit",
        amountPesewas: 5000,
        balanceAfterPesewas: 5000,
        reference: "CWALLET-1",
        description: "Deposit",
        status: "completed",
        createdAt: "2026-04-01T09:00:00.000Z",
      },
      {
        id: "t2",
        accountId: "cust-1",
        type: "order_payment",
        amountPesewas: -3500,
        balanceAfterPesewas: 1500,
        reference: "CH-1",
        description: "Lunch order",
        status: "completed",
        createdAt: "2026-04-01T10:00:00.000Z",
      },
      {
        id: "t3",
        accountId: "cust-1",
        type: "dispatch_payment",
        amountPesewas: -700,
        balanceAfterPesewas: 800,
        reference: "BG-1",
        description: "Blue Gate pickup",
        status: "completed",
        createdAt: "2026-04-01T11:00:00.000Z",
      },
      {
        id: "t-other",
        accountId: "cust-2",
        type: "deposit",
        amountPesewas: 99000,
        balanceAfterPesewas: 99000,
        reference: "CWALLET-OTHER",
        description: "Other user deposit",
        status: "completed",
        createdAt: "2026-04-01T12:00:00.000Z",
      },
    ],
  });

  assert.equal(summary.balancePesewas, 800);
  assert.equal(summary.totalDepositedPesewas, 5000);
  assert.equal(summary.totalSpentPesewas, 4200);
  assert.equal(summary.transactions.length, 3);
  assert.equal(summary.transactions[0]?.id, "t3");
});

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CustomerWalletCard } from "./customer-wallet-card";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/ops.functions", () => ({
  getCustomerWalletFn: vi.fn().mockResolvedValue({
    accountId: "cust-99",
    balancePesewas: 12500,
    totalDepositedPesewas: 20000,
    totalSpentPesewas: 4500,
    totalWithdrawnPesewas: 3000,
    onlineDepositConfigured: true,
    pendingTopups: [],
    transactions: [
      {
        id: "tx-1",
        accountId: "cust-99",
        type: "deposit",
        amountPesewas: 20000,
        balanceAfterPesewas: 20000,
        reference: "CWALLET01",
        description: "Chopify Wallet deposit",
        status: "completed",
        createdAt: "2026-06-01T10:00:00.000Z",
      },
      {
        id: "tx-2",
        accountId: "cust-99",
        type: "order_payment",
        amountPesewas: -4500,
        balanceAfterPesewas: 15500,
        reference: "CH-205",
        description: "Order CH-205 · Honey World",
        status: "completed",
        createdAt: "2026-06-01T11:30:00.000Z",
      },
      {
        id: "tx-3",
        accountId: "cust-99",
        type: "withdrawal",
        amountPesewas: -3000,
        balanceAfterPesewas: 12500,
        reference: "CWDR01",
        description: "Withdrawal to MTN MoMo (0240000001)",
        status: "completed",
        createdAt: "2026-06-01T14:00:00.000Z",
      },
    ],
  }),
  initiateCustomerWalletDepositFn: vi.fn(),
  verifyCustomerWalletDepositFn: vi.fn(),
  withdrawCustomerWalletFn: vi.fn(),
}));

describe("CustomerWalletCard virtual card, peek toggle, Deposit/Withdraw, and history filters", () => {
  it("masks balance by default, reveals on eye peek click, opens Deposit/Withdraw, and filters history", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={qc}>
        <CustomerWalletCard
          accountId="cust-99"
          customerName="Ama Mensah"
          defaultEmail="ama@example.com"
          defaultPhone="0240000001"
        />
      </QueryClientProvider>,
    );

    // Cardholder name appears on the virtual card
    expect(screen.getByText("AMA MENSAH")).toBeInTheDocument();
    expect(screen.getByText(/CHOPIFY PAY/i)).toBeInTheDocument();

    // Balance is covered by default
    const balanceEl = await screen.findByTestId("wallet-card-balance");
    expect(balanceEl).toHaveTextContent("GH¢ •••••");

    // Clicking the eye peek icon reveals the exact balance
    fireEvent.click(screen.getByRole("button", { name: /Show balance/i }));
    expect(await screen.findByText("GH¢125.00")).toBeInTheDocument();

    // Clicking Deposit opens the Deposit panel
    fireEvent.click(screen.getByRole("button", { name: /^Deposit$/i }));
    expect(screen.getByText(/Deposit to Chopify Wallet/i)).toBeInTheDocument();

    // Clicking Withdraw switches to the Withdraw panel
    fireEvent.click(screen.getByRole("button", { name: /^Withdraw$/i }));
    expect(screen.getByText(/Withdraw to Mobile Money/i)).toBeInTheDocument();

    // Transaction history displays all 3 entries and filters cleanly
    expect(await screen.findByText(/Order CH-205/i)).toBeInTheDocument();
    expect(screen.getByText(/Withdrawal to MTN MoMo/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Withdraw/i }));
    expect(screen.getByText(/Withdrawal to MTN MoMo/i)).toBeInTheDocument();
    expect(screen.queryByText(/Order CH-205/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Deposits/i }));
    expect(screen.getByText(/Chopify Wallet deposit/i)).toBeInTheDocument();
    expect(screen.queryByText(/Withdrawal to MTN MoMo/i)).not.toBeInTheDocument();
  });
});

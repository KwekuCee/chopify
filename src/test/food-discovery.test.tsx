import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";

const state = vi.hoisted(() => ({
  search: {} as { q?: string; category?: string },
  add: vi.fn(),
  navigate: vi.fn(),
}));
const vendor = { id: "efua", name: "Ama Kitchen", cuisine: "Local", rating: 4.8 };
const rice = {
  id: "rice",
  vendor_id: "efua",
  name: "Jollof rice",
  category: "Rice",
  image_key: "jollof",
  available: true,
  price_pesewas: 3500,
};
vi.mock("@tanstack/react-query", () => ({
  queryOptions: (options: unknown) => options,
  useSuspenseQuery: () => ({
    data: {
      vendors: [vendor],
      items: [rice, { ...rice, id: "soup", name: "Fufu soup", category: "Soups" }],
      vendorSchedules: { efua: "daily" },
      itemDays: {},
    },
  }),
  useQuery: () => ({ data: undefined }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => state.search,
    useNavigate: () => state.navigate,
  }),
  useNavigate: () => state.navigate,
  Link: ({
    children,
    to,
    params,
    ...props
  }: {
    children: React.ReactNode;
    to: string;
    params?: unknown;
  }) => createElement("a", { href: to, ...props }, children),
}));
vi.mock("@/components/chopgate/provider", () => ({
  useChopGate: () => ({ user: null, account: null, add: state.add }),
}));
vi.mock("@/components/chopgate/delivery-tracker", () => ({
  ActiveDeliveryCard: () => null,
  connectedToTrackingOrder: (o: unknown) => o,
}));
vi.mock("@/lib/ops.functions", () => ({
  getMyConnectedOrdersFn: vi.fn(),
  getPublicOpsConfigFn: vi.fn(),
}));
import { Route } from "@/routes/index";
const Home = Route.options.component!;
afterEach(() => {
  cleanup();
  state.search = {};
  vi.clearAllMocks();
});
describe("Food discovery controls", () => {
  it("quick-adds the selected dish and sends category changes to URL navigation", () => {
    render(createElement(Home));
    fireEvent.click(screen.getByRole("button", { name: "Add Jollof rice to basket" }));
    expect(state.add).toHaveBeenCalledWith(rice);
    fireEvent.click(screen.getByRole("button", { name: "Soups" }));
    const navigation = state.navigate.mock.calls[0]?.[0];
    expect(navigation.search({ q: "fufu" })).toEqual({ q: "fufu", category: "Soups" });
  });
  it("shows only dishes matching both category and search", () => {
    state.search = { category: "Rice", q: "jollof" };
    render(createElement(Home));
    expect(screen.getByRole("button", { name: "Add Jollof rice to basket" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add Fufu soup to basket" }),
    ).not.toBeInTheDocument();
  });
});

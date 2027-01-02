import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  Home,
  ReceiptText,
  UserRound,
  Utensils,
  MapPin,
  ChevronDown,
  ArrowUpRight,
  Headphones,
  ShoppingBag,
  LayoutDashboard,
  Bell,
  BellRing,
  Store,
  Bike,
  ClipboardCheck,
  FileSpreadsheet,
  SlidersHorizontal,
  ShieldCheck,
  Lock,
  LogOut,
  Navigation,
  Smartphone,
  Wallet,
  UserCheck,
  ChefHat,
  ClipboardList,
  UtensilsCrossed,
  LogIn,
  UserPlus,
  MessageSquareText,
  UserX,
  Megaphone,
  BadgeCheck,
  Search,
  Plus,
  Menu,
  History,
} from "lucide-react";
import { useChopGate, type AdminTab, type CourierTab, type VendorTab } from "./provider";
import { AuthDialog } from "./auth-dialog";
import { BrandLogo } from "./brand-logo";
import { ContactSupportModal } from "./contact-support-modal";
import { FloatingActiveOrderBar } from "./customer-modern-widgets";
import { MotionPageTransition } from "./motion";
import {
  getNavPosition,
  getSlideDirection,
  MOBILE_TAB_SPRING,
  type NavPosition,
  type SlideDirection,
} from "@/lib/mobile-nav-transition";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BRAND_NAME } from "@/lib/catalog";
import { getRoleHomeRoute, resolveAuthenticatedRole } from "@/lib/role-routing";
import { buildSupportWhatsappUrl } from "@/lib/whatsapp";
import {
  getAdminDashboardDataFn,
  getCourierPortalDataFn,
  getMyConnectedOrdersFn,
  getPublicOpsConfigFn,
  getVendorPortalDataFn,
  setVendorDashboardModeFn,
} from "@/lib/ops.functions";
import { findOverdueUnacceptedOrders } from "@/lib/growth";
import { useQueryClient } from "@tanstack/react-query";
import {
  buildCustomerOrderNotifications,
  formatShortUserName,
  getUserInitial,
} from "@/lib/ui-helpers";
import { toast } from "sonner";
import { withAvatarCacheKey } from "@/lib/account-sync";

const ADMIN_NAV_GROUPS: Array<{
  title: string;
  items: Array<{ key: AdminTab; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    title: "Operations",
    items: [
      { key: "board", label: "Overview", icon: LayoutDashboard },
      { key: "dispatch", label: "Orders", icon: BellRing },
      { key: "handover", label: "Handover", icon: MapPin },
    ],
  },
  {
    title: "Partners",
    items: [
      { key: "vendors", label: "Vendors", icon: Store },
      { key: "couriers", label: "Couriers", icon: Bike },
      { key: "approvals", label: "Approvals", icon: ClipboardCheck },
    ],
  },
  {
    title: "Finance",
    items: [{ key: "ledger", label: "Finances", icon: ReceiptText }],
  },
  {
    title: "Support",
    items: [
      { key: "tickets", label: "Tickets", icon: MessageSquareText },
      { key: "deletions", label: "Deletions", icon: UserX },
      { key: "audit", label: "Audit", icon: FileSpreadsheet },
    ],
  },
  {
    title: "System",
    items: [
      { key: "marketing", label: "Marketing", icon: Megaphone },
      { key: "settings", label: "Settings", icon: SlidersHorizontal },
    ],
  },
];

const ADMIN_TAB_HEADINGS: Record<AdminTab, { eyebrow: string; title: string }> = {
  board: { eyebrow: "Admin Dashboard", title: "Operations Overview" },
  dispatch: { eyebrow: "Operations", title: "Orders & Dispatch" },
  handover: { eyebrow: "Operations", title: "Handover Points" },
  vendors: { eyebrow: "Partners", title: "Partner Kitchens" },
  couriers: { eyebrow: "Partners", title: "Courier Fleet" },
  approvals: { eyebrow: "Partners", title: "Approvals & Incidents" },
  ledger: { eyebrow: "Finance", title: "Finances & Payouts" },
  tickets: { eyebrow: "Support", title: "Support Tickets" },
  deletions: { eyebrow: "Support", title: "Account Deletions" },
  audit: { eyebrow: "Support", title: "Audit Trail" },
  marketing: { eyebrow: "System", title: "Marketing Campaigns" },
  settings: { eyebrow: "System", title: "Platform Settings" },
};

const COURIER_NAV_ITEMS: Array<{
  key: CourierTab;
  label: string;
  shortLabel: string;
  icon: typeof Navigation;
}> = [
  { key: "runs", label: "Live alerts & runs", shortLabel: "Runs", icon: Navigation },
  { key: "alerts", label: "SMS alert inbox", shortLabel: "Alerts", icon: Smartphone },
  { key: "wallet", label: "Credit & ledger", shortLabel: "Credit", icon: Wallet },
  { key: "profile", label: "My Profile", shortLabel: "My Profile", icon: UserCheck },
];

const VENDOR_NAV_ITEMS: Array<{
  key: VendorTab;
  label: string;
  shortLabel: string;
  icon: typeof ClipboardList;
}> = [
  { key: "orders", label: "Batch orders", shortLabel: "Orders", icon: ClipboardList },
  { key: "menu", label: "Shop & menu", shortLabel: "Shop", icon: Store },
  { key: "statements", label: "Payouts & billing", shortLabel: "Payouts", icon: ReceiptText },
  { key: "audit", label: "Audit trail", shortLabel: "Audit", icon: FileSpreadsheet },
  { key: "profile", label: "Settings", shortLabel: "Settings", icon: SlidersHorizontal },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const {
    user,
    account,
    adminAuthenticated,
    cart,
    openAuthForRole,
    signOutSession,
    adminTab,
    setAdminTab,
    courierTab,
    setCourierTab,
    vendorTab,
    setVendorTab,
    vendorStatementsSection,
    setVendorStatementsSection,
    openSupportModal,
  } = useChopGate();
  const [vendorPayoutMenuOpen, setVendorPayoutMenuOpen] = useState(false);
  const navigate = useNavigate();
  const router = useRouter();
  const basketCount = cart.reduce((a, b) => a + b.quantity, 0);

  // Warm primary mobile tab route chunks in the background so tapping any tab opens instantly.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const targets = ["/", "/orders", "/history", "/wallet", "/account"] as const;
    const warm = () => {
      for (const to of targets) {
        void router.preloadRoute({ to }).catch(() => {});
      }
    };
    const timer = window.setTimeout(warm, 120);
    return () => window.clearTimeout(timer);
  }, [router]);

  const { data: publicOps } = useQuery({
    queryKey: ["public-ops-config"],
    queryFn: () => getPublicOpsConfigFn(),
    staleTime: 10_000,
    refetchInterval: 20_000,
  });

  const isAdminPath = path.startsWith("/admin");
  const isCourierPath = path.startsWith("/courier") || path.startsWith("/rider");
  const isVendorPath = path.startsWith("/vendor") && !path.startsWith("/vendors/");
  const isSignedInVendor = account?.role === "vendor";
  const isSignedInCourier = account?.role === "courier";
  const isSignedInCustomer = account?.role === "customer" || (!account && Boolean(user));
  const isCustomerPath = !isAdminPath && !isCourierPath && !isVendorPath;
  const navPosition = getNavPosition({ path, adminTab, courierTab, vendorTab });
  const prevNavRef = useRef<NavPosition | null>(null);
  const lastNavKeyRef = useRef<string>(navPosition.transitionKey);
  const lastSlideDirRef = useRef<SlideDirection>(0);
  if (lastNavKeyRef.current !== navPosition.transitionKey) {
    lastSlideDirRef.current = getSlideDirection(prevNavRef.current, navPosition);
    lastNavKeyRef.current = navPosition.transitionKey;
  }
  const pageSlideDirection = lastSlideDirRef.current;
  const {
    group: navGroup,
    index: navIndex,
    routeKey: navRouteKey,
    transitionKey: navKey,
  } = navPosition;
  useEffect(() => {
    prevNavRef.current = {
      group: navGroup,
      index: navIndex,
      routeKey: navRouteKey,
      transitionKey: navKey,
    };
  }, [navGroup, navIndex, navRouteKey, navKey]);
  const showSidebar = isAdminPath
    ? adminAuthenticated
    : isCourierPath
      ? isSignedInCourier
      : isVendorPath
        ? isSignedInVendor
        : isSignedInCustomer;

  const queryClient = useQueryClient();
  const { data: connectedOrders } = useQuery({
    queryKey: ["connected-orders", account?.id ?? user?.id],
    enabled: isCustomerPath && isSignedInCustomer,
    queryFn: () => getMyConnectedOrdersFn(),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const { data: vendorNavData } = useQuery({
    queryKey: ["vendor-portal-data", isSignedInVendor ? account.id : "guest"],
    enabled: isVendorPath && isSignedInVendor,
    queryFn: () => getVendorPortalDataFn(),
    staleTime: 10_000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: false,
  });

  const { data: courierNavData } = useQuery({
    queryKey: ["courier-portal-data", account?.id ?? "guest"],
    enabled: isCourierPath && isSignedInCourier,
    queryFn: () => getCourierPortalDataFn(),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const { data: adminNavData } = useQuery({
    queryKey: ["admin-dashboard-data"],
    enabled: isAdminPath && adminAuthenticated,
    queryFn: () => getAdminDashboardDataFn(),
    staleTime: 10_000,
    refetchInterval: 15_000,
  });

  const vendorActionableOrdersCount = (vendorNavData?.orders ?? []).filter(
    (o) =>
      (!isSignedInVendor || o.vendorId === account.id) &&
      (o.status === "placed" ||
        (o.status === "awaiting_payment" && o.paymentProvider !== "korapay")),
  ).length;
  const vendorDashboardMode: "simple" | "full" = vendorNavData?.dashboardMode ?? "full";

  const courierLiveRunsCount = (courierNavData?.orders ?? []).filter(
    (o) =>
      o.status === "ready" ||
      ((o.status === "picked_up" || o.status === "at_gate") && o.assignedCourierId === account?.id),
  ).length;

  const adminOverdueAlertsCount = adminNavData
    ? findOverdueUnacceptedOrders(adminNavData.orders).length
    : 0;
  const adminPendingCouriersCount = adminNavData
    ? adminNavData.couriers.filter((c) => c.status === "pending").length
    : 0;
  const adminOpenIncidentsCount = adminNavData
    ? adminNavData.incidents.filter((i) => i.status === "open").length
    : 0;
  const adminOpenTicketsCount = adminNavData
    ? adminNavData.supportTickets.filter((t) => t.status === "open" || t.status === "in_progress")
        .length
    : 0;
  const adminPendingDeletionsCount = adminNavData
    ? adminNavData.accountDeletionRequests.filter((r) => r.status === "pending").length
    : 0;
  const adminPendingPayoutsCount = adminNavData?.vendorPayouts
    ? adminNavData.vendorPayouts.filter((p) => p.status === "processing").length
    : 0;
  const adminPendingCount = adminPendingCouriersCount + adminPendingDeletionsCount;
  const adminTabActionCounts: Partial<Record<AdminTab, number>> = {
    dispatch: adminOverdueAlertsCount,
    approvals: adminPendingCouriersCount + adminOpenIncidentsCount,
    tickets: adminOpenTicketsCount,
    deletions: adminPendingDeletionsCount,
    ledger: adminPendingPayoutsCount,
  };

  const metadataFullName =
    typeof user?.user_metadata?.["full_name"] === "string"
      ? user.user_metadata["full_name"]
      : undefined;
  const metadataAvatarUrl =
    typeof user?.user_metadata?.["avatar_url"] === "string"
      ? user.user_metadata["avatar_url"]
      : undefined;

  const resolvedCustomerName = account?.fullName || metadataFullName || "";
  const resolvedCustomerEmail = account?.email || user?.email || "";
  const shortUserName = formatShortUserName(resolvedCustomerName, resolvedCustomerEmail);
  const signedInInitial = getUserInitial(resolvedCustomerName, resolvedCustomerEmail);
  const rawCustomerPhotoUrl =
    account?.customerPreferences?.profilePhotoUrl || metadataAvatarUrl || "";
  const customerPhotoUrl = withAvatarCacheKey(rawCustomerPhotoUrl, account?.updatedAt);

  const orderNotifications = buildCustomerOrderNotifications(connectedOrders ?? []);
  const activeNotificationCount = orderNotifications.filter((item) => item.isActive).length;

  const customerMobileNavItems = [
    {
      key: "home",
      to: "/" as const,
      label: "Home",
      icon: Home,
      active: path === "/" || path.startsWith("/vendors"),
      badge: 0,
      ariaLabel: "Home",
    },
    {
      key: "track",
      to: "/orders" as const,
      label: "Track",
      icon: Navigation,
      active: path === "/orders",
      badge: activeNotificationCount,
      ariaLabel:
        activeNotificationCount > 0
          ? `Track orders, ${activeNotificationCount} active`
          : "Track orders",
    },
    {
      key: "history",
      to: "/history" as const,
      label: "History",
      icon: History,
      active: path === "/history",
      badge: 0,
      ariaLabel: "Order history",
    },
    {
      key: "wallet",
      to: "/wallet" as const,
      label: "Wallet",
      icon: Wallet,
      active: path === "/wallet",
      badge: 0,
      ariaLabel: "My Wallet",
    },
    {
      key: "account",
      to: "/account" as const,
      label: "Account",
      icon: UserRound,
      active: path === "/account",
      badge: 0,
      ariaLabel: "My Account",
    },
  ];

  const renderAuthTrigger = (align: "start" | "end") => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="profile-menu-trigger"
          aria-label="Account profile — Sign in or Register"
          title="Sign in or Register"
        >
          <span className="avatar">
            <UserRound size={17} />
          </span>
          <span className="profile-menu-label">Account</span>
          <ChevronDown size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-56 glass-popover">
        <DropdownMenuLabel>{BRAND_NAME} Account</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="cursor-pointer py-2.5"
          onSelect={() =>
            openAuthForRole(
              isVendorPath ? "vendor" : isCourierPath ? "courier" : "customer",
              "signin",
            )
          }
        >
          <LogIn size={16} />
          <div className="flex flex-col">
            <span className="font-semibold">Sign in</span>
            <span className="text-xs text-muted-foreground">Phone or email &amp; password</span>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="cursor-pointer py-2.5"
          onSelect={() =>
            openAuthForRole(
              isVendorPath ? "vendor" : isCourierPath ? "courier" : "customer",
              "register",
            )
          }
        >
          <UserPlus size={16} />
          <div className="flex flex-col">
            <span className="font-semibold">Register</span>
            <span className="text-xs text-muted-foreground">Name, Ghana phone &amp; SMS code</span>
          </div>
        </DropdownMenuItem>
        {isCustomerPath && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground font-normal">
              Partner portals
            </DropdownMenuLabel>
            <DropdownMenuItem asChild className="cursor-pointer py-2">
              <Link to="/vendor">
                <Store size={15} />
                <span>Vendor portal</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="cursor-pointer py-2">
              <Link to="/courier">
                <Bike size={15} />
                <span>Courier portal</span>
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  // Standalone restricted 2FA login screen for /admin before authentication
  if (isAdminPath && !adminAuthenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="app-shell">
          <div className="workspace workspace-standalone">
            <header className="topbar">
              <div className="brand">
                <BrandLogo className="brand-logo" />
              </div>
              <div className="topbar-actions">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Lock size={13} />
                  Admin
                </span>
              </div>
            </header>
            <main>{children}</main>
            <footer className="page-footer">
              <span>{BRAND_NAME} Operations Console · Restricted access</span>
              <nav aria-label="Legal" className="footer-legal-links">
                <Link to="/privacy">Privacy Policy</Link>
                <span aria-hidden="true">·</span>
                <Link to="/terms">Terms of Service</Link>
                <span aria-hidden="true">·</span>
                <a
                  href="https://primehaven.tech"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="footer-credit-link"
                >
                  Developed by Prime Haven
                </a>
              </nav>
            </footer>
            <footer className="page-footer-mobile page-footer-mobile-plain">
              <a
                href="https://primehaven.tech"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-credit-link"
              >
                Developed by Prime Haven
              </a>
            </footer>
          </div>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        {showSidebar &&
          (isAdminPath ? (
            <aside className="sidebar sidebar-admin">
              <div className="admin-sidebar-profile">
                <div className="brand mb-3">
                  <BrandLogo className="brand-logo" />
                </div>
                <div className="flex items-center gap-3">
                  <span className="admin-sidebar-avatar" aria-hidden="true">
                    <ShieldCheck size={20} />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Hello,
                    </span>
                    <strong className="block truncate text-sm font-extrabold tracking-tight text-foreground">
                      Admin
                    </strong>
                  </div>
                </div>
              </div>

              <nav className="main-nav admin-side-nav" aria-label="Admin navigation">
                {ADMIN_NAV_GROUPS.map((group) => (
                  <div key={group.title} className="space-y-0.5">
                    <div className="sidebar-group-title">{group.title}</div>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const actionCount = adminTabActionCounts[item.key] ?? 0;
                      const isActive = adminTab === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          className={isActive ? "active" : ""}
                          onClick={() => setAdminTab(item.key)}
                        >
                          <Icon size={16} strokeWidth={isActive ? 2.2 : 1.9} />
                          <span className="flex-1 truncate text-left">{item.label}</span>
                          {actionCount > 0 && (
                            <span
                              className={`cg-admin-nav-count tabular-nums ${
                                isActive ? "cg-admin-nav-count--active" : ""
                              }`}
                            >
                              {actionCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>

              <div className="sidebar-bottom space-y-3">
                {adminNavData && (
                  <div className="admin-sidebar-pulse" aria-label="Live daily summary">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">Today’s pulse</span>
                      <button
                        type="button"
                        className="text-[11px] font-medium text-white/85 hover:text-white hover:underline cursor-pointer"
                        onClick={() => setAdminTab("dispatch")}
                      >
                        View all
                      </button>
                    </div>
                    <div className="mt-2.5 space-y-2 border-t border-white/18 pt-2.5 text-white">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] text-white/80">Live orders</span>
                        <strong className="text-sm font-extrabold tabular-nums">
                          {adminNavData.finances.ongoingOrders}
                        </strong>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] text-white/80">Delivered</span>
                        <strong className="text-sm font-extrabold tabular-nums">
                          {adminNavData.finances.deliveredOrders}
                        </strong>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] text-white/80">Active couriers</span>
                        <strong className="text-sm font-extrabold tabular-nums">
                          {adminNavData.couriers.filter((c) => c.status === "active").length}
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="admin-sidebar-pulse-cta mt-3"
                      onClick={() => setAdminTab("dispatch")}
                    >
                      <span>Orders board</span>
                      <Plus size={14} />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className="outline-button w-full min-h-[38px] rounded-xl text-xs"
                  onClick={async () => {
                    await signOutSession();
                    toast.success("Admin session locked.");
                  }}
                >
                  <LogOut size={14} />
                  Lock session
                </button>
                <div className="sidebar-legal-links">
                  <Link to="/privacy">Privacy</Link>
                  <span aria-hidden="true">·</span>
                  <Link to="/terms">Terms</Link>
                </div>
              </div>
            </aside>
          ) : isCourierPath ? (
            <aside className="sidebar portal-sidebar">
              <div className="brand">
                <BrandLogo className="brand-logo" />
              </div>
              <div className="sidebar-label">COURIER DISPATCH PORTAL</div>
              <nav className="main-nav" aria-label="Courier navigation">
                {COURIER_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={courierTab === item.key ? "active" : ""}
                      onClick={() => setCourierTab(item.key)}
                    >
                      <Icon size={19} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="sidebar-bottom">
                <div className="lunch-note">
                  <span className="note-icon">
                    <Smartphone size={21} />
                  </span>
                  <h3>Instant SMS alerts</h3>
                  <button
                    type="button"
                    className="text-button p-0 text-xs"
                    onClick={() => setCourierTab("alerts")}
                  >
                    Open SMS inbox <ArrowUpRight size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  className="support-link w-full justify-start"
                  onClick={() => openSupportModal("courier")}
                >
                  <Headphones size={17} />
                  Contact Support
                </button>
                <button
                  type="button"
                  className="outline-button w-full"
                  onClick={async () => {
                    await signOutSession();
                    toast.success("Signed out of courier portal.");
                    await navigate({ to: "/", replace: true });
                  }}
                >
                  <LogOut size={15} />
                  Sign out
                </button>
                <div className="sidebar-legal-links">
                  <Link to="/privacy">Privacy</Link>
                  <span aria-hidden="true">·</span>
                  <Link to="/terms">Terms</Link>
                </div>
              </div>
            </aside>
          ) : isVendorPath ? (
            <aside className="sidebar portal-sidebar portal-sidebar-vendor">
              <div className="brand">
                <BrandLogo className="brand-logo" />
              </div>
              <div className="sidebar-label">VENDOR KITCHEN PORTAL</div>
              <nav className="main-nav" aria-label="Vendor navigation">
                {VENDOR_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  if (item.key === "statements") {
                    const isOpen = vendorPayoutMenuOpen || vendorTab === "statements";
                    return (
                      <div key={item.key} className="space-y-1">
                        <button
                          type="button"
                          className={`${vendorTab === "statements" ? "active" : ""} justify-between w-full`}
                          aria-expanded={isOpen}
                          onClick={() => {
                            if (vendorTab === "statements") {
                              setVendorPayoutMenuOpen((prev) => !prev);
                            } else {
                              setVendorTab("statements");
                              setVendorPayoutMenuOpen(true);
                            }
                          }}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <Icon size={19} />
                            <span>{item.label}</span>
                          </span>
                          <ChevronDown
                            size={15}
                            className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
                          />
                        </button>
                        {isOpen && (
                          <div className="pl-7 space-y-1">
                            <button
                              type="button"
                              className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                                vendorTab === "statements" &&
                                vendorStatementsSection === "withdrawals"
                                  ? "bg-primary/10 text-primary"
                                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                              }`}
                              onClick={() => {
                                setVendorTab("statements");
                                setVendorStatementsSection("withdrawals");
                                setVendorPayoutMenuOpen(true);
                              }}
                            >
                              Withdrawal history
                            </button>
                            <button
                              type="button"
                              className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                                vendorTab === "statements" &&
                                vendorStatementsSection === "settlements"
                                  ? "bg-primary/10 text-primary"
                                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                              }`}
                              onClick={() => {
                                setVendorTab("statements");
                                setVendorStatementsSection("settlements");
                                setVendorPayoutMenuOpen(true);
                              }}
                            >
                              Recent settlement entries
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={vendorTab === item.key ? "active" : ""}
                      onClick={() => setVendorTab(item.key)}
                    >
                      <Icon size={19} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="sidebar-bottom">
                <div className="lunch-note">
                  <span className="note-icon">
                    <Store size={21} />
                  </span>
                  <h3>Kitchen &amp; Pickup</h3>
                  <button
                    type="button"
                    className="text-button p-0 text-xs"
                    onClick={() => setVendorTab("profile")}
                  >
                    Manage shop profile <ArrowUpRight size={14} />
                  </button>
                </div>
                {isSignedInVendor && (
                  <button
                    type="button"
                    className="outline-button w-full"
                    onClick={async () => {
                      const nextMode: "simple" | "full" =
                        vendorDashboardMode === "simple" ? "full" : "simple";
                      if (nextMode === "simple") {
                        setVendorTab("orders");
                      }
                      const key = ["vendor-portal-data", account.id] as const;
                      await queryClient.cancelQueries({ queryKey: ["vendor-portal-data"] });
                      const prev = queryClient.getQueryData<typeof vendorNavData>(key);
                      if (prev) {
                        queryClient.setQueryData(key, { ...prev, dashboardMode: nextMode });
                      }
                      try {
                        await setVendorDashboardModeFn({
                          data: { mode: nextMode, vendorId: account.id },
                        });
                        await queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] });
                        await queryClient.refetchQueries({ queryKey: ["vendor-portal-data"] });
                        toast.success(
                          nextMode === "simple"
                            ? "Switched to Simple View."
                            : "Switched to Full Dashboard.",
                        );
                      } catch (err) {
                        if (prev) queryClient.setQueryData(key, prev);
                        toast.error(
                          err instanceof Error ? err.message : "Could not switch dashboard view.",
                        );
                      }
                    }}
                  >
                    <LayoutDashboard size={15} />
                    {vendorDashboardMode === "simple"
                      ? "Switch to Full Dashboard"
                      : "Switch to Simple View"}
                  </button>
                )}
                <button
                  type="button"
                  className="support-link w-full justify-start"
                  onClick={() => openSupportModal("vendor")}
                >
                  <Headphones size={17} />
                  Contact Support
                </button>
                <button
                  type="button"
                  className="outline-button w-full"
                  onClick={async () => {
                    await signOutSession();
                    toast.success("Signed out of vendor portal.");
                    await navigate({ to: "/", replace: true });
                  }}
                >
                  <LogOut size={15} />
                  Sign out
                </button>
                <div className="sidebar-legal-links">
                  <Link to="/privacy">Privacy</Link>
                  <span aria-hidden="true">·</span>
                  <Link to="/terms">Terms</Link>
                </div>
              </div>
            </aside>
          ) : (
            <aside className="sidebar">
              <Link to="/" className="brand">
                <BrandLogo className="brand-logo" />
              </Link>
              <div className="sidebar-label">YOUR LUNCH, SORTED.</div>
              <nav className="main-nav" aria-label="Customer navigation">
                <Link
                  to="/"
                  className={path === "/" || path.startsWith("/vendors") ? "active" : ""}
                >
                  <Home size={20} />
                  Home
                </Link>
                <Link to="/orders" className={path === "/orders" ? "active" : ""}>
                  <ReceiptText size={20} />
                  Track orders
                </Link>
                <Link to="/history" className={path === "/history" ? "active" : ""}>
                  <History size={20} />
                  History
                </Link>
                <Link to="/wallet" className={path === "/wallet" ? "active" : ""}>
                  <Wallet size={20} />
                  My Wallet
                </Link>
                <Link to="/account" className={path === "/account" ? "active" : ""}>
                  <UserRound size={20} />
                  My account
                </Link>
              </nav>

              <div className="sidebar-bottom">
                <div className="lunch-note">
                  <span className="note-icon">
                    <Utensils size={23} />
                  </span>
                  <h3>
                    A little less walking.
                    <br />A lot more lunch.
                  </h3>
                  <Link to="/how-it-works">
                    How {BRAND_NAME} works <ArrowUpRight size={15} />
                  </Link>
                </div>
                <button
                  type="button"
                  className="support-link w-full justify-between"
                  onClick={() => openSupportModal("customer")}
                >
                  <span className="inline-flex items-center gap-2">
                    <Headphones size={19} />
                    Contact Support
                  </span>
                  <ArrowUpRight size={15} />
                </button>
                <div className="sidebar-legal-links">
                  <Link to="/help">Help FAQ</Link>
                  <span aria-hidden="true">·</span>
                  <Link to="/privacy">Privacy</Link>
                  <span aria-hidden="true">·</span>
                  <Link to="/terms">Terms</Link>
                </div>
                <span className="sidebar-copy">Made for your lunch break.</span>
              </div>
            </aside>
          ))}

        <div
          className={`workspace${
            isAdminPath ? " workspace-admin" : !showSidebar ? " workspace-standalone" : ""
          }`}
        >
          {!isCourierPath &&
            !(isVendorPath && isSignedInVendor) &&
            (isCustomerPath && path === "/" ? (
              <header className="topbar cg-home-ref-topbar">
                <div className="cg-home-ref-topbar-left">
                  {/* Desktop signed-in menu button only (hidden on mobile and logged-out desktop) */}
                  {isSignedInCustomer && (
                    <div className="cg-home-ref-desktop-menu">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="cg-ref-icon-btn"
                            aria-label="Open Chopify menu"
                          >
                            <Menu size={20} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-60 glass-popover p-1.5">
                          <DropdownMenuLabel className="py-2">{shortUserName}</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem asChild className="cursor-pointer">
                            <Link to="/">
                              <Home size={15} className="mr-2 text-primary" />
                              Home &amp; Kitchens
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild className="cursor-pointer">
                            <Link to="/orders">
                              <ReceiptText size={15} className="mr-2 text-primary" />
                              Track My Orders
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild className="cursor-pointer">
                            <Link to="/history">
                              <History size={15} className="mr-2 text-primary" />
                              Order History
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild className="cursor-pointer">
                            <Link to="/wallet">
                              <Wallet size={15} className="mr-2 text-primary" />
                              My Wallet
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild className="cursor-pointer">
                            <Link to="/account">
                              <UserRound size={15} className="mr-2 text-primary" />
                              My Account &amp; Settings
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild className="cursor-pointer">
                            <Link to="/how-it-works">
                              <Utensils size={15} className="mr-2 text-primary" />
                              How {BRAND_NAME} works
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="cursor-pointer"
                            onClick={() => openSupportModal("customer")}
                          >
                            <Headphones size={15} className="mr-2 text-primary" />
                            Contact Support
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="cursor-pointer text-destructive focus:text-destructive"
                            onClick={async () => {
                              await signOutSession();
                              toast.success("Signed out.");
                            }}
                          >
                            <LogOut size={15} className="mr-2" />
                            Sign out
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}

                  <Link
                    to="/"
                    className="brand cg-home-ref-logo-link"
                    aria-label={`${BRAND_NAME} home`}
                  >
                    <BrandLogo className="brand-logo" />
                  </Link>

                  {/* Desktop guest Account selector (Customer / Vendor / Courier sign-in) */}
                  {!isSignedInCustomer && (
                    <div className="cg-home-ref-desktop-account">{renderAuthTrigger("start")}</div>
                  )}
                </div>

                <div className="cg-home-ref-topbar-actions">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="cg-ref-icon-btn"
                        aria-label={
                          activeNotificationCount > 0
                            ? `Notifications, ${activeNotificationCount} active order updates`
                            : "Order notifications"
                        }
                      >
                        <Bell size={20} />
                        <AnimatePresence>
                          {activeNotificationCount > 0 && (
                            <motion.span
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              exit={{ scale: 0 }}
                              className="cg-ref-icon-badge tabular-nums"
                            >
                              {activeNotificationCount}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-80 glass-popover p-1.5">
                      <DropdownMenuLabel className="flex items-center justify-between py-2">
                        <span>Order notifications</span>
                        {activeNotificationCount > 0 && (
                          <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                            {activeNotificationCount} active
                          </span>
                        )}
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {orderNotifications.length > 0 ? (
                        <div className="max-h-72 overflow-y-auto space-y-1 py-1">
                          {orderNotifications.slice(0, 5).map((item) => (
                            <DropdownMenuItem
                              key={item.id}
                              asChild
                              className="cursor-pointer p-2.5"
                            >
                              <Link
                                to="/orders"
                                search={{ order: item.orderNumber }}
                                className="flex items-start gap-2.5 w-full"
                              >
                                <span
                                  className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                                    item.isActive ? "bg-primary" : "bg-muted-foreground/40"
                                  }`}
                                />
                                <div className="min-w-0 flex-1">
                                  <span className="block text-xs font-semibold text-foreground truncate">
                                    {item.title}
                                  </span>
                                  <span className="block text-[11px] text-muted-foreground line-clamp-2">
                                    {item.detail}
                                  </span>
                                </div>
                              </Link>
                            </DropdownMenuItem>
                          ))}
                        </div>
                      ) : (
                        <div className="px-3 py-4 text-center">
                          <p className="text-xs font-semibold text-foreground">
                            No order updates yet
                          </p>
                        </div>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild className="cursor-pointer justify-center py-2">
                        <Link to="/orders" className="text-xs font-semibold text-primary">
                          Open live order tracker
                        </Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {/* Basket icon visible across desktop & mobile topbar */}
                  <Link
                    to="/checkout"
                    className="cg-ref-icon-btn"
                    aria-label={`Basket, ${basketCount} items`}
                  >
                    <ShoppingBag size={20} />
                    {cart.length > 0 && (
                      <span className="cg-ref-icon-badge tabular-nums">{basketCount}</span>
                    )}
                  </Link>
                </div>
              </header>
            ) : (
              <header className="topbar">
                <div className="topbar-left">
                  {(() => {
                    const isAccountPage = path === "/account" || path.startsWith("/account/");
                    const isMobileLogoOnlyCustomerPage = isCustomerPath && !isAccountPage;
                    const brandClassName = !showSidebar
                      ? isAccountPage
                        ? "brand topbar-brand topbar-brand-desktop-only"
                        : "brand topbar-brand"
                      : isMobileLogoOnlyCustomerPage
                        ? "brand topbar-brand topbar-brand-mobile-only"
                        : null;
                    return (
                      <>
                        {brandClassName && (
                          <Link
                            to={getRoleHomeRoute(
                              resolveAuthenticatedRole({
                                accountRole: account?.role,
                                adminAuthenticated,
                              }),
                            )}
                            className={brandClassName}
                            aria-label={`${BRAND_NAME} home`}
                          >
                            <BrandLogo className="brand-logo" />
                          </Link>
                        )}
                        {isAdminPath ? (
                          <div className="min-w-0">
                            <span className="block text-[11px] font-medium text-muted-foreground">
                              {ADMIN_TAB_HEADINGS[adminTab].eyebrow}
                            </span>
                            <h1 className="truncate text-lg font-extrabold tracking-tight text-foreground sm:text-xl">
                              {ADMIN_TAB_HEADINGS[adminTab].title}
                            </h1>
                          </div>
                        ) : isCourierPath ? (
                          <div className="location-wrap">
                            <div className="location-button">
                              <span className="location-icon">
                                <Bike size={20} />
                              </span>
                              <span>
                                <small>COURIER ACCOUNT</small>
                                <strong>{account?.fullName || user?.email || "Courier"}</strong>
                              </span>
                            </div>
                          </div>
                        ) : isVendorPath ? (
                          <div className="location-wrap">
                            <div className="location-button">
                              <span className="location-icon">
                                <ChefHat size={20} />
                              </span>
                              <span>
                                <small>VENDOR ACCOUNT</small>
                                <strong>
                                  {account?.vendorProfile?.shopName ||
                                    account?.fullName ||
                                    "Partner Kitchen"}
                                </strong>
                              </span>
                            </div>
                          </div>
                        ) : isSignedInCustomer ? (
                          <div
                            className={
                              isMobileLogoOnlyCustomerPage
                                ? "topbar-profile-desktop-only"
                                : undefined
                            }
                          >
                            <Link
                              to="/account"
                              className="topbar-profile-pill"
                              aria-label={`${shortUserName} — Open account`}
                            >
                              <span className="avatar topbar-avatar">
                                {customerPhotoUrl ? (
                                  <img
                                    src={customerPhotoUrl}
                                    alt={shortUserName}
                                    className="h-full w-full object-cover"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  signedInInitial
                                )}
                              </span>
                              <span className="topbar-profile-name inline-flex items-center gap-1">
                                {shortUserName}
                                <BadgeCheck
                                  size={14}
                                  className="text-primary shrink-0"
                                  aria-label="Chopify Verified"
                                />
                              </span>
                            </Link>
                          </div>
                        ) : (
                          <div
                            className={
                              isMobileLogoOnlyCustomerPage
                                ? "topbar-profile-desktop-only"
                                : undefined
                            }
                          >
                            {renderAuthTrigger("start")}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div className="topbar-actions">
                  {!isCourierPath && !isVendorPath && !isAdminPath && (
                    <span className="pilot-tag">PILOT PREVIEW</span>
                  )}

                  {isCustomerPath && (
                    <>
                      <Link
                        to="/checkout"
                        className="top-basket"
                        aria-label={`Basket, ${basketCount} items`}
                      >
                        <ShoppingBag size={20} />
                        {cart.length > 0 && <span className="tabular-nums">{basketCount}</span>}
                      </Link>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="top-bell"
                            aria-label={
                              activeNotificationCount > 0
                                ? `Notifications, ${activeNotificationCount} active order updates`
                                : "Order notifications"
                            }
                          >
                            <Bell size={20} />
                            <AnimatePresence>
                              {activeNotificationCount > 0 && (
                                <motion.span
                                  initial={{ scale: 0 }}
                                  animate={{ scale: 1 }}
                                  exit={{ scale: 0 }}
                                  className="top-bell-badge tabular-nums"
                                >
                                  {activeNotificationCount}
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-80 glass-popover p-1.5">
                          <DropdownMenuLabel className="flex items-center justify-between py-2">
                            <span>Order notifications</span>
                            {activeNotificationCount > 0 && (
                              <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-bold text-primary">
                                {activeNotificationCount} active
                              </span>
                            )}
                          </DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          {orderNotifications.length > 0 ? (
                            <div className="max-h-72 overflow-y-auto space-y-1 py-1">
                              {orderNotifications.slice(0, 5).map((item) => (
                                <DropdownMenuItem
                                  key={item.id}
                                  asChild
                                  className="cursor-pointer p-2.5"
                                >
                                  <Link
                                    to="/orders"
                                    search={{ order: item.orderNumber }}
                                    className="flex items-start gap-2.5 w-full"
                                  >
                                    <span
                                      className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                                        item.isActive ? "bg-primary" : "bg-muted-foreground/40"
                                      }`}
                                    />
                                    <div className="min-w-0 flex-1">
                                      <span className="block text-xs font-semibold text-foreground truncate">
                                        {item.title}
                                      </span>
                                      <span className="block text-[11px] text-muted-foreground line-clamp-2">
                                        {item.detail}
                                      </span>
                                    </div>
                                  </Link>
                                </DropdownMenuItem>
                              ))}
                            </div>
                          ) : (
                            <div className="px-3 py-4 text-center">
                              <p className="text-xs font-semibold text-foreground">
                                No order updates yet
                              </p>
                            </div>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem asChild className="cursor-pointer justify-center py-2">
                            <Link to="/orders" className="text-xs font-semibold text-primary">
                              Open live order tracker
                            </Link>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}

                  {(isSignedInCourier || isSignedInVendor) && (
                    <>
                      {isSignedInVendor && account && (
                        <button
                          type="button"
                          className="outline-button md:hidden min-h-[36px] px-2.5 text-xs shrink-0"
                          aria-label={
                            vendorDashboardMode === "simple"
                              ? "Switch to Full Dashboard"
                              : "Switch to Simple View"
                          }
                          onClick={async () => {
                            const nextMode: "simple" | "full" =
                              vendorDashboardMode === "simple" ? "full" : "simple";
                            if (nextMode === "simple") {
                              setVendorTab("orders");
                            }
                            const key = ["vendor-portal-data", account.id] as const;
                            await queryClient.cancelQueries({ queryKey: ["vendor-portal-data"] });
                            const prev = queryClient.getQueryData<typeof vendorNavData>(key);
                            if (prev) {
                              queryClient.setQueryData(key, { ...prev, dashboardMode: nextMode });
                            }
                            try {
                              await setVendorDashboardModeFn({ data: { mode: nextMode } });
                              await queryClient.invalidateQueries({
                                queryKey: ["vendor-portal-data"],
                              });
                              await queryClient.refetchQueries({
                                queryKey: ["vendor-portal-data"],
                              });
                              toast.success(
                                nextMode === "simple"
                                  ? "Switched to Simple View."
                                  : "Switched to Full Dashboard.",
                              );
                            } catch (err) {
                              if (prev) queryClient.setQueryData(key, prev);
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Could not switch dashboard view.",
                              );
                            }
                          }}
                        >
                          <LayoutDashboard size={14} />
                          <span>
                            {vendorDashboardMode === "simple" ? "Full View" : "Simple View"}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="topbar-icon-button"
                        aria-label={
                          isSignedInCourier ? "Open courier alerts" : "Open vendor orders"
                        }
                        title={isSignedInCourier ? "Courier alerts" : "Vendor orders"}
                        onClick={() =>
                          isSignedInCourier ? setCourierTab("alerts") : setVendorTab("orders")
                        }
                      >
                        <BellRing size={19} />
                      </button>
                      <button
                        type="button"
                        className="topbar-icon-button"
                        aria-label="Sign out"
                        title="Sign out"
                        onClick={async () => {
                          await signOutSession();
                          toast.success(
                            `Signed out of ${isSignedInCourier ? "courier" : "vendor"} portal.`,
                          );
                          await navigate({ to: "/", replace: true });
                        }}
                      >
                        <LogOut size={18} />
                      </button>
                    </>
                  )}

                  {isAdminPath ? (
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        className="admin-topbar-search"
                        aria-label="Search orders, vendors, couriers"
                        onClick={() => {
                          window.dispatchEvent(new CustomEvent("chopify:open-admin-cmd"));
                        }}
                      >
                        <span className="truncate text-xs text-muted-foreground">Search…</span>
                        <span className="flex items-center gap-1.5">
                          <kbd className="cg-mono-num hidden rounded border border-border bg-muted px-1 py-0.5 text-[10px] font-bold text-muted-foreground sm:inline">
                            ⌘K
                          </kbd>
                          <Search size={15} className="text-foreground" />
                        </span>
                      </button>

                      {(() => {
                        const totalAdminAlerts =
                          adminOverdueAlertsCount +
                          adminPendingCouriersCount +
                          adminOpenIncidentsCount +
                          adminOpenTicketsCount +
                          adminPendingDeletionsCount +
                          adminPendingPayoutsCount;
                        return (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className="admin-topbar-bell"
                                aria-label={
                                  totalAdminAlerts > 0
                                    ? `Admin alerts, ${totalAdminAlerts} items need attention`
                                    : "Admin alerts"
                                }
                              >
                                <Bell size={18} />
                                {totalAdminAlerts > 0 && (
                                  <span className="admin-topbar-bell-badge tabular-nums">
                                    {totalAdminAlerts > 99 ? "99+" : totalAdminAlerts}
                                  </span>
                                )}
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-72 rounded-2xl p-1.5">
                              <DropdownMenuLabel className="flex items-center justify-between py-2">
                                <span className="text-xs font-bold">Action queue</span>
                                <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                                  {totalAdminAlerts} open
                                </span>
                              </DropdownMenuLabel>
                              <DropdownMenuSeparator />
                              <div className="space-y-0.5 py-1">
                                {[
                                  {
                                    label: "Overdue SLA orders",
                                    count: adminOverdueAlertsCount,
                                    tab: "dispatch" as AdminTab,
                                  },
                                  {
                                    label: "Partner approvals & incidents",
                                    count: adminPendingCouriersCount + adminOpenIncidentsCount,
                                    tab: "approvals" as AdminTab,
                                  },
                                  {
                                    label: "Open support tickets",
                                    count: adminOpenTicketsCount,
                                    tab: "tickets" as AdminTab,
                                  },
                                  {
                                    label: "Pending vendor payouts",
                                    count: adminPendingPayoutsCount,
                                    tab: "ledger" as AdminTab,
                                  },
                                  {
                                    label: "Account deletion requests",
                                    count: adminPendingDeletionsCount,
                                    tab: "deletions" as AdminTab,
                                  },
                                ].map((row) => (
                                  <DropdownMenuItem
                                    key={row.label}
                                    className="flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs"
                                    onSelect={() => setAdminTab(row.tab)}
                                  >
                                    <span className="font-medium text-foreground">{row.label}</span>
                                    <span
                                      className={`tabular-nums font-bold ${
                                        row.count > 0 ? "text-primary" : "text-muted-foreground"
                                      }`}
                                    >
                                      {row.count}
                                    </span>
                                  </DropdownMenuItem>
                                ))}
                              </div>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        );
                      })()}

                      <button
                        type="button"
                        className="admin-topbar-bell"
                        aria-label="Lock admin session"
                        title="Lock session"
                        onClick={async () => {
                          await signOutSession();
                          toast.success("Admin session locked.");
                        }}
                      >
                        <LogOut size={16} />
                      </button>
                    </div>
                  ) : !isCustomerPath && !isSignedInCourier && !isSignedInVendor ? (
                    renderAuthTrigger("end")
                  ) : null}
                </div>
              </header>
            ))}

          <main>
            {!isAdminPath && publicOps?.settings.maintenanceMode && (
              <div className="mx-auto mt-4 max-w-6xl px-4">
                <div className="preview-alert my-0">
                  <strong>Platform maintenance mode active</strong>
                  <p>{publicOps.settings.maintenanceBanner}</p>
                </div>
              </div>
            )}
            {!isAdminPath && publicOps?.settings.announcementBanner?.trim() && (
              <div className="mx-auto mt-4 max-w-6xl px-4">
                <div className="checkout-info my-0">
                  <BellRing size={16} />
                  <span>{publicOps.settings.announcementBanner}</span>
                </div>
              </div>
            )}
            <MotionPageTransition
              transitionKey={navPosition.transitionKey}
              routeKey={navPosition.routeKey}
              direction={pageSlideDirection}
            >
              {children}
            </MotionPageTransition>
          </main>

          <footer className="page-footer">
            <span>
              {isAdminPath
                ? `${BRAND_NAME} Coordinator Operations · Full audit & dispatch control`
                : isCourierPath
                  ? `${BRAND_NAME} Courier Dispatch · Real-time SMS order alerts`
                  : isVendorPath
                    ? `${BRAND_NAME} Vendor Portal · Direct MoMo & batch prep`
                    : "Good food. Fair prices. A better lunch break."}
            </span>
            <nav aria-label="Legal" className="footer-legal-links">
              <button
                type="button"
                className="text-button p-0 text-xs font-medium"
                onClick={() =>
                  openSupportModal(isVendorPath ? "vendor" : isCourierPath ? "courier" : "customer")
                }
              >
                Contact Support
              </button>
              <span aria-hidden="true">·</span>
              <a
                href={buildSupportWhatsappUrl("Hi Chopify Support, I need help.")}
                target="_blank"
                rel="noreferrer"
                title="WhatsApp Support"
              >
                WhatsApp Support
              </a>
              <span aria-hidden="true">·</span>
              <Link to="/privacy">Privacy Policy</Link>
              <span aria-hidden="true">·</span>
              <Link to="/terms">Terms of Service</Link>
              <span aria-hidden="true">·</span>
              <a
                href="https://primehaven.tech"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-credit-link"
              >
                Developed by Prime Haven
              </a>
            </nav>
          </footer>
          <footer className="page-footer-mobile">
            <a
              href="https://primehaven.tech"
              target="_blank"
              rel="noopener noreferrer"
              className="footer-credit-link"
            >
              Developed by Prime Haven
            </a>
          </footer>
        </div>

        {isAdminPath ? (
          <nav className="mobile-nav mobile-nav-customer" aria-label="Admin mobile navigation">
            {adminAuthenticated ? (
              [
                {
                  key: "board" as AdminTab,
                  label: "Overview",
                  icon: LayoutDashboard,
                  badge: adminPendingCount,
                },
                {
                  key: "dispatch" as AdminTab,
                  label: "Orders",
                  icon: BellRing,
                  badge: adminOverdueAlertsCount,
                },
                { key: "handover" as AdminTab, label: "Handover", icon: MapPin, badge: 0 },
                { key: "vendors" as AdminTab, label: "Vendors", icon: Store, badge: 0 },
                { key: "ledger" as AdminTab, label: "Finances", icon: ReceiptText, badge: 0 },
                {
                  key: "settings" as AdminTab,
                  label: "Settings",
                  icon: SlidersHorizontal,
                  badge: 0,
                },
              ].map((item) => {
                const Icon = item.icon;
                const active = adminTab === item.key;
                return (
                  <motion.div
                    key={item.key}
                    layout="position"
                    transition={MOBILE_TAB_SPRING}
                    className={`mobile-nav-slot ${active ? "active" : ""}`}
                  >
                    <button
                      type="button"
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      className={`mobile-nav-item ${active ? "active" : ""}`}
                      onClick={() => setAdminTab(item.key)}
                    >
                      {active && (
                        <motion.span
                          layoutId="admin-mobile-nav-pill"
                          className="mobile-nav-circle"
                          transition={MOBILE_TAB_SPRING}
                        />
                      )}
                      <span className="mobile-nav-icon-slot">
                        <Icon size={18} strokeWidth={2.2} className="mobile-nav-svg" />
                        {item.badge > 0 && (
                          <b className="mobile-nav-count tabular-nums">{item.badge}</b>
                        )}
                      </span>
                      <AnimatePresence initial={false} mode="popLayout">
                        {active && (
                          <motion.span
                            key={`admin-${item.key}-label`}
                            initial={{ opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -6 }}
                            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                            className="mobile-nav-text"
                          >
                            {item.label}
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </button>
                  </motion.div>
                );
              })
            ) : (
              <div className="mobile-nav-slot active">
                <Link to="/" aria-label="Home" className="mobile-nav-item active">
                  <span className="mobile-nav-circle" />
                  <span className="mobile-nav-icon-slot">
                    <Home size={18} strokeWidth={2.2} className="mobile-nav-svg" />
                  </span>
                  <span className="mobile-nav-text">Home</span>
                </Link>
              </div>
            )}
          </nav>
        ) : isCourierPath ? (
          <nav className="mobile-nav mobile-nav-customer" aria-label="Courier mobile navigation">
            {isSignedInCourier ? (
              COURIER_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = courierTab === item.key;
                const badge = item.key === "runs" ? courierLiveRunsCount : 0;
                return (
                  <motion.div
                    key={item.key}
                    layout="position"
                    transition={MOBILE_TAB_SPRING}
                    className={`mobile-nav-slot ${active ? "active" : ""}`}
                  >
                    <button
                      type="button"
                      aria-label={item.shortLabel}
                      aria-current={active ? "page" : undefined}
                      className={`mobile-nav-item ${active ? "active" : ""}`}
                      onClick={() => setCourierTab(item.key)}
                    >
                      {active && (
                        <motion.span
                          layoutId="courier-mobile-nav-pill"
                          className="mobile-nav-circle"
                          transition={MOBILE_TAB_SPRING}
                        />
                      )}
                      <span className="mobile-nav-icon-slot">
                        <Icon size={18} strokeWidth={2.2} className="mobile-nav-svg" />
                        {badge > 0 && <b className="mobile-nav-count tabular-nums">{badge}</b>}
                      </span>
                      <AnimatePresence initial={false} mode="popLayout">
                        {active && (
                          <motion.span
                            key={`courier-${item.key}-label`}
                            initial={{ opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -6 }}
                            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                            className="mobile-nav-text"
                          >
                            {item.shortLabel}
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </button>
                  </motion.div>
                );
              })
            ) : (
              <div className="mobile-nav-slot active">
                <Link to="/" aria-label="Home" className="mobile-nav-item active">
                  <span className="mobile-nav-circle" />
                  <span className="mobile-nav-icon-slot">
                    <Home size={18} strokeWidth={2.2} className="mobile-nav-svg" />
                  </span>
                  <span className="mobile-nav-text">Home</span>
                </Link>
              </div>
            )}
          </nav>
        ) : isVendorPath ? (
          <nav
            className="mobile-nav mobile-nav-customer mobile-nav-vendor"
            aria-label="Vendor mobile navigation"
          >
            {isSignedInVendor ? (
              VENDOR_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = vendorTab === item.key;
                const badge = item.key === "orders" ? vendorActionableOrdersCount : 0;
                return (
                  <motion.div
                    key={item.key}
                    layout="position"
                    transition={MOBILE_TAB_SPRING}
                    className={`mobile-nav-slot ${active ? "active" : ""}`}
                  >
                    <button
                      type="button"
                      aria-label={item.shortLabel}
                      aria-current={active ? "page" : undefined}
                      className={`mobile-nav-item ${active ? "active" : ""}`}
                      onClick={() => setVendorTab(item.key)}
                    >
                      {active && (
                        <motion.span
                          layoutId="vendor-mobile-nav-pill"
                          className="mobile-nav-circle"
                          transition={MOBILE_TAB_SPRING}
                        />
                      )}
                      <span className="mobile-nav-icon-slot">
                        <Icon size={18} strokeWidth={2.2} className="mobile-nav-svg" />
                        {badge > 0 && <b className="mobile-nav-count tabular-nums">{badge}</b>}
                      </span>
                      <AnimatePresence initial={false} mode="popLayout">
                        {active && (
                          <motion.span
                            key={`vendor-${item.key}-label`}
                            initial={{ opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -6 }}
                            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                            className="mobile-nav-text"
                          >
                            {item.shortLabel}
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </button>
                  </motion.div>
                );
              })
            ) : (
              <div className="mobile-nav-slot active">
                <Link to="/" aria-label="Home" className="mobile-nav-item active">
                  <span className="mobile-nav-circle" />
                  <span className="mobile-nav-icon-slot">
                    <Home size={18} strokeWidth={2.2} className="mobile-nav-svg" />
                  </span>
                  <span className="mobile-nav-text">Home</span>
                </Link>
              </div>
            )}
          </nav>
        ) : (
          <nav className="mobile-nav mobile-nav-customer" aria-label="Customer mobile navigation">
            {customerMobileNavItems.map((item) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.key}
                  layout
                  transition={MOBILE_TAB_SPRING}
                  className={`mobile-nav-slot ${item.active ? "active" : ""}`}
                >
                  <Link
                    to={item.to}
                    preload="render"
                    aria-label={item.ariaLabel}
                    aria-current={item.active ? "page" : undefined}
                    className={`mobile-nav-item ${item.active ? "active" : ""}`}
                  >
                    {item.active && (
                      <motion.span
                        layoutId="customer-mobile-nav-pill"
                        className="mobile-nav-circle"
                        transition={MOBILE_TAB_SPRING}
                      />
                    )}
                    <span className="mobile-nav-icon-slot">
                      <Icon
                        size={17}
                        strokeWidth={item.active ? 2.3 : 2}
                        className="mobile-nav-svg"
                      />
                      {item.badge > 0 && (
                        <b className="mobile-nav-count tabular-nums">{item.badge}</b>
                      )}
                    </span>
                    <AnimatePresence initial={false} mode="popLayout">
                      {item.active && (
                        <motion.span
                          key={`customer-${item.key}-label`}
                          initial={{ opacity: 0, x: -6 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -6 }}
                          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                          className="mobile-nav-text"
                        >
                          {item.label}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </Link>
                </motion.div>
              );
            })}
          </nav>
        )}
        <AnimatePresence>
          {isCustomerPath && basketCount > 0 && path !== "/checkout" && (
            <motion.div
              key="floating-basket-fab"
              initial={{ opacity: 0, scale: 0.72, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.72, y: 16 }}
              transition={{ type: "spring", stiffness: 420, damping: 28 }}
              className="cg-floating-basket-fab-wrap"
            >
              <Link
                to="/checkout"
                className="cg-floating-basket-fab"
                aria-label={`Open lunch basket (${basketCount} ${basketCount === 1 ? "item" : "items"})`}
                data-testid="floating-basket-fab"
              >
                <ShoppingBag size={22} strokeWidth={2.2} />
                <span className="cg-floating-basket-fab-badge tabular-nums">{basketCount}</span>
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
        <FloatingActiveOrderBar />
        <AuthDialog />
        <ContactSupportModal />
      </div>
    </MotionConfig>
  );
}

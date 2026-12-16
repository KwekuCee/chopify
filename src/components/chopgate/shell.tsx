import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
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
  Building2,
  LogIn,
  UserPlus,
} from "lucide-react";
import { useState } from "react";
import { useChopGate, type AdminTab, type CourierTab, type VendorTab } from "./provider";
import { AuthDialog } from "./auth-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BRAND_NAME, PILOT_SITE, splitBrandParts } from "@/lib/catalog";
import { getPublicOpsConfigFn } from "@/lib/ops.functions";
import { toast } from "sonner";

const ADMIN_NAV_GROUPS: Array<{
  title: string;
  items: Array<{ key: AdminTab; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    title: "Live Operations",
    items: [
      { key: "board", label: "Run board & slots", icon: LayoutDashboard },
      { key: "dispatch", label: "Orders & SMS alerts", icon: BellRing },
      { key: "handover", label: "Handover points", icon: MapPin },
    ],
  },
  {
    title: "Partners & Fleet",
    items: [
      { key: "vendors", label: "Vendors & kitchens", icon: Store },
      { key: "couriers", label: "Couriers & fleet", icon: Bike },
    ],
  },
  {
    title: "Finance & Governance",
    items: [
      { key: "ledger", label: "Finances & ledger", icon: ReceiptText },
      { key: "approvals", label: "Approvals & incidents", icon: ClipboardCheck },
      { key: "audit", label: "Audit trail & KPI", icon: FileSpreadsheet },
      { key: "settings", label: "Maintenance & SMS", icon: SlidersHorizontal },
    ],
  },
];

const COURIER_NAV_ITEMS: Array<{
  key: CourierTab;
  label: string;
  shortLabel: string;
  icon: typeof Navigation;
}> = [
  { key: "runs", label: "Live alerts & runs", shortLabel: "Runs", icon: Navigation },
  { key: "alerts", label: "SMS alert inbox", shortLabel: "Alerts", icon: Smartphone },
  { key: "wallet", label: "Credit & ledger", shortLabel: "Credit", icon: Wallet },
  { key: "profile", label: "Courier profile", shortLabel: "Profile", icon: UserCheck },
];

const VENDOR_NAV_ITEMS: Array<{
  key: VendorTab;
  label: string;
  shortLabel: string;
  icon: typeof ClipboardList;
}> = [
  { key: "orders", label: "Batch orders", shortLabel: "Orders", icon: ClipboardList },
  { key: "menu", label: "Menu & parity", shortLabel: "Menu", icon: UtensilsCrossed },
  { key: "statements", label: "Commission statements", shortLabel: "Billing", icon: ReceiptText },
  { key: "profile", label: "Shop profile & location", shortLabel: "Shop", icon: Store },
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
  } = useChopGate();
  const navigate = useNavigate();
  const [location, setLocation] = useState(false);
  const brand = splitBrandParts(BRAND_NAME);
  const basketCount = cart.reduce((a, b) => a + b.quantity, 0);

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
  const showSidebar = isAdminPath
    ? adminAuthenticated
    : isCourierPath
      ? isSignedInCourier
      : isVendorPath
        ? isSignedInVendor
        : isSignedInCustomer;

  const activeHandoverPoints = publicOps?.handoverPoints ?? [];
  const primaryHandoverLabel = activeHandoverPoints[0]?.name ?? PILOT_SITE;
  const allowOfficeDelivery = publicOps?.settings.allowOfficeDelivery ?? true;
  const slotOpen = publicOps?.settings.slotOpen ?? true;

  const signedInInitial = (account?.fullName || account?.email || user?.email || "Y")
    .slice(0, 1)
    .toUpperCase();

  // Standalone restricted 2FA login screen for /admin before authentication
  if (isAdminPath && !adminAuthenticated) {
    return (
      <div className="app-shell">
        <div className="workspace workspace-standalone">
          <header className="topbar">
            <div className="brand">
              <span className="brand-icon">
                <ShieldCheck size={22} />
              </span>
              {brand.primary}
              {brand.accent && <span>{brand.accent}</span>}
              <span className="brand-dot">.</span>
            </div>
            <div className="topbar-actions">
              <span className="subtle-tag">
                <Lock size={12} className="inline mr-1" />
                ADMIN 2FA GATE
              </span>
            </div>
          </header>
          <main>{children}</main>
          <footer className="page-footer">
            <span>{BRAND_NAME} Operations Console · Restricted access</span>
            <span>Google / Microsoft Authenticator required</span>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {showSidebar &&
        (isAdminPath ? (
          <aside className="sidebar sidebar-admin">
            <div className="brand">
              <span className="brand-icon">
                <ShieldCheck size={22} />
              </span>
              {brand.primary}
              {brand.accent && <span>{brand.accent}</span>}
              <span className="brand-dot">.</span>
            </div>
            <div className="sidebar-label">COORDINATOR OPS CONSOLE</div>
            <nav className="main-nav" aria-label="Admin navigation">
              {ADMIN_NAV_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <div className="sidebar-group-title">{group.title}</div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={adminTab === item.key ? "active" : ""}
                        onClick={() => setAdminTab(item.key)}
                      >
                        <Icon size={18} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="sidebar-bottom">
              <div className="lunch-note mb-3">
                <span className="note-icon">
                  <MapPin size={20} />
                </span>
                <h3>
                  {activeHandoverPoints.length} handover point
                  {activeHandoverPoints.length === 1 ? "" : "s"}
                </h3>
                <p>
                  {slotOpen ? "Sitting day slot OPEN" : "Recess · Slots CLOSED"}
                  <br />
                  {allowOfficeDelivery ? "Office delivery active" : "Gate-only handover"}
                </p>
              </div>
              <button
                type="button"
                className="outline-button w-full"
                onClick={async () => {
                  await signOutSession();
                  toast.success("Admin session locked.");
                }}
              >
                <LogOut size={15} />
                Lock admin session
              </button>
            </div>
          </aside>
        ) : isCourierPath ? (
          <aside className="sidebar portal-sidebar">
            <div className="brand">
              <span className="brand-icon">
                <Bike size={22} />
              </span>
              {brand.primary}
              {brand.accent && <span>{brand.accent}</span>}
              <span className="brand-dot">.</span>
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
                <p>
                  New customer orders trigger an SMS dispatch alert directly to registered courier
                  phones.
                </p>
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
                className="outline-button w-full"
                onClick={async () => {
                  await signOutSession();
                  toast.success("Signed out of courier portal.");
                }}
              >
                <LogOut size={15} />
                Sign out
              </button>
            </div>
          </aside>
        ) : isVendorPath ? (
          <aside className="sidebar portal-sidebar">
            <div className="brand">
              <span className="brand-icon">
                <ChefHat size={22} />
              </span>
              {brand.primary}
              {brand.accent && <span>{brand.accent}</span>}
              <span className="brand-dot">.</span>
            </div>
            <div className="sidebar-label">VENDOR KITCHEN PORTAL</div>
            <nav className="main-nav" aria-label="Vendor navigation">
              {VENDOR_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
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
                <p>
                  Keep your menu current before {publicOps?.settings.cutoffLabel ?? "11:30 AM"} and
                  keep your pickup street address up to date.
                </p>
                <button
                  type="button"
                  className="text-button p-0 text-xs"
                  onClick={() => setVendorTab("profile")}
                >
                  Manage shop profile <ArrowUpRight size={14} />
                </button>
              </div>
              <button
                type="button"
                className="outline-button w-full"
                onClick={async () => {
                  await signOutSession();
                  toast.success("Signed out of vendor portal.");
                  void navigate({ to: "/" });
                }}
              >
                <LogOut size={15} />
                Sign out
              </button>
            </div>
          </aside>
        ) : (
          <aside className="sidebar">
            <Link to="/" className="brand">
              <span className="brand-icon">
                <Utensils size={22} />
              </span>
              {brand.primary}
              {brand.accent && <span>{brand.accent}</span>}
              <span className="brand-dot">.</span>
            </Link>
            <div className="sidebar-label">YOUR LUNCH, SORTED.</div>
            <nav className="main-nav" aria-label="Customer navigation">
              <Link to="/" className={path === "/" || path.startsWith("/vendors") ? "active" : ""}>
                <Home size={20} />
                Home
              </Link>
              <Link to="/orders" className={path === "/orders" ? "active" : ""}>
                <ReceiptText size={20} />
                My orders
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
                <p>
                  Local favourites.
                  <br />
                  Right at your gate or office.
                </p>
                <Link to="/how-it-works">
                  How {BRAND_NAME} works <ArrowUpRight size={15} />
                </Link>
              </div>
              <Link className="support-link" to="/help">
                <Headphones size={19} />
                Need a hand?
                <ArrowUpRight size={15} />
              </Link>
              <span className="sidebar-copy">Made for your lunch break.</span>
            </div>
          </aside>
        ))}

      <div
        className={`workspace${
          isAdminPath ? " workspace-admin" : !showSidebar ? " workspace-standalone" : ""
        }`}
      >
        <header className="topbar">
          <div className="topbar-left">
            {!showSidebar && (
              <Link to="/" className="brand topbar-brand">
                <span className="brand-icon">
                  <Utensils size={20} />
                </span>
                {brand.primary}
                {brand.accent && <span>{brand.accent}</span>}
                <span className="brand-dot">.</span>
              </Link>
            )}
            {isAdminPath ? (
              <div className="location-wrap">
                <div className="location-button">
                  <span className="location-icon">
                    <ShieldCheck size={20} />
                  </span>
                  <span>
                    <small>OPERATIONS CONTROL</small>
                    <strong>
                      {slotOpen ? "Sitting day active" : "Recess / Closed"}{" "}
                      <span>
                        · {activeHandoverPoints.length} handover point
                        {activeHandoverPoints.length === 1 ? "" : "s"}
                      </span>
                    </strong>
                  </span>
                </div>
              </div>
            ) : isCourierPath ? (
              <div className="location-wrap">
                <div className="location-button">
                  <span className="location-icon">
                    <Bike size={20} />
                  </span>
                  <span>
                    <small>COURIER DISPATCH ZONE</small>
                    <strong>
                      {primaryHandoverLabel}{" "}
                      <span>{allowOfficeDelivery ? "· + Office drops" : "· Gate drops"}</span>
                    </strong>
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
                    <small>VENDOR KITCHEN PORTAL</small>
                    <strong>
                      {account?.vendorProfile?.shopName || "Partner Kitchens"}{" "}
                      <span>· {publicOps?.settings.handoverLabel ?? "12:30 PM"} batch</span>
                    </strong>
                  </span>
                </div>
              </div>
            ) : (
              <div className="location-wrap">
                <button className="location-button" onClick={() => setLocation(!location)}>
                  <span className="location-icon">
                    <MapPin size={20} />
                  </span>
                  <span>
                    <small>AVAILABLE HANDOVER POINTS</small>
                    <strong>
                      {primaryHandoverLabel}{" "}
                      <span>
                        {activeHandoverPoints.length > 1
                          ? `· +${activeHandoverPoints.length - 1} more`
                          : allowOfficeDelivery
                            ? "· or Office delivery"
                            : ""}
                      </span>
                    </strong>
                  </span>
                  <ChevronDown size={16} />
                </button>
                {location && (
                  <div className="location-popover">
                    <strong>Active delivery &amp; handover points</strong>
                    <ul className="mt-2 space-y-1.5 text-xs">
                      {activeHandoverPoints.map((hp) => (
                        <li key={hp.id} className="border-b border-border pb-1.5 last:border-b-0">
                          <span className="font-semibold text-foreground block">{hp.name}</span>
                          <span className="muted block">{hp.instructions}</span>
                        </li>
                      ))}
                    </ul>
                    {allowOfficeDelivery && (
                      <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-primary">
                        <Building2 size={14} className="mt-0.5 shrink-0" />
                        <span>
                          Office delivery available at checkout (enter building, floor &amp; phone).
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="topbar-actions">
            <span className="pilot-tag">
              <span />
              {isAdminPath
                ? "ADMIN 2FA"
                : isCourierPath
                  ? "COURIER DISPATCH"
                  : isVendorPath
                    ? "VENDOR KITCHEN"
                    : "PILOT PREVIEW"}
            </span>
            {isCustomerPath && (
              <Link
                to="/checkout"
                className="top-basket"
                aria-label={`Basket, ${basketCount} items`}
              >
                <ShoppingBag size={20} />
                {cart.length > 0 && <span>{basketCount}</span>}
              </Link>
            )}
            {isAdminPath ? (
              <span className="avatar" aria-label="Admin signed in">
                A
              </span>
            ) : (isCourierPath && isSignedInCourier) ||
              (isVendorPath && isSignedInVendor) ||
              (isCustomerPath && isSignedInCustomer) ? (
              isCourierPath ? (
                <button
                  type="button"
                  className="avatar"
                  aria-label="Courier profile"
                  onClick={() => setCourierTab("profile")}
                >
                  {signedInInitial}
                </button>
              ) : isVendorPath ? (
                <button
                  type="button"
                  className="avatar"
                  aria-label="Vendor profile"
                  onClick={() => setVendorTab("profile")}
                >
                  {signedInInitial}
                </button>
              ) : (
                <Link to="/account" className="avatar" aria-label="Your account">
                  {signedInInitial}
                </Link>
              )
            ) : (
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
                <DropdownMenuContent align="end" className="w-56">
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
                      <span className="text-xs text-muted-foreground">
                        Phone or email &amp; password
                      </span>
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
                      <span className="text-xs text-muted-foreground">
                        Name, Ghana phone &amp; SMS code
                      </span>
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
            )}
          </div>
        </header>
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
          {children}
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
          <span>
            {BRAND_NAME} · {primaryHandoverLabel}
          </span>
        </footer>
      </div>

      {isAdminPath ? (
        <nav className="mobile-nav" aria-label="Admin mobile navigation">
          {[
            { key: "board" as AdminTab, label: "Board", icon: LayoutDashboard },
            { key: "dispatch" as AdminTab, label: "Alerts", icon: BellRing },
            { key: "handover" as AdminTab, label: "Points", icon: MapPin },
            { key: "ledger" as AdminTab, label: "Ledger", icon: ReceiptText },
            { key: "settings" as AdminTab, label: "Settings", icon: SlidersHorizontal },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.key} type="button" onClick={() => setAdminTab(item.key)}>
                <Icon size={18} />
                {item.label}
              </button>
            );
          })}
        </nav>
      ) : isCourierPath ? (
        <nav className="mobile-nav" aria-label="Courier mobile navigation">
          {isSignedInCourier ? (
            COURIER_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.key} type="button" onClick={() => setCourierTab(item.key)}>
                  <Icon size={18} />
                  {item.shortLabel}
                </button>
              );
            })
          ) : (
            <Link to="/">
              <Home size={18} />
              Home
            </Link>
          )}
        </nav>
      ) : isVendorPath ? (
        <nav className="mobile-nav" aria-label="Vendor mobile navigation">
          {isSignedInVendor ? (
            VENDOR_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button key={item.key} type="button" onClick={() => setVendorTab(item.key)}>
                  <Icon size={18} />
                  {item.shortLabel}
                </button>
              );
            })
          ) : (
            <Link to="/">
              <Home size={18} />
              Home
            </Link>
          )}
        </nav>
      ) : (
        <nav className="mobile-nav mobile-nav-customer" aria-label="Customer mobile navigation">
          <Link to="/" className={path === "/" || path.startsWith("/vendors") ? "active" : ""}>
            <Home size={19} />
            Home
          </Link>
          <Link to="/orders" className={path === "/orders" ? "active" : ""}>
            <Navigation size={19} />
            Track
          </Link>
          <Link
            to="/checkout"
            className={`mobile-nav-center ${path === "/checkout" ? "active" : ""}`}
            aria-label={`Basket, ${basketCount} items`}
          >
            <span className="mobile-nav-fab">
              <ShoppingBag size={20} />
              {basketCount > 0 && <b className="tabular-nums">{basketCount}</b>}
            </span>
            Basket
          </Link>
          <Link to="/how-it-works" className={path === "/how-it-works" ? "active" : ""}>
            <Utensils size={19} />
            Guide
          </Link>
          <Link to="/account" className={path === "/account" ? "active" : ""}>
            <UserRound size={19} />
            Account
          </Link>
        </nav>
      )}
      <AuthDialog />
    </div>
  );
}

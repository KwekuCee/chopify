import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Clock3,
  CheckCircle2,
  Printer,
  Smartphone,
  Banknote,
  ReceiptText,
  ChefHat,
  ShieldCheck,
  AlertCircle,
  UtensilsCrossed,
  Store,
} from "lucide-react";
import {
  BRAND_NAME,
  catalogOptions,
  getCutOffCountdown,
  getVendorMenuMode,
  getVendorMomoNumber,
  pageHead,
  PILOT_SITE,
  setVendorMenuMode,
  SLOT_CUTOFF_LABEL,
  SLOT_HANDOVER_LABEL,
  type VendorMenuMode,
} from "@/lib/catalog";
import { commission, isPriceParityWarning, money } from "@/lib/money";
import { supabase } from "@/integrations/supabase/client";
import { useChopGate } from "@/components/chopgate/provider";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import {
  VendorLocationPicker,
  type VendorLocationValue,
} from "@/components/chopgate/vendor-location-picker";
import { saveAccountOnboardingFn } from "@/lib/auth.functions";
import { toast } from "sonner";

type VendorOrderStatus =
  "awaiting_payment" | "placed" | "accepted" | "preparing" | "ready" | "rejected";

type BatchOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  customerLabel: string;
  items: { id: string; name: string; quantity: number; price_pesewas: number }[];
  foodTotalPesewas: number;
  paymentMode: "momo" | "cash";
  momoConfirmed: boolean;
  notes: string;
  status: VendorOrderStatus;
  source: "live_preview" | "sample";
};

const INITIAL_SAMPLE_ORDERS: BatchOrder[] = [
  {
    id: "sample-1042",
    orderNumber: "CH-1042",
    vendorId: "efua",
    customerLabel: "Ama · Committee Clerk",
    items: [
      { id: "jollof", name: "Jollof & grilled chicken", quantity: 2, price_pesewas: 4000 },
      { id: "plantain", name: "Jollof & plantain", quantity: 1, price_pesewas: 3000 },
    ],
    foodTotalPesewas: 11000,
    paymentMode: "momo",
    momoConfirmed: false,
    notes: "Less pepper on one jollof please.",
    status: "awaiting_payment",
    source: "sample",
  },
  {
    id: "sample-1043",
    orderNumber: "CH-1043",
    vendorId: "efua",
    customerLabel: "Kofi · MP Aide",
    items: [{ id: "jollof", name: "Jollof & grilled chicken", quantity: 1, price_pesewas: 4000 }],
    foodTotalPesewas: 4000,
    paymentMode: "momo",
    momoConfirmed: true,
    notes: "",
    status: "accepted",
    source: "sample",
  },
  {
    id: "sample-1044",
    orderNumber: "CH-1044",
    vendorId: "waakye",
    customerLabel: "Esi · Hansard",
    items: [
      { id: "waakye-special", name: "Waakye special", quantity: 2, price_pesewas: 3500 },
      { id: "waakye-egg", name: "Waakye & egg", quantity: 1, price_pesewas: 2500 },
    ],
    foodTotalPesewas: 9500,
    paymentMode: "cash",
    momoConfirmed: true,
    notes: "Extra shito on the side.",
    status: "preparing",
    source: "sample",
  },
  {
    id: "sample-1045",
    orderNumber: "CH-1045",
    vendorId: "mama",
    customerLabel: "Kwame · Research",
    items: [{ id: "fufu", name: "Fufu & light soup", quantity: 2, price_pesewas: 4500 }],
    foodTotalPesewas: 9000,
    paymentMode: "momo",
    momoConfirmed: true,
    notes: "",
    status: "ready",
    source: "sample",
  },
  {
    id: "sample-1046",
    orderNumber: "CH-1046",
    vendorId: "grill",
    customerLabel: "Abena · Legal",
    items: [{ id: "banku", name: "Banku & grilled tilapia", quantity: 1, price_pesewas: 5500 }],
    foodTotalPesewas: 5500,
    paymentMode: "cash",
    momoConfirmed: true,
    notes: "Extra green pepper.",
    status: "placed",
    source: "sample",
  },
];

export const Route = createFileRoute("/vendor")({
  loader: ({ context }) => context.queryClient.ensureQueryData(catalogOptions),
  head: () =>
    pageHead(
      "Vendor kitchen portal",
      "Manage incoming lunch batch orders, shop profile & Google Maps pin, prep counts, and weekly commission statements.",
    ),
  component: VendorPortal,
});

function VendorPortal() {
  const { data: catalog } = useSuspenseQuery(catalogOptions);
  const queryClient = useQueryClient();
  const { user, account, openAuthForRole, updateAccountProfile } = useChopGate();
  const [selectedVendorId, setSelectedVendorId] = useState(catalog.vendors[0]?.id ?? "efua");
  const isIncompleteVendor = account?.role === "vendor" && !account.profileCompleted;
  const [tab, setTab] = useState<"orders" | "menu" | "statements" | "profile">(() =>
    isIncompleteVendor ? "profile" : "orders",
  );
  const [showTicket, setShowTicket] = useState(false);
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  const [statusOverrides, setStatusOverrides] = useState<Record<string, VendorOrderStatus>>({});
  const [confirmedMomoIds, setConfirmedMomoIds] = useState<Record<string, boolean>>({});
  const [statementPaid, setStatementPaid] = useState(false);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [menuMode, setMenuMode] = useState<VendorMenuMode>(() =>
    getVendorMenuMode(selectedVendorId),
  );
  const [newItemName, setNewItemName] = useState("");
  const [newItemPrice, setNewItemPrice] = useState("");
  const [slotCapacity, setSlotCapacity] = useState<Record<string, number>>({});

  // Vendor onboarding & shop location state
  const [fullName, setFullName] = useState(account?.fullName ?? "");
  const [phone, setPhone] = useState(account?.phone ?? "");
  const [email, setEmail] = useState(account?.email ?? "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [shopName, setShopName] = useState(account?.vendorProfile?.shopName ?? "");
  const [shopDescription, setShopDescription] = useState(
    account?.vendorProfile?.shopDescription ?? "",
  );
  const [cuisine, setCuisine] = useState(account?.vendorProfile?.cuisine ?? "Ghanaian local");
  const [momoNumber, setMomoNumber] = useState(account?.vendorProfile?.momoNumber ?? "");
  const [momoAccountName, setMomoAccountName] = useState(
    account?.vendorProfile?.momoAccountName ?? "",
  );
  const [shopMenuMode, setShopMenuMode] = useState<"daily" | "weekly">(
    account?.vendorProfile?.menuMode ?? "daily",
  );
  const [dailyCapacity, setDailyCapacity] = useState(account?.vendorProfile?.dailyCapacity ?? 40);
  const [openingHours, setOpeningHours] = useState(
    account?.vendorProfile?.openingHours ?? "08:00 – 15:00",
  );
  const [ghanaCardId, setGhanaCardId] = useState(account?.vendorProfile?.ghanaCardId ?? "");
  const [hygieneCertNumber, setHygieneCertNumber] = useState(
    account?.vendorProfile?.hygieneCertNumber ?? "",
  );
  const [hygieneCertExpiry, setHygieneCertExpiry] = useState(
    account?.vendorProfile?.hygieneCertExpiry ?? "",
  );
  const [priceParityDeclared, setPriceParityDeclared] = useState(
    account?.vendorProfile?.priceParityDeclared ?? false,
  );
  const [shopLocation, setShopLocation] = useState<VendorLocationValue>({
    address: account?.vendorProfile?.shopAddress ?? "",
    placeId: account?.vendorProfile?.shopPlaceId ?? "",
    lat: account?.vendorProfile?.shopLat ?? null,
    lng: account?.vendorProfile?.shopLng ?? null,
  });
  const [savingShop, setSavingShop] = useState(false);

  useEffect(() => {
    if (!account) return;
    setFullName(account.fullName);
    setPhone(account.phone);
    setEmail(account.email);
    if (account.role === "vendor" && !account.profileCompleted) {
      setTab("profile");
    }
    if (account.vendorProfile) {
      setShopName(account.vendorProfile.shopName);
      setShopDescription(account.vendorProfile.shopDescription);
      setCuisine(account.vendorProfile.cuisine);
      setMomoNumber(account.vendorProfile.momoNumber);
      setMomoAccountName(account.vendorProfile.momoAccountName);
      setShopMenuMode(account.vendorProfile.menuMode);
      setDailyCapacity(account.vendorProfile.dailyCapacity);
      setOpeningHours(account.vendorProfile.openingHours);
      setGhanaCardId(account.vendorProfile.ghanaCardId);
      setHygieneCertNumber(account.vendorProfile.hygieneCertNumber);
      setHygieneCertExpiry(account.vendorProfile.hygieneCertExpiry);
      setPriceParityDeclared(account.vendorProfile.priceParityDeclared);
      setShopLocation({
        address: account.vendorProfile.shopAddress,
        placeId: account.vendorProfile.shopPlaceId,
        lat: account.vendorProfile.shopLat,
        lng: account.vendorProfile.shopLng,
      });
    }
  }, [account]);

  useEffect(() => {
    setMenuMode(getVendorMenuMode(selectedVendorId));
  }, [selectedVendorId]);

  const { data: userOrders } = useQuery({
    queryKey: ["orders", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const result = await supabase
        .from("preview_orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (result.error) throw result.error;
      return result.data;
    },
  });

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const vendor = catalog.vendors.find((v) => v.id === selectedVendorId) ?? catalog.vendors[0];
  const vendorItems = catalog.items.filter((item) => item.vendor_id === selectedVendorId);
  const vendorMomo = getVendorMomoNumber(selectedVendorId);

  const liveOrders: BatchOrder[] = (userOrders ?? [])
    .filter((o) => o.vendor_id === selectedVendorId)
    .map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      vendorId: o.vendor_id,
      customerLabel: "Your preview order",
      items: Array.isArray(o.items) ? (o.items as unknown as BatchOrder["items"]) : [],
      foodTotalPesewas: o.food_total_pesewas,
      paymentMode: o.payment_mode === "cash" ? "cash" : "momo",
      momoConfirmed: o.payment_mode === "cash" || Boolean(confirmedMomoIds[o.id]),
      notes: o.notes,
      status: statusOverrides[o.id] ?? (o.payment_mode === "momo" ? "awaiting_payment" : "placed"),
      source: "live_preview",
    }));

  const sampleOrders = INITIAL_SAMPLE_ORDERS.filter((o) => o.vendorId === selectedVendorId).map(
    (o) => ({
      ...o,
      momoConfirmed: o.momoConfirmed || Boolean(confirmedMomoIds[o.id]),
      status: statusOverrides[o.id] ?? o.status,
    }),
  );

  const batchOrders = [...liveOrders, ...sampleOrders];
  const activeBatchOrders = batchOrders.filter((o) => o.status !== "rejected");

  const prepCounts = new Map<string, { name: string; quantity: number }>();
  for (const order of activeBatchOrders) {
    for (const item of order.items) {
      const existing = prepCounts.get(item.id);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        prepCounts.set(item.id, { name: item.name, quantity: item.quantity });
      }
    }
  }

  const rateBps = vendor?.commission_bps ?? 1000;
  const weeklyOrdersCount = activeBatchOrders.length + 12;
  const batchFoodPesewas = activeBatchOrders.reduce((s, o) => s + o.foodTotalPesewas, 0);
  const priorWeekSampleFoodPesewas = 48000;
  const weeklyFoodPesewas = batchFoodPesewas + priorWeekSampleFoodPesewas;
  const weeklyCommissionPesewas = commission(weeklyFoodPesewas, rateBps);

  const updateOrderStatus = (orderId: string, next: VendorOrderStatus, label: string) => {
    setStatusOverrides((prev) => ({ ...prev, [orderId]: next }));
    toast.success(label);
  };

  const confirmMomo = (order: BatchOrder) => {
    setConfirmedMomoIds((prev) => ({ ...prev, [order.id]: true }));
    setStatusOverrides((prev) => ({ ...prev, [order.id]: "accepted" }));
    toast.success(`MoMo confirmed for ${order.orderNumber} — moved to Accepted.`);
  };

  const toggleItemAvailability = async (itemId: string, nextAvailable: boolean, name: string) => {
    const res = await supabase
      .from("menu_items")
      .update({ available: nextAvailable })
      .eq("id", itemId);
    if (res.error) {
      toast.error(res.error.message);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
    toast.success(`${name} is now ${nextAvailable ? "Available" : "Sold out"} to customers.`);
  };

  const updateItemPrice = async (itemId: string, oldPricePesewas: number, name: string) => {
    const raw = (priceDrafts[itemId] ?? "").trim();
    const parsedCedis = Number(raw);
    if (!Number.isFinite(parsedCedis) || parsedCedis <= 0) {
      toast.error("Enter a valid shop price in cedis.");
      return;
    }
    const nextPesewas = Math.round(parsedCedis * 100);
    const res = await supabase
      .from("menu_items")
      .update({ price_pesewas: nextPesewas })
      .eq("id", itemId);
    if (res.error) {
      toast.error(res.error.message);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
    if (isPriceParityWarning(oldPricePesewas, nextPesewas)) {
      toast.warning(
        `Price updated to ${money(nextPesewas)} (>10% weekly jump). Parity warning sent to coordinator.`,
      );
    } else {
      toast.success(`${name} price updated to ${money(nextPesewas)}.`);
    }
  };

  const handleSaveVendorShop = async () => {
    if (!account) {
      openAuthForRole("vendor");
      return;
    }
    if (password && password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    if (!account.passwordSet && password.length < 8) {
      toast.error("Set a password of at least 8 characters to finish temporary access.");
      return;
    }
    if (!shopName.trim()) {
      toast.error("Enter your shop or kitchen name.");
      return;
    }
    if (shopLocation.lat === null || shopLocation.lng === null) {
      toast.error("Pin your shop location on Google Maps.");
      return;
    }

    setSavingShop(true);
    try {
      const res = await saveAccountOnboardingFn({
        data: {
          fullName: account.fullNameLocked ? undefined : fullName,
          phone,
          email,
          newPassword: password || undefined,
          vendorProfile: {
            shopName: shopName.trim(),
            shopDescription: shopDescription.trim(),
            cuisine: cuisine.trim(),
            momoNumber: momoNumber.trim(),
            momoAccountName: momoAccountName.trim(),
            menuMode: shopMenuMode,
            dailyCapacity: Number(dailyCapacity) || 40,
            openingHours: openingHours.trim(),
            ghanaCardId: ghanaCardId.trim(),
            hygieneCertNumber: hygieneCertNumber.trim(),
            hygieneCertExpiry,
            shopAddress: shopLocation.address,
            shopPlaceId: shopLocation.placeId,
            shopLat: shopLocation.lat,
            shopLng: shopLocation.lng,
            priceParityDeclared,
          },
        },
      });
      if (res.account) {
        updateAccountProfile(res.account);
      }
      setPassword("");
      setConfirmPassword("");
      toast.success("Vendor shop profile, password, and map location saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save vendor profile.");
    } finally {
      setSavingShop(false);
    }
  };

  return (
    <div className="simple-page">
      <div className="ops-heading">
        <div>
          <span className="eyebrow">VENDOR KITCHEN PORTAL · PILOT PREVIEW</span>
          <h1>
            {account?.vendorProfile?.shopName || vendor?.name || "Kitchen portal"}
            <span className="heading-dot">.</span>
          </h1>
          <p className="page-intro">
            One lunch batch, clear prep counts, pinned kitchen location, and transparent weekly
            commission.
          </p>
        </div>
        <div className="ops-controls">
          <label className="small muted" htmlFor="vendor-select">
            Kitchen
          </label>
          <select
            id="vendor-select"
            value={selectedVendorId}
            onChange={(e) => setSelectedVendorId(e.target.value)}
            className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground"
          >
            {catalog.vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Menu schedule"
            value={menuMode}
            onChange={(e) => {
              const next = e.target.value === "daily" ? "daily" : "weekly";
              setVendorMenuMode(selectedVendorId, next);
              setMenuMode(next);
              toast.success(
                next === "daily"
                  ? "Customer page now shows “Today's menu” (updated daily)."
                  : "Customer page now shows “On the menu” (weekly menu).",
              );
            }}
            className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground"
          >
            <option value="daily">Daily menu (“Today's menu”)</option>
            <option value="weekly">Weekly menu (“On the menu”)</option>
          </select>
        </div>
      </div>

      {!user && !account && (
        <div className="portal-auth-banner">
          <div>
            <strong>Vendor sign-in required for live orders &amp; shop setup</strong>
            <p>
              Sign in with your full name and phone number to register your kitchen, pin your shop
              on Google Maps, and confirm MoMo payments.
            </p>
          </div>
          <button
            type="button"
            className="primary-button shrink-0"
            onClick={() => openAuthForRole("vendor")}
          >
            Sign in as Vendor
          </button>
        </div>
      )}

      {isIncompleteVendor && (
        <div className="preview-alert">
          <strong>Temporary vendor access — finish your shop &amp; location setup</strong>
          <p>
            Complete your password, kitchen details, and pin your shop location on Google Maps in
            the Shop profile &amp; location tab below.
          </p>
        </div>
      )}

      <div className="slot-strip">
        <div>
          <span className="soft-icon">
            <CheckCircle2 size={20} />
          </span>
          <span>
            <strong>
              Account status: {statementPaid ? "Active (Next week paid)" : "Active"} ·{" "}
              {SLOT_HANDOVER_LABEL} handover
            </strong>
            <small>
              {PILOT_SITE} · Kitchen MoMo {account?.vendorProfile?.momoNumber || vendorMomo} ·
              Billing closes Friday 17:30 (grace Mon 10:30)
            </small>
          </span>
        </div>
        <span className="cutoff-pill">
          <Clock3 size={14} />
          {countdown.label}
        </span>
      </div>

      <div className="ops-tabs flex-wrap">
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "orders" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("orders")}
        >
          Today’s batch ({batchOrders.length})
        </button>
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "menu" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("menu")}
        >
          Menu &amp; stock ({vendorItems.length})
        </button>
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "statements" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("statements")}
        >
          Weekly commission &amp; payment
        </button>
        <button
          type="button"
          className={`px-3.5 py-2.5 rounded-lg border border-border text-xs font-medium ${
            tab === "profile" ? "bg-primary text-primary-foreground" : "bg-card text-foreground"
          }`}
          onClick={() => setTab("profile")}
        >
          Shop profile &amp; map
        </button>
        <button
          type="button"
          className="outline-button ml-auto"
          onClick={() => setShowTicket(!showTicket)}
        >
          <Printer size={15} />
          {showTicket ? "Hide batch ticket" : "Print batch ticket (A4 / 58mm)"}
        </button>
      </div>

      {showTicket && (
        <div className="checkout-section">
          <div className="section-heading">
            <h2>Printable Batch Ticket · {SLOT_HANDOVER_LABEL}</h2>
            <span className="subtle-tag">A4 &amp; 58MM THERMAL PREVIEW</span>
          </div>
          <p className="small muted">
            Drop point: {PILOT_SITE} · Cut-off: {SLOT_CUTOFF_LABEL}
          </p>
          <table className="ops-table mt-4">
            <thead>
              <tr>
                <th>Order</th>
                <th>Dishes</th>
                <th>Notes</th>
                <th>Payment</th>
              </tr>
            </thead>
            <tbody>
              {activeBatchOrders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <strong>{o.orderNumber}</strong>
                  </td>
                  <td>{o.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</td>
                  <td>{o.notes || "—"}</td>
                  <td>{o.paymentMode === "momo" ? "MoMo to vendor" : "Cash via courier"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "profile" ? (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <Store size={18} className="inline mr-2 text-primary" />
              Vendor onboarding, shop details &amp; Google Maps pin
            </h2>
            <span className="subtle-tag">
              {account?.profileCompleted ? "ACTIVE KITCHEN" : "ONBOARDING SETUP"}
            </span>
          </div>
          {!account ? (
            <div className="portal-auth-banner mb-0">
              <div>
                <strong>Sign in as a Vendor to save your shop profile</strong>
                <p>
                  Verify your full name and phone number via SMS or Google to configure your shop
                  details and location pin.
                </p>
              </div>
              <button
                type="button"
                className="primary-button shrink-0"
                onClick={() => openAuthForRole("vendor")}
              >
                Sign in as Vendor
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <IdentityFields
                fullName={fullName}
                onFullNameChange={setFullName}
                fullNameLocked={account.fullNameLocked}
                phone={phone}
                onPhoneChange={setPhone}
                email={email}
                onEmailChange={setEmail}
                password={password}
                onPasswordChange={setPassword}
                confirmPassword={confirmPassword}
                onConfirmPasswordChange={setConfirmPassword}
                passwordAlreadySet={account.passwordSet}
              />

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="auth-phone-label" htmlFor="vendor-shop-name">
                    Shop / Kitchen name
                  </label>
                  <input
                    id="vendor-shop-name"
                    className="auth-text-input mt-1.5"
                    placeholder="e.g. Auntie Efua’s Kitchen"
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="vendor-cuisine">
                    Cuisine &amp; specialty
                  </label>
                  <input
                    id="vendor-cuisine"
                    className="auth-text-input mt-1.5"
                    placeholder="e.g. Jollof, Waakye, Banku & Tilapia"
                    value={cuisine}
                    onChange={(e) => setCuisine(e.target.value)}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="auth-phone-label" htmlFor="vendor-description">
                    Kitchen description
                  </label>
                  <textarea
                    id="vendor-description"
                    className="mt-1.5"
                    placeholder="Short description shown to customers before lunch..."
                    value={shopDescription}
                    onChange={(e) => setShopDescription(e.target.value)}
                  />
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="vendor-momo">
                    Vendor MoMo number
                  </label>
                  <input
                    id="vendor-momo"
                    className="auth-text-input mt-1.5"
                    placeholder="024 000 0000"
                    value={momoNumber}
                    onChange={(e) => setMomoNumber(e.target.value)}
                  />
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="vendor-momo-name">
                    MoMo registered account name
                  </label>
                  <input
                    id="vendor-momo-name"
                    className="auth-text-input mt-1.5"
                    placeholder="Exact name shown on MoMo prompt"
                    value={momoAccountName}
                    onChange={(e) => setMomoAccountName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="vendor-menu-mode">
                    Menu mode
                  </label>
                  <select
                    id="vendor-menu-mode"
                    value={shopMenuMode}
                    onChange={(e) =>
                      setShopMenuMode(e.target.value === "weekly" ? "weekly" : "daily")
                    }
                  >
                    <option value="daily">Daily menu (“Today's menu”)</option>
                    <option value="weekly">Weekly menu (“On the menu”)</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="auth-phone-label" htmlFor="vendor-capacity">
                      Daily plate capacity
                    </label>
                    <input
                      id="vendor-capacity"
                      className="auth-text-input mt-1.5"
                      type="number"
                      min={5}
                      value={dailyCapacity}
                      onChange={(e) => setDailyCapacity(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="auth-phone-label" htmlFor="vendor-hours">
                      Kitchen hours
                    </label>
                    <input
                      id="vendor-hours"
                      className="auth-text-input mt-1.5"
                      placeholder="08:00 – 15:00"
                      value={openingHours}
                      onChange={(e) => setOpeningHours(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="vendor-ghana-card">
                    Owner Ghana Card / National ID
                  </label>
                  <input
                    id="vendor-ghana-card"
                    className="auth-text-input mt-1.5"
                    placeholder="GHA-XXXXXXXXX-X"
                    value={ghanaCardId}
                    onChange={(e) => setGhanaCardId(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="auth-phone-label" htmlFor="vendor-hygiene-no">
                      Hygiene / FDA cert #
                    </label>
                    <input
                      id="vendor-hygiene-no"
                      className="auth-text-input mt-1.5"
                      placeholder="Certificate number"
                      value={hygieneCertNumber}
                      onChange={(e) => setHygieneCertNumber(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="auth-phone-label" htmlFor="vendor-hygiene-exp">
                      Hygiene cert expiry
                    </label>
                    <input
                      id="vendor-hygiene-exp"
                      className="auth-text-input mt-1.5"
                      type="date"
                      value={hygieneCertExpiry}
                      onChange={(e) => setHygieneCertExpiry(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <span className="auth-phone-label block">
                  Pin your shop pickup location on Google Maps
                </span>
                <p className="small muted">
                  Search for your kitchen street/landmark, drag the pin, or click the map so
                  couriers know exactly where to pick up lunch batches.
                </p>
                <VendorLocationPicker value={shopLocation} onChange={setShopLocation} />
              </div>

              <label className="consent-line">
                <input
                  type="checkbox"
                  checked={priceParityDeclared}
                  onChange={(e) => setPriceParityDeclared(e.target.checked)}
                />
                I declare Chopify prices match my walk-in shop and public menu.
              </label>

              <div className="ops-actions">
                <button
                  type="button"
                  className="primary-button"
                  disabled={savingShop}
                  onClick={handleSaveVendorShop}
                >
                  {savingShop ? "Saving shop profile..." : "Save shop profile & location"}
                </button>
              </div>
            </div>
          )}
        </section>
      ) : tab === "orders" ? (
        <>
          <div className="metric-grid">
            <div className="metric-card">
              <span>Batch orders ({SLOT_HANDOVER_LABEL})</span>
              <b>{activeBatchOrders.length}</b>
              <p>
                Cook to {SLOT_CUTOFF_LABEL} cut-off · {PILOT_SITE}
              </p>
            </div>
            <div className="metric-card">
              <span>Item prep count</span>
              <b>{[...prepCounts.values()].reduce((s, x) => s + x.quantity, 0)} plates</b>
              <p>
                {[...prepCounts.values()].map((p) => `${p.quantity}× ${p.name}`).join(" · ") ||
                  "No active plates"}
              </p>
            </div>
            <div className="metric-card">
              <span>Batch food value</span>
              <b>{money(batchFoodPesewas)}</b>
              <p>Shop price total · {rateBps / 100}% commission applies on delivered orders</p>
            </div>
          </div>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <ChefHat size={18} className="inline mr-2 text-primary" />
                Item prep summary
              </h2>
              <span className="subtle-tag">SINGLE BATCH PREP</span>
            </div>
            {prepCounts.size === 0 ? (
              <p className="muted small">No active dishes in this batch yet.</p>
            ) : (
              <table className="ops-table">
                <thead>
                  <tr>
                    <th>Dish</th>
                    <th>Quantity to prepare</th>
                  </tr>
                </thead>
                <tbody>
                  {[...prepCounts.entries()].map(([id, entry]) => (
                    <tr key={id}>
                      <td>{entry.name}</td>
                      <td>
                        <strong>{entry.quantity}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <h2 className="mt-8 mb-3">Incoming lunch batch orders</h2>
          {batchOrders.map((order) => (
            <article className="ops-order" key={order.id}>
              <div className="section-heading">
                <div>
                  <h3>
                    {order.orderNumber} · {order.customerLabel}
                  </h3>
                  <p>
                    {order.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")} · Food{" "}
                    <strong>{money(order.foodTotalPesewas)}</strong>
                  </p>
                </div>
                <span className="status-pill">
                  {order.status === "awaiting_payment" && <AlertCircle size={13} />}
                  {order.status === "ready" && <CheckCircle2 size={13} />}
                  {order.status.replace("_", " ").toUpperCase()}
                </span>
              </div>

              {order.notes && <p>Kitchen note: “{order.notes}”</p>}

              <p className="small">
                {order.paymentMode === "momo" ? (
                  <>
                    <Smartphone size={14} className="inline mr-1" />
                    Direct MoMo to vendor (reference: <strong>{order.orderNumber}</strong>){" "}
                    {order.momoConfirmed ? "· Payment confirmed" : "· Awaiting confirmation"}
                  </>
                ) : (
                  <>
                    <Banknote size={14} className="inline mr-1" />
                    Cash on delivery · Courier collects {money(order.foodTotalPesewas)} food +
                    GH¢4.00 fee and settles with you after the run.
                  </>
                )}
              </p>

              <div className="ops-actions">
                {order.paymentMode === "momo" &&
                  !order.momoConfirmed &&
                  order.status !== "rejected" && (
                    <button className="primary-button" onClick={() => confirmMomo(order)}>
                      Confirm MoMo received
                    </button>
                  )}
                {(order.status === "placed" || order.status === "awaiting_payment") && (
                  <>
                    <button
                      className="primary-button"
                      onClick={() =>
                        updateOrderStatus(order.id, "accepted", `${order.orderNumber} accepted`)
                      }
                    >
                      Accept order
                    </button>
                    <button
                      className="outline-button"
                      onClick={() =>
                        updateOrderStatus(order.id, "rejected", `${order.orderNumber} rejected`)
                      }
                    >
                      Reject
                    </button>
                  </>
                )}
                {order.status === "accepted" && (
                  <button
                    className="primary-button"
                    onClick={() =>
                      updateOrderStatus(order.id, "preparing", `${order.orderNumber} cooking`)
                    }
                  >
                    Mark preparing
                  </button>
                )}
                {order.status === "preparing" && (
                  <button
                    className="primary-button"
                    onClick={() =>
                      updateOrderStatus(order.id, "ready", `${order.orderNumber} ready for courier`)
                    }
                  >
                    Mark ready for pickup
                  </button>
                )}
                {order.status === "ready" && (
                  <span className="small muted">Ready for 12:15 PM courier pickup</span>
                )}
              </div>
            </article>
          ))}
        </>
      ) : tab === "menu" ? (
        <section className="checkout-section">
          <div className="section-heading">
            <h2>
              <UtensilsCrossed size={18} className="inline mr-2 text-primary" />
              Live menu availability &amp; shop price parity
            </h2>
            <span className="subtle-tag">
              {menuMode === "daily" ? "DAILY MENU · TODAY'S MENU" : "WEEKLY MENU · ON THE MENU"}
            </span>
          </div>
          <p className="small muted mb-4">
            Toggle items sold out to remove them from customer ordering right away. Price increases
            above 10% in a week raise a coordinator parity warning.
          </p>
          <div className="checkout-section">
            <h3>Add a dish</h3>
            <div className="ops-form">
              <input
                value={newItemName}
                onChange={(event) => setNewItemName(event.target.value)}
                placeholder="Dish name"
                aria-label="New dish name"
              />
              <input
                value={newItemPrice}
                onChange={(event) => setNewItemPrice(event.target.value)}
                placeholder="Price in GH¢"
                inputMode="decimal"
                aria-label="New dish price"
              />
              <input type="file" accept="image/*" aria-label="Dish photo" />
              <button
                type="button"
                className="primary-button"
                onClick={async () => {
                  const price = Math.round(Number(newItemPrice) * 100);
                  if (!newItemName.trim() || price <= 0) {
                    toast.error("Enter a dish name and valid price.");
                    return;
                  }
                  const id = `${selectedVendorId}-${newItemName
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "")}-${Date.now()}`;
                  const { error } = await supabase.from("menu_items").insert({
                    id,
                    vendor_id: selectedVendorId,
                    name: newItemName.trim(),
                    description: "Vendor-created dish",
                    price_pesewas: price,
                    category: "Local dishes",
                    image_key: "jollof",
                    available: true,
                  });
                  if (error) toast.error(error.message);
                  else {
                    setNewItemName("");
                    setNewItemPrice("");
                    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
                    toast.success("Dish added to the menu.");
                  }
                }}
              >
                Add item
              </button>
            </div>
          </div>
          {vendorItems.map((item) => {
            const draftValue = priceDrafts[item.id] ?? (item.price_pesewas / 100).toFixed(2);
            const draftPesewas = Math.round(Number(draftValue || 0) * 100);
            const willWarnParity =
              Number.isFinite(draftPesewas) &&
              isPriceParityWarning(item.price_pesewas, draftPesewas);

            return (
              <article className="ops-order" key={item.id}>
                <div className="section-heading">
                  <div>
                    <h3>{item.name}</h3>
                    <p>
                      Current shop price: <strong>{money(item.price_pesewas)}</strong> ·{" "}
                      {item.available ? "Visible to customers" : "Hidden (Sold out)"}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={item.available ? "outline-button" : "primary-button"}
                    onClick={() => toggleItemAvailability(item.id, !item.available, item.name)}
                  >
                    {item.available ? "Mark Sold out" : "Mark Available"}
                  </button>
                </div>
                <div className="ops-form">
                  <input
                    type="number"
                    step="0.50"
                    min="1"
                    aria-label={`Price in cedis for ${item.name}`}
                    value={draftValue}
                    onChange={(e) =>
                      setPriceDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                  />
                  <button
                    type="button"
                    className="outline-button shrink-0"
                    onClick={() => updateItemPrice(item.id, item.price_pesewas, item.name)}
                  >
                    Update shop price (GH¢)
                  </button>
                </div>
                <div className="ops-form">
                  <input
                    type="number"
                    min="0"
                    value={slotCapacity[item.id] ?? item.stock_limit ?? ""}
                    onChange={(event) =>
                      setSlotCapacity((prev) => ({
                        ...prev,
                        [item.id]: Number(event.target.value),
                      }))
                    }
                    aria-label={`Daily slot capacity for ${item.name}`}
                  />
                  <button
                    type="button"
                    className="outline-button"
                    onClick={async () => {
                      const stockLimit = slotCapacity[item.id];
                      if (stockLimit === undefined) return;
                      const { error } = await supabase
                        .from("menu_items")
                        .update({ stock_limit: stockLimit })
                        .eq("id", item.id);
                      if (error) toast.error(error.message);
                      else toast.success(`Daily slot capacity set to ${stockLimit}.`);
                    }}
                  >
                    Save daily slot capacity
                  </button>
                </div>
                {willWarnParity && (
                  <p className="small text-destructive mt-2">
                    Heads up: increasing by more than 10% flags a coordinator price-parity review.
                  </p>
                )}
              </article>
            );
          })}
        </section>
      ) : (
        <>
          <div className="metric-grid">
            <div className="metric-card">
              <span>This week’s orders</span>
              <b>{weeklyOrdersCount}</b>
              <p>Monday 00:00 to Friday 17:00 billing window</p>
            </div>
            <div className="metric-card">
              <span>Food value subtotal</span>
              <b>{money(weeklyFoodPesewas)}</b>
              <p>Commission applies to food subtotal only (never delivery fees)</p>
            </div>
            <div className="metric-card">
              <span>Commission accrued ({rateBps / 100}%)</span>
              <b>{money(weeklyCommissionPesewas)}</b>
              <p>Statement issues Friday 17:30 · Due Monday 10:00</p>
            </div>
          </div>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <ReceiptText size={18} className="inline mr-2 text-primary" />
                Weekly commission statement
              </h2>
              <span className="status-pill">
                {statementPaid ? "PAID · ACTIVE" : "PREVIEW STATEMENT"}
              </span>
            </div>
            <table className="ops-table">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Delivered orders</th>
                  <th>Food value</th>
                  <th>Rate</th>
                  <th>Commission due</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Current week (Mon–Fri 17:00)</td>
                  <td>{weeklyOrdersCount}</td>
                  <td>{money(weeklyFoodPesewas)}</td>
                  <td>{rateBps / 100}%</td>
                  <td>
                    <strong>{money(weeklyCommissionPesewas)}</strong>
                  </td>
                  <td>{statementPaid ? "Paid" : "Accruing (closes Fri 17:30)"}</td>
                </tr>
                <tr>
                  <td>Prior week</td>
                  <td>18</td>
                  <td>{money(64000)}</td>
                  <td>{rateBps / 100}%</td>
                  <td>{money(commission(64000, rateBps))}</td>
                  <td>Paid</td>
                </tr>
              </tbody>
            </table>

            <div className="checkout-info">
              <ShieldCheck size={19} />
              <span>
                <strong>Payment instructions:</strong> Statements are issued Friday at 17:30 via SMS
                and in this portal. Pay {money(weeklyCommissionPesewas)} by MoMo through{" "}
                {BRAND_NAME}’s payment option before Monday 10:00 (grace period until Monday 10:30)
                to stay open for the next week. Unpaid accounts pause automatically after 10:30 and
                reopen within 1 minute of payment confirmation. You may dispute any line within 48
                hours of issue.
              </span>
            </div>

            <div className="ops-actions">
              <button
                className="primary-button"
                disabled={statementPaid}
                onClick={() => {
                  setStatementPaid(true);
                  toast.success(
                    `Preview payment of ${money(weeklyCommissionPesewas)} recorded. Kitchen stays Active.`,
                  );
                }}
              >
                {statementPaid
                  ? "Weekly statement paid"
                  : `Preview pay ${money(weeklyCommissionPesewas)} by MoMo`}
              </button>
              <button
                className="outline-button"
                onClick={() =>
                  toast.info(
                    "Disputes can be flagged within 48 hours of statement issue; coordinator decides within 2 working days.",
                  )
                }
              >
                Dispute a line (48h window)
              </button>
            </div>
          </section>
        </>
      )}

      <div className="preview-alert">
        <strong>Pilot preview screen.</strong>
        <p>
          Sample batch orders and statements are shown alongside any preview orders you saved in
          checkout. No live kitchen or MoMo prompt is triggered.
        </p>
      </div>
    </div>
  );
}

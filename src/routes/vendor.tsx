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
  Bike,
  Phone,
  PauseCircle,
  PlayCircle,
  Search,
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
import {
  createVendorMenuItemFn,
  getVendorPortalDataFn,
  toggleVendorOwnOpenStatusFn,
  updateVendorConnectedOrderFn,
  updateVendorMenuItemFn,
} from "@/lib/ops.functions";
import type { ConnectedOrderStatus } from "@/lib/ops-types";
import { toast } from "sonner";
import { DashboardHero, DashboardMetric } from "@/components/chopgate/dashboard";

type VendorOrderStatus =
  "awaiting_payment" | "placed" | "accepted" | "preparing" | "ready" | "rejected";

type BatchOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  customerLabel: string;
  dropPoint?: string;
  assignedCourierName?: string | null;
  assignedCourierPhone?: string | null;
  items: { id: string; name: string; quantity: number; price_pesewas: number }[];
  foodTotalPesewas: number;
  paymentMode: "momo" | "cash";
  momoConfirmed: boolean;
  vendorCashSettled?: boolean;
  notes: string;
  status: VendorOrderStatus;
  source: "connected" | "live_preview" | "sample";
};

const INITIAL_SAMPLE_ORDERS: BatchOrder[] = [
  {
    id: "sample-1042",
    orderNumber: "CH-1042",
    vendorId: "efua",
    customerLabel: "Ama · Committee Clerk",
    dropPoint: PILOT_SITE,
    items: [
      { id: "jollof", name: "Jollof & grilled chicken", quantity: 2, price_pesewas: 4000 },
      { id: "plantain", name: "Jollof & plantain", quantity: 1, price_pesewas: 3000 },
    ],
    foodTotalPesewas: 11000,
    paymentMode: "momo",
    momoConfirmed: false,
    vendorCashSettled: true,
    notes: "Less pepper on one jollof please.",
    status: "awaiting_payment",
    source: "sample",
  },
  {
    id: "sample-1043",
    orderNumber: "CH-1043",
    vendorId: "efua",
    customerLabel: "Kofi · MP Aide",
    dropPoint: PILOT_SITE,
    items: [{ id: "jollof", name: "Jollof & grilled chicken", quantity: 1, price_pesewas: 4000 }],
    foodTotalPesewas: 4000,
    paymentMode: "momo",
    momoConfirmed: true,
    vendorCashSettled: true,
    notes: "",
    status: "accepted",
    source: "sample",
  },
  {
    id: "sample-1044",
    orderNumber: "CH-1044",
    vendorId: "waakye",
    customerLabel: "Esi · Hansard",
    dropPoint: "Office · Job 600, 4th Floor, Room 412",
    items: [
      { id: "waakye-special", name: "Waakye special", quantity: 2, price_pesewas: 3500 },
      { id: "waakye-egg", name: "Waakye & egg", quantity: 1, price_pesewas: 2500 },
    ],
    foodTotalPesewas: 9500,
    paymentMode: "cash",
    momoConfirmed: true,
    vendorCashSettled: false,
    notes: "Extra shito on the side.",
    status: "preparing",
    source: "sample",
  },
  {
    id: "sample-1045",
    orderNumber: "CH-1045",
    vendorId: "mama",
    customerLabel: "Kwame · Research",
    dropPoint: PILOT_SITE,
    items: [{ id: "fufu", name: "Fufu & light soup", quantity: 2, price_pesewas: 4500 }],
    foodTotalPesewas: 9000,
    paymentMode: "momo",
    momoConfirmed: true,
    vendorCashSettled: true,
    notes: "",
    status: "ready",
    source: "sample",
  },
  {
    id: "sample-1046",
    orderNumber: "CH-1046",
    vendorId: "grill",
    customerLabel: "Abena · Legal",
    dropPoint: PILOT_SITE,
    items: [{ id: "banku", name: "Banku & grilled tilapia", quantity: 1, price_pesewas: 5500 }],
    foodTotalPesewas: 5500,
    paymentMode: "cash",
    momoConfirmed: true,
    vendorCashSettled: false,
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
  const {
    user,
    account,
    openAuthForRole,
    updateAccountProfile,
    vendorTab: tab,
    setVendorTab: setTab,
  } = useChopGate();
  const [selectedVendorId, setSelectedVendorId] = useState(() =>
    account?.role === "vendor" ? account.id : (catalog.vendors[0]?.id ?? "efua"),
  );
  const [vendorManuallyChosen, setVendorManuallyChosen] = useState(false);
  const isIncompleteVendor = account?.role === "vendor" && !account.profileCompleted;
  const [showTicket, setShowTicket] = useState(false);
  const [countdown, setCountdown] = useState(() => getCutOffCountdown());
  const [statusOverrides, setStatusOverrides] = useState<Record<string, VendorOrderStatus>>({});
  const [confirmedMomoIds, setConfirmedMomoIds] = useState<Record<string, boolean>>({});
  const [settledCashIds, setSettledCashIds] = useState<Record<string, boolean>>({});
  const [orderFilter, setOrderFilter] = useState<"all" | "action" | "cooking" | "ready">("all");
  const [orderQuery, setOrderQuery] = useState("");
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
  }, [account, setTab]);

  useEffect(() => {
    if (
      account?.role === "vendor" &&
      !vendorManuallyChosen &&
      catalog.vendors.some((v) => v.id === account.id)
    ) {
      setSelectedVendorId(account.id);
    }
  }, [account, catalog.vendors, vendorManuallyChosen]);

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

  const { data: vendorPortalData } = useQuery({
    queryKey: ["vendor-portal-data", account?.id ?? "guest"],
    enabled: account?.role === "vendor",
    queryFn: () => getVendorPortalDataFn(),
    refetchInterval: 10_000,
  });

  useEffect(() => {
    const timer = setInterval(() => setCountdown(getCutOffCountdown()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const vendor = catalog.vendors.find((v) => v.id === selectedVendorId) ?? catalog.vendors[0];
  const mergedVendorRecord = vendorPortalData?.vendors.find((v) => v.id === selectedVendorId);
  const vendorIsActive = mergedVendorRecord ? mergedVendorRecord.status === "active" : true;
  const vendorSettlement = vendorPortalData?.vendorSettlements[selectedVendorId];
  const vendorItems = catalog.items.filter((item) => item.vendor_id === selectedVendorId);
  const vendorMomo = getVendorMomoNumber(selectedVendorId);

  const connectedVendorOrders: BatchOrder[] = (vendorPortalData?.orders ?? [])
    .filter((o) => o.vendorId === selectedVendorId)
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      vendorId: o.vendorId,
      customerLabel: `${o.customerName}${o.deliveryContactPhone ? ` · ${o.deliveryContactPhone}` : ""}`,
      dropPoint: o.dropPoint,
      assignedCourierName: o.assignedCourierName,
      assignedCourierPhone: o.assignedCourierPhone,
      items: o.items,
      foodTotalPesewas: o.foodTotalPesewas,
      paymentMode: o.paymentMode,
      momoConfirmed: o.momoConfirmed || Boolean(confirmedMomoIds[o.id]),
      vendorCashSettled: o.vendorCashSettled || Boolean(settledCashIds[o.id]),
      notes: o.notes,
      status:
        statusOverrides[o.id] ??
        (o.status === "placed" ||
        o.status === "awaiting_payment" ||
        o.status === "accepted" ||
        o.status === "preparing" ||
        o.status === "ready"
          ? o.status
          : o.status === "cancelled"
            ? "rejected"
            : "ready"),
      source: "connected",
    }));

  const liveOrders: BatchOrder[] = (userOrders ?? [])
    .filter(
      (o) =>
        o.vendor_id === selectedVendorId &&
        !connectedVendorOrders.some((co) => co.orderNumber === o.order_number),
    )
    .map((o) => ({
      id: o.id,
      orderNumber: o.order_number,
      vendorId: o.vendor_id,
      customerLabel: "Your preview order",
      dropPoint: o.drop_point,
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
      vendorCashSettled: o.vendorCashSettled || Boolean(settledCashIds[o.id]),
      status: statusOverrides[o.id] ?? o.status,
    }),
  );

  const batchOrders = [...connectedVendorOrders, ...liveOrders, ...sampleOrders];
  const activeBatchOrders = batchOrders.filter((o) => o.status !== "rejected");

  const filteredBatchOrders = batchOrders.filter((o) => {
    const matchesSearch =
      !orderQuery ||
      `${o.orderNumber} ${o.customerLabel} ${o.dropPoint ?? ""}`
        .toLowerCase()
        .includes(orderQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (orderFilter === "action") {
      return o.status === "placed" || o.status === "awaiting_payment";
    }
    if (orderFilter === "cooking") {
      return o.status === "accepted" || o.status === "preparing";
    }
    if (orderFilter === "ready") {
      return o.status === "ready";
    }
    return true;
  });

  const prepCounts = new Map<string, { name: string; quantity: number }>();
  const dropCounts = new Map<string, number>();
  for (const order of activeBatchOrders) {
    const dropKey = order.dropPoint || PILOT_SITE;
    dropCounts.set(dropKey, (dropCounts.get(dropKey) ?? 0) + 1);
    for (const item of order.items) {
      const existing = prepCounts.get(item.id);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        prepCounts.set(item.id, { name: item.name, quantity: item.quantity });
      }
    }
  }

  const rateBps = mergedVendorRecord?.commissionBps ?? vendor?.commission_bps ?? 1000;
  const weeklyOrdersCount = activeBatchOrders.length + 12;
  const batchFoodPesewas = activeBatchOrders.reduce((s, o) => s + o.foodTotalPesewas, 0);
  const priorWeekSampleFoodPesewas = 48000;
  const weeklyFoodPesewas = batchFoodPesewas + priorWeekSampleFoodPesewas;
  const weeklyCommissionPesewas = commission(weeklyFoodPesewas, rateBps);
  const isPaidStatement = statementPaid || vendorSettlement?.status === "paid";

  const updateOrderStatus = async (order: BatchOrder, next: VendorOrderStatus, label: string) => {
    setStatusOverrides((prev) => ({ ...prev, [order.id]: next }));
    if (order.source === "connected") {
      try {
        const mappedStatus: ConnectedOrderStatus = next === "rejected" ? "cancelled" : next;
        await updateVendorConnectedOrderFn({
          data: { orderId: order.id, status: mappedStatus },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
          queryClient.invalidateQueries({ queryKey: ["courier-portal-data"] }),
        ]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not sync kitchen status.");
        return;
      }
    }
    toast.success(label);
  };

  const confirmMomo = async (order: BatchOrder) => {
    setConfirmedMomoIds((prev) => ({ ...prev, [order.id]: true }));
    setStatusOverrides((prev) => ({ ...prev, [order.id]: "accepted" }));
    if (order.source === "connected") {
      try {
        await updateVendorConnectedOrderFn({
          data: { orderId: order.id, status: "accepted", momoConfirmed: true },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        ]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not sync MoMo confirmation.");
        return;
      }
    }
    toast.success(`MoMo confirmed for ${order.orderNumber} — moved to Accepted.`);
  };

  const confirmCourierCashSettled = async (order: BatchOrder) => {
    setSettledCashIds((prev) => ({ ...prev, [order.id]: true }));
    if (order.source === "connected") {
      try {
        await updateVendorConnectedOrderFn({
          data: { orderId: order.id, vendorCashSettled: true },
        });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
          queryClient.invalidateQueries({ queryKey: ["admin-dashboard-data"] }),
        ]);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not confirm cash settlement.");
        return;
      }
    }
    toast.success(`Food cash settled for ${order.orderNumber}.`);
  };

  const toggleItemAvailability = async (itemId: string, nextAvailable: boolean, name: string) => {
    if (!account) {
      toast.error("Sign in as a Vendor to update menu items.");
      openAuthForRole("vendor", "signin");
      return;
    }
    try {
      await updateVendorMenuItemFn({
        data: { itemId, available: nextAvailable },
      });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(`${name} is now ${nextAvailable ? "Available" : "Sold out"} to customers.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update dish availability.");
    }
  };

  const updateItemPrice = async (itemId: string, oldPricePesewas: number, name: string) => {
    if (!account) {
      toast.error("Sign in as a Vendor to update menu prices.");
      openAuthForRole("vendor", "signin");
      return;
    }
    const raw = (priceDrafts[itemId] ?? "").trim();
    const parsedCedis = Number(raw);
    if (!Number.isFinite(parsedCedis) || parsedCedis <= 0) {
      toast.error("Enter a valid shop price in cedis.");
      return;
    }
    const nextPesewas = Math.round(parsedCedis * 100);
    try {
      await updateVendorMenuItemFn({
        data: { itemId, pricePesewas: nextPesewas },
      });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      if (isPriceParityWarning(oldPricePesewas, nextPesewas)) {
        toast.warning(
          `Price updated to ${money(nextPesewas)} (>10% weekly jump). Parity warning sent to coordinator.`,
        );
      } else {
        toast.success(`${name} price updated to ${money(nextPesewas)}.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update dish price.");
    }
  };

  const handleSaveVendorShop = async () => {
    if (!account) {
      openAuthForRole("vendor", "signin");
      return;
    }
    if (!email.trim()) {
      toast.error("Enter your email address to activate permanent access and confirmation email.");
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
          email: email.trim(),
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
        setSelectedVendorId(res.account.id);
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
        queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
      ]);
      setPassword("");
      setConfirmPassword("");
      if (res.welcomeEmail?.sent) {
        toast.success(`Vendor shop saved & confirmation email sent to ${res.welcomeEmail.to}.`);
      } else if (res.welcomeEmail?.attempted && !res.welcomeEmail.sent) {
        toast.warning(res.welcomeEmail.message);
      } else {
        toast.success("Vendor shop profile, email, password, and map location saved.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save vendor profile.");
    } finally {
      setSavingShop(false);
    }
  };

  return (
    <div className="simple-page dashboard-page dashboard-vendor">
      <DashboardHero
        tone="vendor"
        icon={Store}
        eyebrow="VENDOR WORKSPACE · TODAY'S LUNCH BATCH"
        title={account?.vendorProfile?.shopName || vendor?.name || "Kitchen portal"}
        description="Your prep counts, drop-bag labels, kitchen status and weekly commission in one clear workspace."
      >
        <div className="ops-controls">
          <label className="small muted" htmlFor="vendor-select">
            Kitchen
          </label>
          <select
            id="vendor-select"
            value={selectedVendorId}
            onChange={(e) => {
              setVendorManuallyChosen(true);
              setSelectedVendorId(e.target.value);
            }}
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
          {account?.role === "vendor" && (
            <button
              type="button"
              className={vendorIsActive ? "outline-button" : "primary-button"}
              onClick={async () => {
                try {
                  const res = await toggleVendorOwnOpenStatusFn({
                    data: { vendorId: selectedVendorId, active: !vendorIsActive },
                  });
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["vendor-portal-data"] }),
                    queryClient.invalidateQueries({ queryKey: ["public-ops-config"] }),
                  ]);
                  toast.success(
                    res.status === "active"
                      ? "Kitchen is now OPEN to customers."
                      : "Kitchen paused for today's slot.",
                  );
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not toggle kitchen.");
                }
              }}
            >
              {vendorIsActive ? <PauseCircle size={15} /> : <PlayCircle size={15} />}
              {vendorIsActive ? "Pause kitchen" : "Open kitchen"}
            </button>
          )}
        </div>
      </DashboardHero>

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
            the Shop profile &amp; location tab.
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
              Kitchen status: {vendorIsActive ? "Open" : "Paused"} · Billing{" "}
              {isPaidStatement ? "Paid" : vendorSettlement?.status?.toUpperCase() || "Active"} ·{" "}
              {vendorPortalData?.settings.handoverLabel ?? SLOT_HANDOVER_LABEL} handover
            </strong>
            <small>
              Kitchen MoMo {account?.vendorProfile?.momoNumber || vendorMomo} · Billing closes
              Friday 17:30 (grace Mon 10:30)
            </small>
          </span>
        </div>
        <span className="cutoff-pill">
          <Clock3 size={14} />
          {countdown.label}
        </span>
      </div>

      <div className="ops-actions justify-end mb-4">
        <button type="button" className="outline-button" onClick={() => setShowTicket(!showTicket)}>
          <Printer size={15} />
          {showTicket ? "Hide batch ticket" : "Batch ticket (A4 / 58mm)"}
        </button>
        {showTicket && (
          <button type="button" className="primary-button" onClick={() => window.print()}>
            <Printer size={15} />
            Print now
          </button>
        )}
      </div>

      {showTicket && (
        <div className="checkout-section">
          <div className="section-heading">
            <h2>Printable Batch Ticket · {SLOT_HANDOVER_LABEL}</h2>
            <span className="subtle-tag">A4 &amp; 58MM THERMAL READY</span>
          </div>
          <p className="small muted">Cut-off: {SLOT_CUTOFF_LABEL}</p>
          <table className="ops-table mt-4">
            <thead>
              <tr>
                <th>Order</th>
                <th>Dishes</th>
                <th>Destination</th>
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
                  <td>{o.dropPoint || PILOT_SITE}</td>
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
            <DashboardMetric
              icon={ReceiptText}
              label={`Batch orders · ${SLOT_HANDOVER_LABEL}`}
              value={activeBatchOrders.length}
              detail={`Cook to ${SLOT_CUTOFF_LABEL} cut-off`}
            />
            <DashboardMetric
              icon={ChefHat}
              tone="gold"
              label="Plates to prepare"
              value={`${[...prepCounts.values()].reduce((s, x) => s + x.quantity, 0)} plates`}
              detail={
                [...prepCounts.values()].map((p) => `${p.quantity}× ${p.name}`).join(" · ") ||
                "No active plates"
              }
            />
            <DashboardMetric
              icon={Banknote}
              tone="neutral"
              label="Batch food value"
              value={money(batchFoodPesewas)}
              detail={`Shop price total · ${rateBps / 100}% commission on delivered orders`}
            />
          </div>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <ChefHat size={18} className="inline mr-2 text-primary" />
                Item prep &amp; drop-bag labelling summary
              </h2>
              <span className="subtle-tag">SINGLE BATCH PREP</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold mb-2">Dishes to cook</h3>
                {prepCounts.size === 0 ? (
                  <p className="muted small">No active dishes in this batch yet.</p>
                ) : (
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>Dish</th>
                        <th>Qty</th>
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
              </div>
              <div>
                <h3 className="text-xs font-semibold mb-2">Drop points to label bags</h3>
                {dropCounts.size === 0 ? (
                  <p className="muted small">No drop bags yet.</p>
                ) : (
                  <table className="ops-table">
                    <thead>
                      <tr>
                        <th>Handover / Office</th>
                        <th>Orders</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...dropCounts.entries()].map(([drop, count]) => (
                        <tr key={drop}>
                          <td className="text-xs">{drop}</td>
                          <td>
                            <strong>{count}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </section>

          <div className="mt-8 mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2>Incoming lunch batch orders ({filteredBatchOrders.length})</h2>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
              <Search size={14} className="muted" />
              <input
                className="bg-transparent text-xs outline-none"
                placeholder="Search order #, customer, or drop..."
                value={orderQuery}
                onChange={(e) => setOrderQuery(e.target.value)}
              />
            </div>
          </div>

          <div className="category-chips mb-4">
            {[
              { id: "all" as const, label: `All (${batchOrders.length})` },
              {
                id: "action" as const,
                label: `Action needed (${batchOrders.filter((o) => o.status === "placed" || o.status === "awaiting_payment").length})`,
              },
              {
                id: "cooking" as const,
                label: `Cooking (${batchOrders.filter((o) => o.status === "accepted" || o.status === "preparing").length})`,
              },
              {
                id: "ready" as const,
                label: `Ready (${batchOrders.filter((o) => o.status === "ready").length})`,
              },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={orderFilter === chip.id ? "selected" : ""}
                onClick={() => setOrderFilter(chip.id)}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {filteredBatchOrders.map((order) => (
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

              {order.dropPoint && (
                <p className="small muted">Delivery destination: {order.dropPoint}</p>
              )}

              {order.assignedCourierName && (
                <p className="small mt-1 flex items-center gap-2">
                  <Bike size={14} className="text-primary" />
                  <span>
                    Courier: <strong>{order.assignedCourierName}</strong>
                    {order.assignedCourierPhone && (
                      <>
                        {" · "}
                        <a
                          href={`tel:${order.assignedCourierPhone}`}
                          className="inline-flex items-center gap-1 underline"
                        >
                          <Phone size={12} /> {order.assignedCourierPhone}
                        </a>
                      </>
                    )}
                  </span>
                </p>
              )}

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
                    delivery fee
                    {order.vendorCashSettled
                      ? " · Settled with kitchen"
                      : " · Pending courier cash return"}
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
                        void updateOrderStatus(order, "accepted", `${order.orderNumber} accepted`)
                      }
                    >
                      Accept order
                    </button>
                    <button
                      className="outline-button"
                      onClick={() =>
                        void updateOrderStatus(order, "rejected", `${order.orderNumber} rejected`)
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
                      void updateOrderStatus(order, "preparing", `${order.orderNumber} cooking`)
                    }
                  >
                    Mark preparing
                  </button>
                )}
                {order.status === "preparing" && (
                  <button
                    className="primary-button"
                    onClick={() =>
                      void updateOrderStatus(
                        order,
                        "ready",
                        `${order.orderNumber} ready for courier`,
                      )
                    }
                  >
                    Mark ready for pickup
                  </button>
                )}
                {order.paymentMode === "cash" &&
                  !order.vendorCashSettled &&
                  order.status !== "rejected" && (
                    <button
                      type="button"
                      className="outline-button"
                      onClick={() => void confirmCourierCashSettled(order)}
                    >
                      <Banknote size={14} /> Confirm courier settled cash
                    </button>
                  )}
                {order.status === "ready" && (
                  <span className="small muted">Ready for courier pickup</span>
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
                  if (!account) {
                    toast.error("Sign in as a Vendor to add menu items.");
                    openAuthForRole("vendor", "signin");
                    return;
                  }
                  const price = Math.round(Number(newItemPrice) * 100);
                  if (!newItemName.trim() || !Number.isFinite(price) || price <= 0) {
                    toast.error("Enter a dish name and valid price.");
                    return;
                  }
                  try {
                    await createVendorMenuItemFn({
                      data: {
                        vendorId: selectedVendorId,
                        name: newItemName.trim(),
                        pricePesewas: price,
                        description: "Vendor-created dish",
                        category: "Local dishes",
                        imageKey: "jollof",
                      },
                    });
                    setNewItemName("");
                    setNewItemPrice("");
                    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
                    toast.success("Dish added to the menu.");
                  } catch (error) {
                    toast.error(
                      error instanceof Error ? error.message : "Could not add dish to the menu.",
                    );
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
                      if (!account) {
                        toast.error("Sign in as a Vendor to update daily slot capacity.");
                        openAuthForRole("vendor", "signin");
                        return;
                      }
                      const stockLimit = slotCapacity[item.id];
                      if (stockLimit === undefined) return;
                      try {
                        await updateVendorMenuItemFn({
                          data: { itemId: item.id, stockLimit },
                        });
                        await queryClient.invalidateQueries({ queryKey: ["catalog"] });
                        toast.success(`Daily slot capacity set to ${stockLimit}.`);
                      } catch (error) {
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : "Could not save daily slot capacity.",
                        );
                      }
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
              <p>{vendorSettlement?.note || "Statement issues Friday 17:30 · Due Monday 10:00"}</p>
            </div>
          </div>

          <section className="checkout-section">
            <div className="section-heading">
              <h2>
                <ReceiptText size={18} className="inline mr-2 text-primary" />
                Weekly commission statement
              </h2>
              <span className="status-pill">
                {isPaidStatement
                  ? "PAID · ACTIVE"
                  : vendorSettlement?.status?.toUpperCase() || "ACCRUING"}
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
                  <td>
                    {isPaidStatement
                      ? "Paid"
                      : vendorSettlement?.status?.toUpperCase() || "Accruing (closes Fri 17:30)"}
                  </td>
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
                to stay open for the next week.
              </span>
            </div>

            <div className="ops-actions">
              <button
                className="primary-button"
                disabled={isPaidStatement}
                onClick={() => {
                  setStatementPaid(true);
                  toast.success(
                    `Payment of ${money(weeklyCommissionPesewas)} recorded. Kitchen stays Active.`,
                  );
                }}
              >
                {isPaidStatement
                  ? "Weekly statement paid"
                  : `Record pay ${money(weeklyCommissionPesewas)} by MoMo`}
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
    </div>
  );
}

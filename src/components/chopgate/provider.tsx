import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase-client";
import { toast } from "sonner";
import type { MenuItem } from "@/lib/catalog";
import { getCutOffCountdown } from "@/lib/catalog";
import type {
  AccountProfile,
  AuthSessionPayload,
  PortalRole,
  UserPortalRole,
} from "@/lib/auth-types";
import { setMemoryAuthToken } from "@/lib/auth-memory";
import { getMyAccountFn, googleSessionBridgeFn, signOutSessionFn } from "@/lib/auth.functions";
import { syncExistingWebPushSubscription } from "@/hooks/use-web-push";
import type { SupportTicketCategory } from "@/lib/ops-types";

export type { PortalRole, UserPortalRole } from "@/lib/auth-types";
export type AuthDialogMode = "signin" | "register";

export type AdminTab =
  | "board"
  | "dispatch"
  | "handover"
  | "vendors"
  | "couriers"
  | "marketing"
  | "ledger"
  | "approvals"
  | "tickets"
  | "deletions"
  | "audit"
  | "settings";

export type CourierTab = "runs" | "alerts" | "wallet" | "profile";
export type VendorTab = "orders" | "menu" | "statements" | "profile";

export type CartLine = MenuItem & {
  quantity: number;
  options?: string[];
  itemNotes?: string;
  isCustom?: boolean;
};

const ROLE_STORAGE_KEY = "chopgate_portal_role";

function readStoredRole(): PortalRole {
  try {
    const raw =
      typeof window !== "undefined" ? window.localStorage.getItem(ROLE_STORAGE_KEY) : null;
    if (raw === "vendor" || raw === "courier" || raw === "admin" || raw === "customer") return raw;
    if (raw === "rider") return "courier";
  } catch {
    // Ignore storage read errors
  }
  return "customer";
}

function writeStoredRole(role: PortalRole): void {
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(ROLE_STORAGE_KEY, role);
  } catch {
    // Ignore storage write errors
  }
}

type Store = {
  user: User | null;
  account: AccountProfile | null;
  adminAuthenticated: boolean;
  ready: boolean;
  cart: CartLine[];
  notes: string;
  setNotes: (notes: string) => void;
  add: (item: MenuItem & { options?: string[]; itemNotes?: string; isCustom?: boolean }) => void;
  change: (id: string, delta: number) => void;
  clear: () => void;
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
  authMode: AuthDialogMode;
  setAuthMode: (mode: AuthDialogMode) => void;
  authRole: UserPortalRole;
  setAuthRole: (role: UserPortalRole) => void;
  activeRole: PortalRole;
  setActiveRole: (role: PortalRole) => void;
  openAuthForRole: (role: UserPortalRole, mode?: AuthDialogMode) => void;
  applyAuthSession: (payload: AuthSessionPayload) => void;
  updateAccountProfile: (account: AccountProfile) => void;
  signOutSession: () => Promise<void>;
  adminTab: AdminTab;
  setAdminTab: (tab: AdminTab) => void;
  courierTab: CourierTab;
  setCourierTab: (tab: CourierTab) => void;
  vendorTab: VendorTab;
  setVendorTab: (tab: VendorTab) => void;
  supportOpen: boolean;
  setSupportOpen: (open: boolean) => void;
  supportDefaultCategory: SupportTicketCategory | undefined;
  supportDefaultOrderNumber: string;
  openSupportModal: (defaultCategory?: SupportTicketCategory, defaultOrderNumber?: string) => void;
};

const Context = createContext<Store | null>(null);

export function ChopGateProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [adminAuthenticated, setAdminAuthenticated] = useState(false);
  const [ready, setReady] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthDialogMode>("signin");
  const [authRole, setAuthRole] = useState<UserPortalRole>("customer");
  const [activeRole, setActiveRoleState] = useState<PortalRole>("customer");
  const [adminTab, setAdminTab] = useState<AdminTab>("board");
  const [courierTab, setCourierTab] = useState<CourierTab>("runs");
  const [vendorTab, setVendorTab] = useState<VendorTab>("orders");
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportDefaultCategory, setSupportDefaultCategory] = useState<
    SupportTicketCategory | undefined
  >(undefined);
  const [supportDefaultOrderNumber, setSupportDefaultOrderNumber] = useState("");
  const loaded = useRef(false);

  useEffect(() => {
    const stored = readStoredRole();
    if (stored !== "customer") {
      setActiveRoleState(stored);
    }
  }, []);

  const setActiveRole = useCallback((role: PortalRole) => {
    setActiveRoleState(role);
    writeStoredRole(role);
  }, []);

  const openAuthForRole = (role: UserPortalRole, mode: AuthDialogMode = "signin") => {
    setAuthRole(role);
    setAuthMode(mode);
    setAuthOpen(true);
  };

  const openSupportModal = (defaultCategory?: SupportTicketCategory, defaultOrderNumber = "") => {
    setSupportDefaultCategory(defaultCategory);
    setSupportDefaultOrderNumber(defaultOrderNumber);
    setSupportOpen(true);
  };

  const applyAuthSession = useCallback(
    (payload: AuthSessionPayload) => {
      setMemoryAuthToken(payload.token);
      if (payload.role === "admin") {
        setAdminAuthenticated(true);
        setActiveRole("admin");
        void syncExistingWebPushSubscription();
        return;
      }
      if (payload.account) {
        setAccount(payload.account);
        setActiveRole(payload.account.role);
        void syncExistingWebPushSubscription();
      }
      setAuthOpen(false);
    },
    [setActiveRole],
  );

  const updateAccountProfile = (nextAccount: AccountProfile) => {
    setAccount(nextAccount);
    setActiveRole(nextAccount.role);
  };

  const signOutSession = async () => {
    await signOutSessionFn();
    setMemoryAuthToken(null);
    setAccount(null);
    setAdminAuthenticated(false);
    setActiveRole("customer");
    setCart([]);
    setNotes("");
    await supabase.auth.signOut();
  };

  useEffect(() => {
    let cancelled = false;
    const fetchSavedSessionWithRetry = async () => {
      try {
        return await getMyAccountFn();
      } catch {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        return getMyAccountFn();
      }
    };
    const restoreSession = async () => {
      try {
        const [sessionRes, savedSession] = await Promise.all([
          supabase.auth.getSession().catch(() => ({ data: { session: null } })),
          fetchSavedSessionWithRetry(),
        ]);
        if (cancelled) return;
        setUser(sessionRes.data.session?.user ?? null);
        if (savedSession?.role === "admin") {
          setAdminAuthenticated(true);
          setActiveRoleState("admin");
          writeStoredRole("admin");
          void syncExistingWebPushSubscription();
        } else if (savedSession?.account) {
          setAccount(savedSession.account);
          setActiveRoleState(savedSession.account.role);
          writeStoredRole(savedSession.account.role);
          void syncExistingWebPushSubscription();
        }
      } catch {
        // Leave guest state cleanly without alarming toast during initial hydration
      } finally {
        if (!cancelled) setReady(true);
      }
    };
    void restoreSession();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (session) setAuthOpen(false);
      if (
        event === "SIGNED_IN" &&
        session?.access_token &&
        session.user?.app_metadata?.["provider"] === "google"
      ) {
        const storedRole = readStoredRole();
        const role: UserPortalRole =
          storedRole === "vendor" || storedRole === "courier" ? storedRole : "customer";
        void googleSessionBridgeFn({
          data: { role, accessToken: session.access_token },
        })
          .then((bridged) => {
            if (!cancelled) applyAuthSession(bridged);
          })
          .catch(() => {
            // Leave Supabase session intact if portal bridge is unavailable.
          });
      }
    });
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, [applyAuthSession]);

  useEffect(() => {
    let clearedForToday = false;
    const timer = window.setInterval(() => {
      const countdown = getCutOffCountdown();
      if (!countdown.isClosed || clearedForToday) return;
      clearedForToday = true;
      setCart((current) => {
        if (current.length) {
          toast.warning("The 11:30 AM cut-off has passed. Your basket was cleared.");
        }
        return [];
      });
      setNotes("");
      try {
        window.localStorage.setItem("chopgate_cart_cleared_at", new Date().toISOString());
      } catch {
        // Storage can be unavailable; the in-memory cart still works.
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    loaded.current = false;
    if (!user) return;
    let cancelled = false;
    supabase
      .from("customer_carts")
      .select("items,notes")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) toast.error("Your saved basket could not load.");
        if (data && Array.isArray(data.items)) {
          setCart(data.items as unknown as CartLine[]);
          setNotes(data.notes);
        }
        loaded.current = true;
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !loaded.current) return;
    const timer = setTimeout(() => {
      supabase
        .from("customer_carts")
        .upsert({ user_id: user.id, items: JSON.parse(JSON.stringify(cart)), notes })
        .then(({ error }) => {
          if (error) toast.error("Your basket could not be saved.");
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [cart, notes, user]);

  const add = (item: MenuItem & { options?: string[]; itemNotes?: string; isCustom?: boolean }) => {
    if (!item.available) return;
    if (cart[0] && cart[0].vendor_id !== item.vendor_id) {
      toast.info("One kitchen per order. Clear your basket to try another.");
      return;
    }
    setCart((prev) => {
      const existing = prev.find(
        (line) =>
          line.id === item.id &&
          JSON.stringify(line.options ?? []) === JSON.stringify(item.options ?? []) &&
          (line.itemNotes ?? "") === (item.itemNotes ?? ""),
      );
      if (existing && existing.quantity >= 20) {
        return prev;
      }
      return existing
        ? prev.map((line) =>
            line.id === item.id &&
            JSON.stringify(line.options ?? []) === JSON.stringify(item.options ?? []) &&
            (line.itemNotes ?? "") === (item.itemNotes ?? "")
              ? { ...line, quantity: Math.min(20, line.quantity + 1) }
              : line,
          )
        : [...prev, { ...item, quantity: 1 }];
    });
    toast.success(`${item.name} added to your basket`);
  };

  const change = (id: string, delta: number) =>
    setCart((prev) =>
      prev
        .map((line) =>
          line.id === id ? { ...line, quantity: Math.min(20, line.quantity + delta) } : line,
        )
        .filter((line) => line.quantity > 0),
    );

  return (
    <Context.Provider
      value={{
        user,
        account,
        adminAuthenticated,
        ready,
        cart,
        notes,
        setNotes,
        add,
        change,
        clear: () => {
          setCart([]);
          setNotes("");
        },
        authOpen,
        setAuthOpen,
        authMode,
        setAuthMode,
        authRole,
        setAuthRole,
        activeRole,
        setActiveRole,
        openAuthForRole,
        applyAuthSession,
        updateAccountProfile,
        signOutSession,
        adminTab,
        setAdminTab,
        courierTab,
        setCourierTab,
        vendorTab,
        setVendorTab,
        supportOpen,
        setSupportOpen,
        supportDefaultCategory,
        supportDefaultOrderNumber,
        openSupportModal,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useChopGate() {
  const store = useContext(Context);
  if (!store) throw new Error("ChopGateProvider required");
  return store;
}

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
  PendingGoogleOtpChallenge,
  PortalRole,
  UserPortalRole,
} from "@/lib/auth-types";
import { setMemoryAuthToken } from "@/lib/auth-memory";
import { continueGoogleAuthFn, getMyAccountFn, signOutSessionFn } from "@/lib/auth.functions";
import { syncExistingWebPushSubscription } from "@/hooks/use-web-push";
import type { SupportTicketCategory } from "@/lib/ops-types";
import { addCartItem, changeCartItemQty, getCartLineKey, removeCartItem } from "@/lib/cart-utils";
import { clearAllFormDrafts } from "@/lib/form-draft";
import { isGoogleOAuthUser, parseOAuthCallbackError } from "@/lib/google-oauth";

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
export type VendorTab = "orders" | "menu" | "statements" | "audit" | "profile";
export type VendorStatementsSection = "withdrawals" | "settlements";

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
  pendingGoogleOtp: PendingGoogleOtpChallenge | null;
  setPendingGoogleOtp: (challenge: PendingGoogleOtpChallenge | null) => void;
  cancelPendingGoogleOtp: () => Promise<void>;
  cart: CartLine[];
  notes: string;
  setNotes: (notes: string) => void;
  add: (
    item: MenuItem & {
      options?: string[];
      itemNotes?: string;
      isCustom?: boolean;
      quantity?: number;
    },
  ) => void;
  change: (lineKeyOrId: string, delta: number) => void;
  remove: (lineKeyOrId: string) => void;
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
  refreshAccountSession: (options?: {
    force?: boolean;
    silent?: boolean;
  }) => Promise<AccountProfile | null>;
  signOutSession: () => Promise<void>;
  adminTab: AdminTab;
  setAdminTab: (tab: AdminTab) => void;
  courierTab: CourierTab;
  setCourierTab: (tab: CourierTab) => void;
  vendorTab: VendorTab;
  setVendorTab: (tab: VendorTab) => void;
  vendorStatementsSection: VendorStatementsSection;
  setVendorStatementsSection: (section: VendorStatementsSection) => void;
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
  const [pendingGoogleOtp, setPendingGoogleOtp] = useState<PendingGoogleOtpChallenge | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthDialogMode>("signin");
  const [authRole, setAuthRole] = useState<UserPortalRole>("customer");
  const [activeRole, setActiveRoleState] = useState<PortalRole>("customer");
  const [adminTab, setAdminTab] = useState<AdminTab>("board");
  const [courierTab, setCourierTab] = useState<CourierTab>("runs");
  const [vendorTab, setVendorTab] = useState<VendorTab>("orders");
  const [vendorStatementsSection, setVendorStatementsSection] =
    useState<VendorStatementsSection>("withdrawals");
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportDefaultCategory, setSupportDefaultCategory] = useState<
    SupportTicketCategory | undefined
  >(undefined);
  const [supportDefaultOrderNumber, setSupportDefaultOrderNumber] = useState("");
  const loaded = useRef(false);
  const googleChallengeInFlightRef = useRef<string | null>(null);
  const sessionRestoreDoneRef = useRef(false);
  const hasAuthenticatedSessionRef = useRef(false);
  const lastAccountSyncAtRef = useRef(0);
  const accountSyncInFlightRef = useRef<Promise<AccountProfile | null> | null>(null);

  useEffect(() => {
    hasAuthenticatedSessionRef.current = Boolean(account || adminAuthenticated);
  }, [account, adminAuthenticated]);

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
      setPendingGoogleOtp(null);
      googleChallengeInFlightRef.current = null;
      if (payload.role === "admin") {
        hasAuthenticatedSessionRef.current = true;
        setAdminAuthenticated(true);
        setActiveRole("admin");
        void syncExistingWebPushSubscription();
        return;
      }
      if (payload.account) {
        hasAuthenticatedSessionRef.current = true;
        setAccount(payload.account);
        setActiveRole(payload.account.role);
        void syncExistingWebPushSubscription();
      }
      setAuthOpen(false);
    },
    [setActiveRole],
  );

  const broadcastAccountSync = useCallback((updatedAt: string) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem("chopify_account_sync_ping", `${Date.now()}:${updatedAt}`);
    } catch {
      // Ignore storage restrictions
    }
    try {
      if ("BroadcastChannel" in window) {
        const ch = new window.BroadcastChannel("chopify_account_sync");
        ch.postMessage({ type: "ACCOUNT_UPDATED", updatedAt });
        ch.close();
      }
    } catch {
      // BroadcastChannel unsupported
    }
  }, []);

  const updateAccountProfile = useCallback(
    (nextAccount: AccountProfile) => {
      setAccount(nextAccount);
      setActiveRole(nextAccount.role);
      lastAccountSyncAtRef.current = Date.now();
      broadcastAccountSync(nextAccount.updatedAt);
    },
    [setActiveRole, broadcastAccountSync],
  );

  const refreshAccountSession = useCallback(
    async (options?: { force?: boolean; silent?: boolean }): Promise<AccountProfile | null> => {
      const now = Date.now();
      if (!options?.force && now - lastAccountSyncAtRef.current < 8_000) {
        return account;
      }
      if (accountSyncInFlightRef.current) {
        return accountSyncInFlightRef.current;
      }
      const run = (async (): Promise<AccountProfile | null> => {
        try {
          const fresh = await getMyAccountFn();
          lastAccountSyncAtRef.current = Date.now();
          if (fresh?.role === "admin") {
            hasAuthenticatedSessionRef.current = true;
            setAdminAuthenticated(true);
            return null;
          }
          if (fresh?.account) {
            hasAuthenticatedSessionRef.current = true;
            setAccount((prev) => {
              if (
                prev &&
                prev.id === fresh.account!.id &&
                prev.updatedAt === fresh.account!.updatedAt &&
                JSON.stringify(prev) === JSON.stringify(fresh.account)
              ) {
                return prev;
              }
              return fresh.account!;
            });
            setActiveRoleState(fresh.account.role);
            writeStoredRole(fresh.account.role);
            return fresh.account;
          }
          // Server explicitly returned null -> session was revoked or signed out on another device
          if (hasAuthenticatedSessionRef.current) {
            hasAuthenticatedSessionRef.current = false;
            setMemoryAuthToken(null);
            setAccount(null);
            setAdminAuthenticated(false);
            setActiveRoleState("customer");
            writeStoredRole("customer");
            if (!options?.silent) {
              toast.info("This device was signed out.");
            }
          }
          return null;
        } catch {
          return account;
        } finally {
          accountSyncInFlightRef.current = null;
        }
      })();
      accountSyncInFlightRef.current = run;
      return run;
    },
    [account],
  );

  const cancelPendingGoogleOtp = useCallback(async () => {
    setPendingGoogleOtp(null);
    googleChallengeInFlightRef.current = null;
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore Supabase sign-out errors during preview
    }
  }, []);

  const signOutSession = async () => {
    await signOutSessionFn();
    setMemoryAuthToken(null);
    setPendingGoogleOtp(null);
    googleChallengeInFlightRef.current = null;
    hasAuthenticatedSessionRef.current = false;
    setAccount(null);
    setAdminAuthenticated(false);
    setActiveRole("customer");
    setCart([]);
    setNotes("");
    try {
      window.localStorage.removeItem("chopgate_cart_v1");
    } catch {
      // Ignore storage errors
    }
    clearAllFormDrafts();
    broadcastAccountSync(`signedout-${Date.now()}`);
    await supabase.auth.signOut();
  };

  useEffect(() => {
    let cancelled = false;
    sessionRestoreDoneRef.current = false;

    const resolveGooglePortalRole = (): UserPortalRole => {
      if (typeof window !== "undefined") {
        const pathname = window.location.pathname;
        if (pathname.startsWith("/vendor") && !pathname.startsWith("/vendors/")) {
          return "vendor";
        }
        if (pathname.startsWith("/courier") || pathname.startsWith("/rider")) {
          return "courier";
        }
      }
      const storedRole = readStoredRole();
      return storedRole === "vendor" || storedRole === "courier" ? storedRole : "customer";
    };

    const initiateGoogleSignInFlow = async (accessToken: string) => {
      if (cancelled || hasAuthenticatedSessionRef.current) return;
      if (googleChallengeInFlightRef.current === accessToken) return;
      googleChallengeInFlightRef.current = accessToken;
      const role = resolveGooglePortalRole();
      try {
        const res = await continueGoogleAuthFn({ data: { role, accessToken } });
        if (cancelled || hasAuthenticatedSessionRef.current) return;
        if (res.status === "authenticated") {
          applyAuthSession(res.session);
          return;
        }
        setPendingGoogleOtp({
          role: res.role,
          email: res.email,
          fullName: res.fullName,
          accessToken,
          delivery: res.delivery,
          ...(res.previewCode ? { previewCode: res.previewCode } : {}),
        });
        setAuthRole(res.role);
        if (typeof window !== "undefined" && window.innerWidth > 767) {
          setAuthOpen(true);
        }
        if (res.delivery === "preview" && res.previewCode) {
          toast.success(`Email verification code (preview): ${res.previewCode}`);
        } else {
          toast.success(`Verification code sent to ${res.email}.`);
        }
      } catch (error) {
        googleChallengeInFlightRef.current = null;
        if (!cancelled && !hasAuthenticatedSessionRef.current) {
          const msg =
            error instanceof Error ? error.message : "Could not finish Google sign-in right now.";
          toast.error(msg);
          void supabase.auth.signOut().catch(() => {});
        }
      }
    };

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
        if (typeof window !== "undefined") {
          const callbackError = parseOAuthCallbackError(
            window.location.search,
            window.location.hash,
          );
          if (callbackError) {
            toast.error(callbackError);
            const cleanUrl = `${window.location.pathname}`;
            window.history.replaceState({}, document.title, cleanUrl);
          }
        }
        const [sessionRes, savedSession] = await Promise.all([
          supabase.auth.getSession().catch(() => ({ data: { session: null } })),
          fetchSavedSessionWithRetry(),
        ]);
        if (cancelled) return;
        const supaSession = sessionRes.data.session;
        setUser(supaSession?.user ?? null);
        if (savedSession?.role === "admin") {
          hasAuthenticatedSessionRef.current = true;
          googleChallengeInFlightRef.current = null;
          setPendingGoogleOtp(null);
          setAdminAuthenticated(true);
          setActiveRoleState("admin");
          writeStoredRole("admin");
          sessionRestoreDoneRef.current = true;
          void syncExistingWebPushSubscription();
        } else if (savedSession?.account) {
          hasAuthenticatedSessionRef.current = true;
          googleChallengeInFlightRef.current = null;
          setPendingGoogleOtp(null);
          setAccount(savedSession.account);
          setActiveRoleState(savedSession.account.role);
          writeStoredRole(savedSession.account.role);
          sessionRestoreDoneRef.current = true;
          void syncExistingWebPushSubscription();
        } else if (supaSession?.access_token && isGoogleOAuthUser(supaSession.user)) {
          if (typeof window !== "undefined" && window.location.search.includes("code=")) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
          sessionRestoreDoneRef.current = true;
          await initiateGoogleSignInFlow(supaSession.access_token);
        } else {
          sessionRestoreDoneRef.current = true;
        }
      } catch {
        sessionRestoreDoneRef.current = true;
        // Leave guest state cleanly without alarming toast during initial hydration
      } finally {
        sessionRestoreDoneRef.current = true;
        if (!cancelled) setReady(true);
      }
    };
    void restoreSession();
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (
        sessionRestoreDoneRef.current &&
        event === "SIGNED_IN" &&
        !hasAuthenticatedSessionRef.current &&
        session?.access_token &&
        isGoogleOAuthUser(session.user)
      ) {
        if (typeof window !== "undefined" && window.location.search.includes("code=")) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        void initiateGoogleSignInFlow(session.access_token);
      }
    });
    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, [applyAuthSession]);

  // Cross-device & cross-tab account sync: refresh profile photo, name, phone,
  // preferences, and active session status when returning to the app or on heartbeat.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!account && !adminAuthenticated) return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "hidden") return;
      void refreshAccountSession();
    };

    const handleOnline = () => {
      void refreshAccountSession({ force: true });
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === "chopify_account_sync_ping") {
        void refreshAccountSession({ force: true, silent: true });
      }
    };

    let channel: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        channel = new window.BroadcastChannel("chopify_account_sync");
        channel.onmessage = () => {
          void refreshAccountSession({ force: true, silent: true });
        };
      }
    } catch {
      channel = null;
    }

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    window.addEventListener("online", handleOnline);
    window.addEventListener("storage", handleStorage);

    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshAccountSession();
      }
    }, 45_000);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("storage", handleStorage);
      window.clearInterval(heartbeat);
      channel?.close();
    };
  }, [account, adminAuthenticated, refreshAccountSession]);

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
    try {
      const raw = window.localStorage.getItem("chopgate_cart_v1");
      if (!raw) return;
      const parsed = JSON.parse(raw) as { items?: CartLine[]; notes?: string };
      if (Array.isArray(parsed.items) && parsed.items.length > 0) {
        setCart(parsed.items);
      }
      if (typeof parsed.notes === "string" && parsed.notes) {
        setNotes(parsed.notes);
      }
    } catch {
      // Ignore malformed local basket
    }
  }, []);

  useEffect(() => {
    try {
      if (cart.length === 0 && !notes) {
        window.localStorage.removeItem("chopgate_cart_v1");
      } else {
        window.localStorage.setItem("chopgate_cart_v1", JSON.stringify({ items: cart, notes }));
      }
    } catch {
      // Ignore storage write errors
    }
  }, [cart, notes]);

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

  const flushSupabaseCart = useCallback(
    (nextItems: CartLine[], nextNotes: string) => {
      if (!user || !loaded.current) return;
      void supabase
        .from("customer_carts")
        .upsert({
          user_id: user.id,
          items: JSON.parse(JSON.stringify(nextItems)),
          notes: nextNotes,
        })
        .then(({ error }) => {
          if (error) toast.error("Your basket could not be saved.");
        });
    },
    [user],
  );

  useEffect(() => {
    if (!user || !loaded.current) return;
    const timer = setTimeout(() => {
      flushSupabaseCart(cart, notes);
    }, 300);
    return () => clearTimeout(timer);
  }, [cart, notes, user, flushSupabaseCart]);

  const add = (
    item: MenuItem & {
      options?: string[];
      itemNotes?: string;
      isCustom?: boolean;
      quantity?: number;
    },
  ) => {
    const qty = Math.max(1, Math.min(20, Math.floor(item.quantity ?? 1)));
    const result = addCartItem(cart, { ...item, quantity: qty });
    if (!result.ok) {
      if (result.reason === "different_vendor") {
        toast.info("One kitchen per order. Clear your basket to try another.");
      }
      return;
    }
    setCart(result.nextCart);
    toast.success(
      qty > 1 ? `${qty}× ${item.name} added to your basket` : `${item.name} added to your basket`,
    );
  };

  const change = (lineKeyOrId: string, delta: number) => {
    const nextCart = changeCartItemQty(cart, lineKeyOrId, delta);
    setCart(nextCart);
    if (nextCart.length < cart.length) {
      flushSupabaseCart(nextCart, notes);
    }
  };

  const remove = (lineKeyOrId: string) => {
    const target = cart.find(
      (line) => getCartLineKey(line) === lineKeyOrId || line.id === lineKeyOrId,
    );
    const nextCart = removeCartItem(cart, lineKeyOrId);
    setCart(nextCart);
    flushSupabaseCart(nextCart, notes);
    if (target) {
      toast.info(`${target.name} removed from your basket`);
    }
  };

  const clear = () => {
    const hadItems = cart.length > 0;
    setCart([]);
    setNotes("");
    flushSupabaseCart([], "");
    if (hadItems) {
      toast.info("Basket cleared");
    }
  };

  return (
    <Context.Provider
      value={{
        user,
        account,
        adminAuthenticated,
        ready,
        pendingGoogleOtp,
        setPendingGoogleOtp,
        cancelPendingGoogleOtp,
        cart,
        notes,
        setNotes,
        add,
        change,
        remove,
        clear,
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
        refreshAccountSession,
        signOutSession,
        adminTab,
        setAdminTab,
        courierTab,
        setCourierTab,
        vendorTab,
        setVendorTab,
        vendorStatementsSection,
        setVendorStatementsSection,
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

import type { AuthChangeEvent, Session, SupabaseClient, User } from "@supabase/supabase-js";
import type { Database, Json } from "./types";

type VendorRow = Database["public"]["Tables"]["vendors"]["Row"];
type MenuItemRow = Database["public"]["Tables"]["menu_items"]["Row"];
type CartRow = Database["public"]["Tables"]["customer_carts"]["Row"];
type PreviewOrderRow = Database["public"]["Tables"]["preview_orders"]["Row"];

export const SEED_VENDORS: VendorRow[] = [
  {
    id: "efua",
    name: "Auntie Efua’s Kitchen",
    description: "Home-style favourites, made with love.",
    cuisine: "Ghanaian · Rice & stews",
    rating: 4.9,
    review_count: 128,
    billing_status: "active",
    is_open: true,
    is_demo: true,
    commission_bps: 1000,
  },
  {
    id: "waakye",
    name: "The Waakye Spot",
    description: "Your favourite waakye, all the trimmings.",
    cuisine: "Ghanaian · Waakye",
    rating: 4.8,
    review_count: 96,
    billing_status: "active",
    is_open: true,
    is_demo: true,
    commission_bps: 1000,
  },
  {
    id: "mama",
    name: "Mama’s Chop Bar",
    description: "Good soup. Real comfort.",
    cuisine: "Ghanaian · Local dishes",
    rating: 4.7,
    review_count: 84,
    billing_status: "active",
    is_open: true,
    is_demo: true,
    commission_bps: 1000,
  },
  {
    id: "grill",
    name: "Osu Grill House",
    description: "Fresh off the grill, full of flavour.",
    cuisine: "Ghanaian · Grills",
    rating: 4.8,
    review_count: 112,
    billing_status: "active",
    is_open: true,
    is_demo: true,
    commission_bps: 1000,
  },
];

export const SEED_MENU_ITEMS: MenuItemRow[] = [
  {
    id: "jollof",
    vendor_id: "efua",
    name: "Jollof & grilled chicken",
    description: "Smoky jollof rice, grilled chicken, fried plantain and a fresh side salad.",
    price_pesewas: 4000,
    category: "Rice dishes",
    image_key: "jollof",
    available: true,
  },
  {
    id: "plantain",
    vendor_id: "efua",
    name: "Jollof & plantain",
    description: "Our signature jollof with golden fried plantain and fresh vegetables.",
    price_pesewas: 3000,
    category: "Rice dishes",
    image_key: "jollof",
    available: true,
  },
  {
    id: "waakye-special",
    vendor_id: "waakye",
    name: "Waakye special",
    description: "Rice and beans, egg, spaghetti, fish and our signature shito.",
    price_pesewas: 3500,
    category: "Waakye",
    image_key: "waakye",
    available: true,
  },
  {
    id: "waakye-egg",
    vendor_id: "waakye",
    name: "Waakye & egg",
    description: "Classic waakye, boiled egg, spaghetti and rich pepper sauce.",
    price_pesewas: 2500,
    category: "Waakye",
    image_key: "waakye",
    available: true,
  },
  {
    id: "fufu",
    vendor_id: "mama",
    name: "Fufu & light soup",
    description: "Freshly pounded fufu in fragrant light soup with tender chicken.",
    price_pesewas: 4500,
    category: "Local dishes",
    image_key: "fufu",
    available: true,
  },
  {
    id: "banku",
    vendor_id: "grill",
    name: "Banku & grilled tilapia",
    description: "Soft banku, whole grilled tilapia and fresh pepper sauce.",
    price_pesewas: 5500,
    category: "Grills",
    image_key: "banku",
    available: true,
  },
];

const STORAGE_SESSION_KEY = "chopify_preview_session";
const STORAGE_CARTS_KEY = "chopify_preview_carts";
const STORAGE_ORDERS_KEY = "chopify_preview_orders";
const STORAGE_MENU_OVERRIDES_KEY = "chopify_menu_overrides";
const STORAGE_SLOT_OPEN_KEY = "chopify_lunch_slot_open";

type MenuOverride = {
  available?: boolean;
  price_pesewas?: number;
  stock_limit?: number | null;
};

const memoryStore = new Map<string, string>();

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw =
      typeof window !== "undefined"
        ? window.localStorage.getItem(key)
        : (memoryStore.get(key) ?? null);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    const serialized = JSON.stringify(value);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, serialized);
    } else {
      memoryStore.set(key, serialized);
    }
  } catch {
    // Ignore storage write errors in restricted browser contexts
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(key);
    } else {
      memoryStore.delete(key);
    }
  } catch {
    // Ignore storage removal errors
  }
}

function getEffectiveMenuItems(): MenuItemRow[] {
  const overrides = readStorage<Record<string, MenuOverride>>(STORAGE_MENU_OVERRIDES_KEY, {});
  return SEED_MENU_ITEMS.map((item) => {
    const ov = overrides[item.id];
    if (!ov) return item;
    return {
      ...item,
      available: ov.available ?? item.available,
      price_pesewas: ov.price_pesewas ?? item.price_pesewas,
      ...(ov.stock_limit !== undefined ? { stock_limit: ov.stock_limit } : {}),
    };
  });
}

export function buildPreviewSession(email = "preview@chopify.local"): Session {
  const user: User = {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email,
    app_metadata: { provider: "preview" },
    user_metadata: { full_name: "Chopify Preview User" },
    created_at: new Date().toISOString(),
  };

  return {
    access_token: "preview-access-token",
    refresh_token: "preview-refresh-token",
    expires_in: 3600,
    token_type: "bearer",
    user,
  };
}

export function hasSupabaseConfig(): boolean {
  const url =
    (typeof import.meta !== "undefined" ? import.meta.env?.["VITE_SUPABASE_URL"] : undefined) ||
    (typeof process !== "undefined" ? process.env["SUPABASE_URL"] : undefined);
  const key =
    (typeof import.meta !== "undefined"
      ? import.meta.env?.["VITE_SUPABASE_PUBLISHABLE_KEY"]
      : undefined) ||
    (typeof process !== "undefined" ? process.env["SUPABASE_PUBLISHABLE_KEY"] : undefined);
  return Boolean(url && key);
}

type QueryResult<T> = { data: T; error: null } | { data: null; error: { message: string } };

class MockQueryBuilder<Row extends Record<string, unknown>> implements PromiseLike<
  QueryResult<Row[]>
> {
  private readonly table: string;
  private filters: Array<(row: Row) => boolean> = [];
  private orderBy: { column: string; ascending: boolean } | null = null;
  private rowLimit: number | null = null;
  private singleMode: "none" | "maybe" | "one" = "none";
  private pendingWrite:
    | { kind: "upsert"; payload: Record<string, unknown> }
    | { kind: "insert"; payload: Record<string, unknown> | Array<Record<string, unknown>> }
    | { kind: "update"; payload: Record<string, unknown> }
    | null = null;

  constructor(table: string) {
    this.table = table;
  }

  select(_columns?: string): this {
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orderBy = { column, ascending: options?.ascending ?? true };
    return this;
  }

  limit(count: number): this {
    this.rowLimit = count;
    return this;
  }

  maybeSingle(): Promise<QueryResult<Row | null>> {
    this.singleMode = "maybe";
    return this.execute() as Promise<QueryResult<Row | null>>;
  }

  single(): Promise<QueryResult<Row>> {
    this.singleMode = "one";
    return this.execute() as Promise<QueryResult<Row>>;
  }

  upsert(values: Record<string, unknown>): Promise<QueryResult<Row[]>> {
    this.pendingWrite = { kind: "upsert", payload: values };
    return this.execute() as Promise<QueryResult<Row[]>>;
  }

  insert(values: Record<string, unknown> | Array<Record<string, unknown>>): this {
    this.pendingWrite = { kind: "insert", payload: values };
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.pendingWrite = { kind: "update", payload: values };
    return this;
  }

  then<TResult1 = QueryResult<Row[]>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<Row[]>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return (this.execute() as Promise<QueryResult<Row[]>>).then(onfulfilled, onrejected);
  }

  private async execute(): Promise<QueryResult<unknown>> {
    if (this.pendingWrite?.kind === "upsert" && this.table === "customer_carts") {
      const carts = readStorage<Record<string, CartRow>>(STORAGE_CARTS_KEY, {});
      const userId = String(this.pendingWrite.payload["user_id"] ?? "");
      const nextCart: CartRow = {
        user_id: userId,
        items: (this.pendingWrite.payload["items"] as NonNullable<Json>) ?? [],
        notes: String(this.pendingWrite.payload["notes"] ?? ""),
        updated_at: new Date().toISOString(),
      };
      carts[userId] = nextCart;
      writeStorage(STORAGE_CARTS_KEY, carts);
      return { data: [nextCart], error: null };
    }

    if (this.pendingWrite?.kind === "insert") {
      const rowsToInsert = Array.isArray(this.pendingWrite.payload)
        ? this.pendingWrite.payload
        : [this.pendingWrite.payload];
      const storageKey = `chopify_preview_${this.table}`;
      const existing = readStorage<Array<Record<string, unknown>>>(storageKey, []);
      const created = rowsToInsert.map((entry) => ({
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        ...entry,
      }));
      writeStorage(storageKey, [...created, ...existing]);
      return { data: created, error: null };
    }

    if (this.pendingWrite?.kind === "update" && this.table === "menu_items") {
      const overrides = readStorage<Record<string, MenuOverride>>(STORAGE_MENU_OVERRIDES_KEY, {});
      const updatedRows = getEffectiveMenuItems().filter((r) =>
        this.filters.every((fn) => fn(r as unknown as Row)),
      );
      for (const row of updatedRows) {
        const nextOv: MenuOverride = { ...(overrides[row.id] ?? {}) };
        if (typeof this.pendingWrite.payload["available"] === "boolean") {
          nextOv.available = this.pendingWrite.payload["available"];
        }
        if (typeof this.pendingWrite.payload["price_pesewas"] === "number") {
          nextOv.price_pesewas = this.pendingWrite.payload["price_pesewas"];
        }
        if (
          typeof this.pendingWrite.payload["stock_limit"] === "number" ||
          this.pendingWrite.payload["stock_limit"] === null
        ) {
          nextOv.stock_limit = this.pendingWrite.payload["stock_limit"];
        }
        overrides[row.id] = nextOv;
      }
      writeStorage(STORAGE_MENU_OVERRIDES_KEY, overrides);
      return { data: updatedRows, error: null };
    }

    let rows: Row[] = [];
    if (this.table === "vendors") {
      rows = SEED_VENDORS.filter(
        (v) => v.is_open && v.billing_status === "active",
      ) as unknown as Row[];
    } else if (this.table === "menu_items") {
      const openVendorIds = new Set(
        SEED_VENDORS.filter((v) => v.is_open && v.billing_status === "active").map((v) => v.id),
      );
      rows = getEffectiveMenuItems().filter((item) =>
        openVendorIds.has(item.vendor_id),
      ) as unknown as Row[];
    } else if (this.table === "customer_carts") {
      const carts = readStorage<Record<string, CartRow>>(STORAGE_CARTS_KEY, {});
      rows = Object.values(carts) as unknown as Row[];
    } else if (this.table === "preview_orders") {
      const session = readStorage<Session | null>(STORAGE_SESSION_KEY, null);
      const allOrders = readStorage<PreviewOrderRow[]>(STORAGE_ORDERS_KEY, []);
      rows = (session
        ? allOrders.filter((o) => o.user_id === session.user.id)
        : []) as unknown as Row[];
    }

    for (const fn of this.filters) {
      rows = rows.filter(fn);
    }

    if (this.orderBy) {
      const { column, ascending } = this.orderBy;
      rows = [...rows].sort((a, b) => {
        const av = String(a[column] ?? "");
        const bv = String(b[column] ?? "");
        const cmp = av.localeCompare(bv);
        return ascending ? cmp : -cmp;
      });
    }

    if (this.rowLimit !== null) {
      rows = rows.slice(0, this.rowLimit);
    }

    if (this.singleMode === "maybe") {
      return { data: rows[0] ?? null, error: null };
    }
    if (this.singleMode === "one") {
      if (!rows[0]) return { data: null, error: { message: "Record not found" } };
      return { data: rows[0], error: null };
    }

    return { data: rows, error: null };
  }
}

export function createMockSupabaseClient(): SupabaseClient<Database> {
  const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();

  const notify = (event: AuthChangeEvent, session: Session | null) => {
    for (const cb of listeners) {
      cb(event, session);
    }
  };

  const mock = {
    from(table: string) {
      return new MockQueryBuilder(table);
    },
    async rpc(fnName: string, args?: Record<string, unknown>) {
      if (fnName === "verify_handover") {
        const orderId = String(args?.["p_order_id"] ?? "");
        const code = String(args?.["p_code"] ?? "").trim();
        const orders = readStorage<PreviewOrderRow[]>(STORAGE_ORDERS_KEY, []);
        const target = orders.find((o) => o.id === orderId);
        if (!target) {
          return { data: null, error: { message: "Order not found" } };
        }
        if (target.handover_code === code) {
          const updated = orders.map((o) => (o.id === orderId ? { ...o, status: "delivered" } : o));
          writeStorage(STORAGE_ORDERS_KEY, updated);
          return { data: { ok: true, status: "delivered" }, error: null };
        }
        return { data: { ok: false, locked: false }, error: null };
      }

      if (fnName !== "place_preview_order") {
        return { data: null, error: { message: `Unknown RPC: ${fnName}` } };
      }

      const slotOpen = readStorage<boolean>(STORAGE_SLOT_OPEN_KEY, true);
      if (!slotOpen) {
        return {
          data: null,
          error: { message: "Lunch slots are currently closed (Recess / Holiday)." },
        };
      }

      const session = readStorage<Session | null>(STORAGE_SESSION_KEY, null);
      if (!session) {
        return { data: null, error: { message: "Sign in to save your preview order" } };
      }

      const rawItems = Array.isArray(args?.["p_items"])
        ? (args["p_items"] as Array<{ id?: unknown; quantity?: unknown }>)
        : [];
      const notes = typeof args?.["p_notes"] === "string" ? args["p_notes"] : "";
      const paymentMode =
        typeof args?.["p_payment_mode"] === "string" ? args["p_payment_mode"] : "";

      if (rawItems.length === 0 || rawItems.length > 20) {
        return { data: null, error: { message: "Choose between 1 and 20 menu lines" } };
      }
      if (notes.length > 140 || (paymentMode !== "momo" && paymentMode !== "cash")) {
        return { data: null, error: { message: "Invalid checkout details" } };
      }

      let vendorId: string | null = null;
      let subtotal = 0;
      const normalized: Array<{
        id: string;
        name: string;
        quantity: number;
        price_pesewas: number;
      }> = [];
      const effectiveItems = getEffectiveMenuItems();

      for (const line of rawItems) {
        const qty = Number(line.quantity);
        if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
          return { data: null, error: { message: "Quantity must be between 1 and 20" } };
        }
        const item = effectiveItems.find((m) => m.id === line.id && m.available);
        const vendor = item
          ? SEED_VENDORS.find((v) => v.id === item.vendor_id && v.is_open && v.is_demo)
          : undefined;
        if (!item || !vendor) {
          return { data: null, error: { message: "This item is no longer available" } };
        }
        if (vendorId && vendorId !== item.vendor_id) {
          return { data: null, error: { message: "Order from one vendor at a time" } };
        }
        vendorId = item.vendor_id;
        subtotal += item.price_pesewas * qty;
        normalized.push({
          id: item.id,
          name: item.name,
          quantity: qty,
          price_pesewas: item.price_pesewas,
        });
      }

      if (paymentMode === "cash" && subtotal > 30000) {
        return { data: null, error: { message: "Cash food orders cannot exceed GH¢300.00" } };
      }

      const orderNumber = `CH-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const handoverCode = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
      const order: PreviewOrderRow = {
        id: crypto.randomUUID(),
        user_id: session.user.id,
        vendor_id: vendorId ?? "efua",
        order_number: orderNumber,
        items: normalized as unknown as NonNullable<Json>,
        food_total_pesewas: subtotal,
        delivery_fee_pesewas: 500,
        payment_mode: paymentMode,
        notes,
        drop_point: "Parliament House · Main gate",
        handover_code: handoverCode,
        status: "preview",
        created_at: new Date().toISOString(),
      };

      const orders = readStorage<PreviewOrderRow[]>(STORAGE_ORDERS_KEY, []);
      writeStorage(STORAGE_ORDERS_KEY, [order, ...orders]);

      const carts = readStorage<Record<string, CartRow>>(STORAGE_CARTS_KEY, {});
      delete carts[session.user.id];
      writeStorage(STORAGE_CARTS_KEY, carts);

      return { data: order, error: null };
    },
    auth: {
      async getSession() {
        const session = readStorage<Session | null>(STORAGE_SESSION_KEY, null);
        return { data: { session }, error: null };
      },
      onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void) {
        listeners.add(callback);
        return {
          data: {
            subscription: {
              id: "mock-auth-sub",
              callback,
              unsubscribe: () => {
                listeners.delete(callback);
              },
            },
          },
        };
      },
      async setSession(tokens: { access_token?: string; refresh_token?: string }) {
        const session = buildPreviewSession();
        if (tokens.access_token) session.access_token = tokens.access_token;
        if (tokens.refresh_token) session.refresh_token = tokens.refresh_token;
        writeStorage(STORAGE_SESSION_KEY, session);
        notify("SIGNED_IN", session);
        return { data: { session, user: session.user }, error: null };
      },
      async signOut() {
        removeStorage(STORAGE_SESSION_KEY);
        notify("SIGNED_OUT", null);
        return { error: null };
      },
    },
    channel(_name: string) {
      const ch = {
        on() {
          return ch;
        },
        subscribe() {
          return ch;
        },
        unsubscribe() {
          return Promise.resolve("ok" as const);
        },
      };
      return ch;
    },
    async removeChannel(_channel: unknown) {
      return "ok" as const;
    },
  };

  return mock as unknown as SupabaseClient<Database>;
}

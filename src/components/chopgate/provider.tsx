import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { MenuItem } from "@/lib/catalog";
export type CartLine = MenuItem & { quantity: number };
type Store = {
  user: User | null;
  ready: boolean;
  cart: CartLine[];
  notes: string;
  setNotes: (notes: string) => void;
  add: (item: MenuItem) => void;
  change: (id: string, delta: number) => void;
  clear: () => void;
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
};
const Context = createContext<Store | null>(null);
export function ChopGateProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const loaded = useRef(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setReady(true);
      if (session) setAuthOpen(false);
    });
    return () => data.subscription.unsubscribe();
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
  }, [user?.id]);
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
  }, [cart, notes, user?.id]);
  const add = (item: MenuItem) => {
    if (!item.available) return;
    if (cart[0] && cart[0].vendor_id !== item.vendor_id) {
      toast.info("One kitchen per order. Clear your basket to try another.");
      return;
    }
    const existing = cart.find((line) => line.id === item.id);
    if (existing && existing.quantity >= 20) {
      toast.info("Maximum 20 of one meal.");
      return;
    }
    setCart((prev) =>
      existing
        ? prev.map((line) =>
            line.id === item.id ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [...prev, { ...item, quantity: 1 }],
    );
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

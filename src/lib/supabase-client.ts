import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { createMockSupabaseClient } from "@/integrations/supabase/mock-client";

function createSupabaseClient() {
  const url = import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
  const key =
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"];

  if (import.meta.env.MODE === "test") {
    return createMockSupabaseClient();
  }

  if (!url || !key) {
    if (!import.meta.env.DEV) {
      throw new Error(
        "Supabase configuration is required. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, plus the VITE_ variants for browser access.",
      );
    }
    console.warn("[Supabase] Environment variables are missing; using the local preview client.");
    return createMockSupabaseClient();
  }

  return createClient<Database>(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}

let client: ReturnType<typeof createSupabaseClient> | undefined;

export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, property, receiver) {
    client ??= createSupabaseClient();
    return Reflect.get(client, property, receiver);
  },
});

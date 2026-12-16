import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
}

export function resolveSupabaseAdminEnv(): { url: string; serviceRoleKey: string } {
  const url =
    cleanEnvValue(process.env["SUPABASE_URL"]) || cleanEnvValue(process.env["VITE_SUPABASE_URL"]);
  const serviceRoleKey = cleanEnvValue(process.env["SUPABASE_SERVICE_ROLE_KEY"]);
  return { url: url.replace(/\/+$/, ""), serviceRoleKey };
}

export function hasSupabaseAdminConfig(): boolean {
  const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
  return Boolean(url && serviceRoleKey);
}

function createServiceRoleFetch(serviceRoleKey: string): typeof fetch {
  const isOpaqueSecretKey = serviceRoleKey.startsWith("sb_secret_");
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }
    if (isOpaqueSecretKey && headers.get("Authorization") === `Bearer ${serviceRoleKey}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", serviceRoleKey);
    return fetch(input, { ...init, headers });
  };
}

let cachedClient: SupabaseClient<Database> | null = null;
let cachedCacheKey = "";

export function getSupabaseAdminClient(): SupabaseClient<Database> | null {
  const { url, serviceRoleKey } = resolveSupabaseAdminEnv();
  if (!url || !serviceRoleKey) return null;

  const key = `${url}::${serviceRoleKey}`;
  if (cachedClient && cachedCacheKey === key) {
    return cachedClient;
  }

  cachedCacheKey = key;
  cachedClient = createClient<Database>(url, serviceRoleKey, {
    global: {
      fetch: createServiceRoleFetch(serviceRoleKey),
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedClient;
}

export function isSupabaseMissingTableError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  const msg = (error.message || "").toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

export function formatSupabaseDbError(
  table: string,
  error: { code?: string; message?: string },
): Error {
  if (isSupabaseMissingTableError(error)) {
    return new Error(
      `Database table public.${table} is missing. Run supabase_ops_schema.sql in your Supabase SQL Editor first.`,
    );
  }
  return new Error(error.message || `Database operation failed on public.${table}.`);
}

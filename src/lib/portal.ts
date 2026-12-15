import type { PortalRole } from "@/lib/auth-types";

export const SUBDOMAIN_ROUTES: Record<
  PortalRole,
  { prefix: string; path: "/" | "/vendor" | "/courier" | "/admin" }
> = {
  customer: { prefix: "app", path: "/" },
  vendor: { prefix: "vendor", path: "/vendor" },
  courier: { prefix: "courier", path: "/courier" },
  admin: { prefix: "admin", path: "/admin" },
};

/**
 * Resolves the intended portal role from a hostname once custom subdomains
 * (e.g. vendor.chopify.gh, courier.chopify.gh, admin.chopify.gh) are configured.
 */
export function resolveSubdomainRole(hostname: string): PortalRole {
  const host = hostname.toLowerCase();
  if (host.startsWith("vendor.")) return "vendor";
  if (host.startsWith("courier.") || host.startsWith("rider.")) return "courier";
  if (host.startsWith("admin.")) return "admin";
  return "customer";
}

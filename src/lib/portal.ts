import type { PortalRole } from "@/components/chopgate/provider";

export const SUBDOMAIN_ROUTES: Record<
  PortalRole,
  { prefix: string; path: "/" | "/vendor" | "/rider" | "/admin" }
> = {
  customer: { prefix: "app", path: "/" },
  vendor: { prefix: "vendor", path: "/vendor" },
  rider: { prefix: "rider", path: "/rider" },
  admin: { prefix: "admin", path: "/admin" },
};

/**
 * Resolves the intended portal role from a hostname once custom subdomains
 * (e.g. vendor.chopify.gh, rider.chopify.gh, admin.chopify.gh) are configured.
 */
export function resolveSubdomainRole(hostname: string): PortalRole {
  const host = hostname.toLowerCase();
  if (host.startsWith("vendor.")) return "vendor";
  if (host.startsWith("rider.")) return "rider";
  if (host.startsWith("admin.")) return "admin";
  return "customer";
}

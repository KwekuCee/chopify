import type { PortalRole } from "./auth-types";

export type RoleDashboardRoute = "/" | "/courier" | "/vendor" | "/admin";

export function normalizePathname(pathname: string | null | undefined): string {
  const clean = (pathname ?? "/").trim();
  if (!clean || clean === "/") return "/";
  return clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

export function resolveAuthenticatedRole(input: {
  accountRole?: PortalRole | null | undefined;
  adminAuthenticated?: boolean | undefined;
}): PortalRole | null {
  if (input.adminAuthenticated) return "admin";
  if (
    input.accountRole === "courier" ||
    input.accountRole === "vendor" ||
    input.accountRole === "admin" ||
    input.accountRole === "customer"
  ) {
    return input.accountRole;
  }
  return null;
}

export function getRoleHomeRoute(role: PortalRole | null | undefined): RoleDashboardRoute {
  if (role === "courier") return "/courier";
  if (role === "vendor") return "/vendor";
  if (role === "admin") return "/admin";
  return "/";
}

export function getRoleDashboardLoadingLabel(role: PortalRole | null | undefined): string {
  if (role === "courier") return "Opening your courier dashboard…";
  if (role === "vendor") return "Opening your vendor dashboard…";
  if (role === "admin") return "Opening admin dashboard…";
  return "Opening Chopify…";
}

/**
 * Resolves whether an authenticated user landing on the root entry route ("/")
 * should be redirected directly to their role-specific dashboard.
 *
 * - Courier -> "/courier"
 * - Vendor -> "/vendor"
 * - Admin -> "/admin"
 * - Customer / guest -> null (remains on "/", the customer dashboard & kitchens view)
 * - Non-root paths (deep links, legal/help/reset-password, etc.) -> null
 */
export function resolveLandingRedirect(input: {
  pathname: string;
  ready: boolean;
  accountRole?: PortalRole | null | undefined;
  adminAuthenticated?: boolean | undefined;
}): RoleDashboardRoute | null {
  if (!input.ready) return null;
  if (normalizePathname(input.pathname) !== "/") return null;

  const role = resolveAuthenticatedRole({
    accountRole: input.accountRole,
    adminAuthenticated: input.adminAuthenticated,
  });

  if (!role || role === "customer") return null;
  return getRoleHomeRoute(role);
}

/**
 * Prevents flashing the customer kitchens home screen while an already-signed-in
 * courier, vendor, or admin's session is restoring on app launch ("/").
 */
export function shouldHoldRootWhileRestoringRole(input: {
  pathname: string;
  ready: boolean;
  storedRole?: PortalRole | null | undefined;
}): boolean {
  if (input.ready) return false;
  if (normalizePathname(input.pathname) !== "/") return false;
  return (
    input.storedRole === "courier" || input.storedRole === "vendor" || input.storedRole === "admin"
  );
}

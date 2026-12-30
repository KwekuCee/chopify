import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getRoleDashboardLoadingLabel,
  getRoleHomeRoute,
  resolveAuthenticatedRole,
  resolveLandingRedirect,
  shouldHoldRootWhileRestoringRole,
} from "./role-routing";

describe("role-routing helpers", () => {
  it("maps each role to its dedicated home route", () => {
    assert.equal(getRoleHomeRoute("courier"), "/courier");
    assert.equal(getRoleHomeRoute("vendor"), "/vendor");
    assert.equal(getRoleHomeRoute("admin"), "/admin");
    assert.equal(getRoleHomeRoute("customer"), "/");
    assert.equal(getRoleHomeRoute(null), "/");
    assert.equal(getRoleHomeRoute(undefined), "/");
  });

  it("redirects signed-in courier, vendor, and admin accounts away from root /", () => {
    assert.equal(
      resolveLandingRedirect({
        pathname: "/",
        ready: true,
        accountRole: "courier",
        adminAuthenticated: false,
      }),
      "/courier",
    );
    assert.equal(
      resolveLandingRedirect({
        pathname: "/",
        ready: true,
        accountRole: "vendor",
        adminAuthenticated: false,
      }),
      "/vendor",
    );
    assert.equal(
      resolveLandingRedirect({
        pathname: "/",
        ready: true,
        accountRole: null,
        adminAuthenticated: true,
      }),
      "/admin",
    );
  });

  it("keeps signed-in customers and guests on / and never redirects before auth is ready", () => {
    assert.equal(
      resolveLandingRedirect({
        pathname: "/",
        ready: true,
        accountRole: "customer",
        adminAuthenticated: false,
      }),
      null,
    );
    assert.equal(
      resolveLandingRedirect({
        pathname: "/",
        ready: true,
        accountRole: null,
        adminAuthenticated: false,
      }),
      null,
    );
    assert.equal(
      resolveLandingRedirect({
        pathname: "/",
        ready: false,
        accountRole: "courier",
        adminAuthenticated: false,
      }),
      null,
    );
  });

  it("preserves deep links and non-root pages without forced redirection", () => {
    for (const path of [
      "/courier",
      "/vendor",
      "/admin",
      "/privacy",
      "/terms",
      "/help",
      "/orders",
    ]) {
      assert.equal(
        resolveLandingRedirect({
          pathname: path,
          ready: true,
          accountRole: "courier",
          adminAuthenticated: false,
        }),
        null,
      );
    }
  });

  it("holds root rendering only while restoring a stored partner or admin role", () => {
    assert.equal(
      shouldHoldRootWhileRestoringRole({ pathname: "/", ready: false, storedRole: "courier" }),
      true,
    );
    assert.equal(
      shouldHoldRootWhileRestoringRole({ pathname: "/", ready: false, storedRole: "vendor" }),
      true,
    );
    assert.equal(
      shouldHoldRootWhileRestoringRole({ pathname: "/", ready: false, storedRole: "admin" }),
      true,
    );
    assert.equal(
      shouldHoldRootWhileRestoringRole({ pathname: "/", ready: false, storedRole: "customer" }),
      false,
    );
    assert.equal(
      shouldHoldRootWhileRestoringRole({ pathname: "/", ready: true, storedRole: "courier" }),
      false,
    );
    assert.equal(
      shouldHoldRootWhileRestoringRole({
        pathname: "/privacy",
        ready: false,
        storedRole: "courier",
      }),
      false,
    );
  });

  it("resolves authenticated role priority and loading labels cleanly", () => {
    assert.equal(
      resolveAuthenticatedRole({ accountRole: "customer", adminAuthenticated: true }),
      "admin",
    );
    assert.equal(getRoleDashboardLoadingLabel("courier"), "Opening your courier dashboard…");
    assert.equal(getRoleDashboardLoadingLabel("vendor"), "Opening your vendor dashboard…");
    assert.equal(getRoleDashboardLoadingLabel("admin"), "Opening admin dashboard…");
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCookieExpirationStrings,
  buildHardRefreshUrl,
  isChunkLoadErrorMessage,
  isNewAppVersionAvailable,
  isPreservedAuthCookie,
  parseCookieNames,
  shouldCheckForUpdate,
  stripRefreshQueryParam,
} from "../lib/app-update.ts";

test("isNewAppVersionAvailable detects real version mismatches only", () => {
  assert.equal(isNewAppVersionAvailable("build-100", "build-101"), true);
  assert.equal(isNewAppVersionAvailable("dev", "2099-01-01-release"), true);
  assert.equal(isNewAppVersionAvailable("build-100", "build-100"), false);
  assert.equal(isNewAppVersionAvailable("dev", "dev"), false);
  assert.equal(isNewAppVersionAvailable("build-100", "dev"), false);
  assert.equal(isNewAppVersionAvailable("", "build-101"), false);
  assert.equal(isNewAppVersionAvailable("build-100", ""), false);
  assert.equal(isNewAppVersionAvailable(null, "build-101"), false);
  assert.equal(isNewAppVersionAvailable("build-100", undefined), false);
});

test("shouldCheckForUpdate throttles focus checks cleanly", () => {
  assert.equal(shouldCheckForUpdate(0, 10_000, 30_000), true);
  assert.equal(shouldCheckForUpdate(10_000, 25_000, 30_000), false);
  assert.equal(shouldCheckForUpdate(10_000, 40_000, 30_000), true);
  assert.equal(shouldCheckForUpdate(50_000, 40_000, 30_000), true);
});

test("buildHardRefreshUrl appends/replaces _r while preserving query and hash", () => {
  const url = buildHardRefreshUrl(
    "https://chopify.shop/checkout?tab=momo&_r=old#summary",
    "rel-42",
  );
  assert.equal(url, "https://chopify.shop/checkout?tab=momo&_r=rel-42#summary");

  const sanitized = buildHardRefreshUrl("https://chopify.shop/orders", "rel 42!@#");
  assert.equal(sanitized, "https://chopify.shop/orders?_r=rel42");
});

test("stripRefreshQueryParam removes only _r and returns null when absent", () => {
  assert.equal(
    stripRefreshQueryParam("https://chopify.shop/orders?filter=active&_r=rel-42#top"),
    "/orders?filter=active#top",
  );
  assert.equal(stripRefreshQueryParam("https://chopify.shop/orders?_r=rel-42"), "/orders");
  assert.equal(stripRefreshQueryParam("https://chopify.shop/orders?filter=active"), null);
});

test("parseCookieNames validates RFC 6265 names and deduplicates", () => {
  const names = parseCookieNames(
    "sidebar_state=true; chopify_session=abc123; sidebar_state=false; bad\r\nname=1; empty=",
  );
  assert.deepEqual(names, ["sidebar_state", "chopify_session", "empty"]);
  assert.deepEqual(parseCookieNames(""), []);
  assert.deepEqual(parseCookieNames(null), []);
});

test("buildCookieExpirationStrings expands path prefixes and apex domain safely", () => {
  const directives = buildCookieExpirationStrings(
    "sidebar_state=true",
    "www.chopify.shop",
    "/vendors/mama-dee",
  );
  assert.ok(
    directives.some(
      (d) => d === "sidebar_state=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/",
    ),
  );
  assert.ok(directives.some((d) => d.includes("path=/vendors/mama-dee")));
  assert.ok(directives.some((d) => d.includes("domain=.chopify.shop")));

  const localDirectives = buildCookieExpirationStrings("sidebar_state=true", "localhost", "/");
  assert.equal(localDirectives.length, 1);
  assert.equal(localDirectives[0]?.includes("domain="), false);
});

test("isChunkLoadErrorMessage matches dynamic import failures", () => {
  assert.equal(
    isChunkLoadErrorMessage("TypeError: Failed to fetch dynamically imported module: /assets/a.js"),
    true,
  );
  assert.equal(isChunkLoadErrorMessage("ChunkLoadError: Loading chunk 12 failed."), true);
  assert.equal(isChunkLoadErrorMessage("Network timeout"), false);
});

test("isPreservedAuthCookie protects login session cookies during app updates", () => {
  assert.equal(isPreservedAuthCookie("chopify_session"), true);
  assert.equal(isPreservedAuthCookie("sb-xyz-auth-token"), true);
  assert.equal(isPreservedAuthCookie("my_session_id"), true);
  assert.equal(isPreservedAuthCookie("sidebar_state"), false);
  assert.equal(isPreservedAuthCookie("theme"), false);
});

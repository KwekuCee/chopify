import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPasswordResetUrl,
  formatRelativeSessionTime,
  formatSessionLocation,
  isSessionActiveNow,
  maskClientIp,
  maskEmailAddress,
  parseDeviceInfoFromUserAgent,
  sortDeviceSessions,
  validateNewPasswordInput,
  withAvatarCacheKey,
  type DeviceSessionRecord,
} from "./account-sync";

test("withAvatarCacheKey appends version to remote URLs and preserves data URLs", () => {
  const iso = "2026-12-29T03:00:00.000Z";
  assert.equal(
    withAvatarCacheKey("https://example.supabase.co/storage/v1/object/public/avatars/a.webp", iso),
    `https://example.supabase.co/storage/v1/object/public/avatars/a.webp?v=${Date.parse(iso)}`,
  );
  assert.equal(
    withAvatarCacheKey("data:image/webp;base64,AAAA", "2026-12-29T03:00:00.000Z"),
    "data:image/webp;base64,AAAA",
  );
  assert.equal(withAvatarCacheKey("", "123"), "");
});

test("parseDeviceInfoFromUserAgent identifies mobile, tablet, and desktop browsers cleanly", () => {
  const iphone = parseDeviceInfoFromUserAgent(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  );
  assert.equal(iphone.deviceName, "iPhone · Safari");
  assert.equal(iphone.deviceType, "mobile");
  assert.equal(iphone.os, "iOS");

  const android = parseDeviceInfoFromUserAgent(
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
  );
  assert.equal(android.deviceName, "SM-S918B · Chrome");
  assert.equal(android.deviceType, "mobile");
  assert.equal(android.os, "Android");

  const mac = parseDeviceInfoFromUserAgent(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  );
  assert.equal(mac.deviceName, "Mac · Chrome");
  assert.equal(mac.deviceType, "desktop");
});

test("maskClientIp and formatSessionLocation produce safe display labels", () => {
  assert.equal(maskClientIp("154.160.22.91, 10.0.0.1"), "154.160.*.*");
  assert.equal(maskClientIp("::1"), "Local device");
  assert.equal(formatSessionLocation({ city: "Accra", country: "gh" }), "Accra, GH");
  assert.equal(formatSessionLocation({ country: "GH" }), "Ghana");
  assert.equal(formatSessionLocation({}), "Web session");
});

test("sortDeviceSessions places current device first, then active, then signed out", () => {
  const now = Date.parse("2026-12-29T12:00:00.000Z");
  const rows: DeviceSessionRecord[] = [
    {
      id: "old-revoked",
      accountId: "acc-1",
      role: "customer",
      deviceName: "Windows PC · Edge",
      deviceType: "desktop",
      browser: "Edge",
      os: "Windows",
      locationLabel: "Accra, GH",
      ipHint: "154.160.*.*",
      signedInAt: "2026-12-27T10:00:00.000Z",
      lastActiveAt: "2026-12-29T11:59:00.000Z",
      revokedAt: "2026-12-29T11:59:30.000Z",
    },
    {
      id: "other-active",
      accountId: "acc-1",
      role: "customer",
      deviceName: "iPhone · Safari",
      deviceType: "mobile",
      browser: "Safari",
      os: "iOS",
      locationLabel: "Accra, GH",
      ipHint: "154.160.*.*",
      signedInAt: "2026-12-29T08:00:00.000Z",
      lastActiveAt: "2026-12-29T11:58:00.000Z",
      revokedAt: null,
    },
    {
      id: "current-dev",
      accountId: "acc-1",
      role: "customer",
      deviceName: "Mac · Chrome",
      deviceType: "desktop",
      browser: "Chrome",
      os: "macOS",
      locationLabel: "Accra, GH",
      ipHint: "154.160.*.*",
      signedInAt: "2026-12-28T08:00:00.000Z",
      lastActiveAt: "2026-12-29T11:50:00.000Z",
      revokedAt: null,
    },
  ];

  const sorted = sortDeviceSessions(rows, "current-dev", now);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ["current-dev", "other-active", "old-revoked"],
  );
  assert.equal(sorted[0]?.isCurrent, true);
  assert.equal(sorted[1]?.isActiveNow, true);
  assert.equal(isSessionActiveNow(rows[0]!, now), false);
  assert.equal(formatRelativeSessionTime("2026-12-29T11:56:00.000Z", now), "4m ago");
});

test("validateNewPasswordInput enforces minimum length, match, and current password difference", () => {
  assert.equal(
    validateNewPasswordInput({
      newPassword: "short",
      confirmPassword: "short",
    }).ok,
    false,
  );
  assert.equal(
    validateNewPasswordInput({
      newPassword: "newPassword123",
      confirmPassword: "different123",
    }).ok,
    false,
  );
  assert.equal(
    validateNewPasswordInput({
      currentPassword: "samePassword1",
      newPassword: "samePassword1",
      confirmPassword: "samePassword1",
      requireCurrentPassword: true,
    }).ok,
    false,
  );
  assert.equal(
    validateNewPasswordInput({
      currentPassword: "oldPassword1",
      newPassword: "newPassword123",
      confirmPassword: "newPassword123",
      requireCurrentPassword: true,
    }).ok,
    true,
  );
});

test("buildPasswordResetUrl and maskEmailAddress format reset links and masked emails safely", () => {
  assert.equal(
    buildPasswordResetUrl("https://chopify.shop/", "abc_123"),
    "https://chopify.shop/reset-password?token=abc_123",
  );
  assert.equal(maskEmailAddress("essilfiem3@gmail.com"), "es***3@gmail.com");
});

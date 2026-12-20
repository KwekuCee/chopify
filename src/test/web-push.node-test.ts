import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildWebPushPayload,
  isValidPushEndpointUrl,
  maskPushEndpoint,
  safeNotificationUrl,
  urlBase64ToUint8Array,
  validatePushSubscriptionInput,
} from "../lib/web-push.ts";

describe("isValidPushEndpointUrl", () => {
  it("accepts official HTTPS browser push relays", () => {
    assert.equal(isValidPushEndpointUrl("https://fcm.googleapis.com/fcm/send/abc123"), true);
    assert.equal(
      isValidPushEndpointUrl("https://updates.push.services.mozilla.com/wpush/v2/token"),
      true,
    );
    assert.equal(isValidPushEndpointUrl("https://web.push.apple.com/QWERTY123"), true);
    assert.equal(isValidPushEndpointUrl("https://wns2-par02p.notify.windows.com/w/?token=1"), true);
    assert.equal(isValidPushEndpointUrl("https://android.googleapis.com/gcm/send/xyz"), true);
    assert.equal(isValidPushEndpointUrl("https://eu.push.samsungosp.com/token"), true);
    assert.equal(isValidPushEndpointUrl("https://eu.push.opera.com/token"), true);
  });

  it("rejects HTTP, localhost, private/IP hosts, credentials, non-443 ports, and unknown hosts", () => {
    assert.equal(isValidPushEndpointUrl("http://fcm.googleapis.com/fcm/send/abc"), false);
    assert.equal(isValidPushEndpointUrl("https://localhost/push"), false);
    assert.equal(isValidPushEndpointUrl("https://127.0.0.1/push"), false);
    assert.equal(isValidPushEndpointUrl("https://169.254.169.254/latest/meta-data"), false);
    assert.equal(isValidPushEndpointUrl("https://[::1]/push"), false);
    assert.equal(
      isValidPushEndpointUrl("https://user:pass@fcm.googleapis.com/fcm/send/abc"),
      false,
    );
    assert.equal(isValidPushEndpointUrl("https://fcm.googleapis.com:8443/fcm/send/abc"), false);
    assert.equal(isValidPushEndpointUrl("https://evil.example.com/push"), false);
    assert.equal(isValidPushEndpointUrl("https://storage.googleapis.com/bucket/object"), false);
    assert.equal(isValidPushEndpointUrl("not-a-url"), false);
    assert.equal(isValidPushEndpointUrl(""), false);
  });
});

describe("validatePushSubscriptionInput", () => {
  const validP256dh =
    "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM";
  const validAuth = "tBHItJI5svbpez7KI4CCXg";

  it("accepts a valid browser subscription object", () => {
    const result = validatePushSubscriptionInput({
      endpoint: "https://fcm.googleapis.com/fcm/send/test-endpoint-123456",
      keys: { p256dh: validP256dh, auth: validAuth },
      userAgent: "Mozilla/5.0 TestBrowser",
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(
        result.value.endpoint,
        "https://fcm.googleapis.com/fcm/send/test-endpoint-123456",
      );
      assert.equal(result.value.keys.p256dh, validP256dh);
      assert.equal(result.value.keys.auth, validAuth);
      assert.equal(result.value.userAgent, "Mozilla/5.0 TestBrowser");
    }
  });

  it("rejects malformed payloads, bad endpoints, and invalid keys", () => {
    assert.equal(validatePushSubscriptionInput(null).ok, false);
    assert.equal(validatePushSubscriptionInput([]).ok, false);
    assert.equal(
      validatePushSubscriptionInput({
        endpoint: "https://attacker.example/hook",
        keys: { p256dh: validP256dh, auth: validAuth },
      }).ok,
      false,
    );
    assert.equal(
      validatePushSubscriptionInput({
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        keys: { p256dh: "too-short", auth: validAuth },
      }).ok,
      false,
    );
    assert.equal(
      validatePushSubscriptionInput({
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        keys: { p256dh: validP256dh, auth: "bad auth!" },
      }).ok,
      false,
    );
  });
});

describe("maskPushEndpoint", () => {
  it("masks the bulk of the endpoint path and handles invalid URLs", () => {
    assert.equal(
      maskPushEndpoint("https://fcm.googleapis.com/fcm/send/very-secret-token-12345678"),
      "fcm.googleapis.com/…12345678",
    );
    assert.equal(maskPushEndpoint("invalid"), "push-device");
  });
});

describe("safeNotificationUrl", () => {
  it("allows relative app routes and blocks external or javascript URLs", () => {
    assert.equal(safeNotificationUrl("/orders"), "/orders");
    assert.equal(safeNotificationUrl("/vendor?tab=orders"), "/vendor?tab=orders");
    assert.equal(safeNotificationUrl(undefined), "/orders");
    assert.equal(safeNotificationUrl("https://evil.com/phish"), "/orders");
    assert.equal(safeNotificationUrl("//evil.com/phish"), "/orders");
    assert.equal(safeNotificationUrl("javascript:alert(1)"), "/orders");
  });
});

describe("buildWebPushPayload", () => {
  it("serializes sanitized JSON with defaults", () => {
    const raw = buildWebPushPayload({
      title: "Order ready",
      body: "Your food is ready for pickup",
      url: "https://evil.example/redirect",
      tag: "order-1",
    });
    const parsed = JSON.parse(raw) as { title: string; body: string; url: string; tag: string };
    assert.equal(parsed.title, "Order ready");
    assert.equal(parsed.body, "Your food is ready for pickup");
    assert.equal(parsed.url, "/orders");
    assert.equal(parsed.tag, "order-1");
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes URL-safe base64 VAPID keys into bytes", () => {
    const bytes = urlBase64ToUint8Array("AQAB");
    assert.deepEqual(Array.from(bytes), [1, 0, 1]);
  });
});

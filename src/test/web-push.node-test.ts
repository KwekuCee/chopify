import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCourierOrderAlertPushPayload,
  buildOrderTrackingPushPayload,
  buildVendorOrderAlertPushPayload,
  buildWebPushPayload,
  COURIER_STANDBY_TAG,
  getCourierOrderAlertTag,
  getOrderTrackingTag,
  getVendorOrderAlertTag,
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

describe("order tracking persistent notifications", () => {
  it("shares one exact tag across every stage so notifications update in-place", () => {
    const tag = getOrderTrackingTag("CH-1042");
    assert.equal(tag, "order-track-ch-1042");

    const placed = buildOrderTrackingPushPayload({
      orderNumber: "CH-1042",
      stage: "placed",
      vendorName: "Mama Tee Kitchen",
      dropPoint: "Main Gate",
      handoverCode: "4829",
    });
    const cooking = buildOrderTrackingPushPayload({
      orderNumber: "CH-1042",
      stage: "preparing",
      vendorName: "Mama Tee Kitchen",
      dropPoint: "Main Gate",
      handoverCode: "4829",
    });
    const delivered = buildOrderTrackingPushPayload({
      orderNumber: "CH-1042",
      stage: "delivered",
      vendorName: "Mama Tee Kitchen",
      dropPoint: "Main Gate",
      handoverCode: "4829",
    });
    const cancelled = buildOrderTrackingPushPayload({
      orderNumber: "CH-1042",
      stage: "cancelled",
      vendorName: "Mama Tee Kitchen",
      dropPoint: "Main Gate",
      handoverCode: "4829",
    });

    assert.equal(placed.tag, tag);
    assert.equal(cooking.tag, tag);
    assert.equal(delivered.tag, tag);
    assert.equal(cancelled.tag, tag);

    assert.equal(placed.requireInteraction, true);
    assert.equal(cooking.requireInteraction, true);
    assert.equal(cooking.renotify, true);
    assert.match(cooking.body, /■■□□□/);
    assert.equal(placed.url, "/orders?order=CH-1042");

    assert.equal(delivered.requireInteraction, false);
    assert.equal(delivered.clearOnClose, true);
    assert.match(delivered.body, /Chopified/);
    assert.equal(cancelled.clearOnClose, true);
    assert.equal(cancelled.requireInteraction, false);
  });

  it("serializes and clamps persistent flags safely in buildWebPushPayload", () => {
    const raw = buildWebPushPayload({
      title: "Order ready",
      body: "Your food is ready for pickup",
      url: "https://evil.example/redirect",
      tag: "order-track-ch-1042",
      requireInteraction: true,
      renotify: true,
      clearOnClose: true,
      autoCloseMs: 999999,
      actions: [
        { action: "track", title: "Track order" },
        { action: "dismiss", title: "Clear" },
        { action: "extra", title: "Dropped" },
      ],
    });
    const parsed = JSON.parse(raw) as {
      title: string;
      body: string;
      url: string;
      tag: string;
      requireInteraction: boolean;
      renotify: boolean;
      clearOnClose: boolean;
      autoCloseMs: number;
      actions: Array<{ action: string; title: string }>;
    };
    assert.equal(parsed.url, "/orders");
    assert.equal(parsed.requireInteraction, true);
    assert.equal(parsed.renotify, true);
    assert.equal(parsed.clearOnClose, true);
    assert.equal(parsed.autoCloseMs, 25000);
    assert.equal(parsed.actions.length, 2);
  });
});

describe("vendor persistent urgent order alerts", () => {
  it("uses one stable tag across new, receipt_uploaded, accepted, and cancelled stages", () => {
    const tag = getVendorOrderAlertTag("CH-2055");
    assert.equal(tag, "vendor-order-ch-2055");

    const newOrder = buildVendorOrderAlertPushPayload({
      orderNumber: "CH-2055",
      stage: "new",
      itemsSummary: "2x Jollof Rice",
      foodTotalPesewas: 7000,
      paidLabel: "KoraPay Paid",
    });
    const receipt = buildVendorOrderAlertPushPayload({
      orderNumber: "CH-2055",
      stage: "receipt_uploaded",
      foodTotalPesewas: 7000,
      customerName: "Kofi",
    });
    const accepted = buildVendorOrderAlertPushPayload({
      orderNumber: "CH-2055",
      stage: "accepted",
    });
    const cancelled = buildVendorOrderAlertPushPayload({
      orderNumber: "CH-2055",
      stage: "cancelled",
    });

    assert.equal(newOrder.tag, tag);
    assert.equal(receipt.tag, tag);
    assert.equal(accepted.tag, tag);
    assert.equal(cancelled.tag, tag);

    assert.equal(newOrder.requireInteraction, true);
    assert.equal(newOrder.urgent, true);
    assert.equal(newOrder.repeatAlert, true);
    assert.equal(newOrder.renotify, true);
    assert.equal(newOrder.url, "/vendor");
    assert.match(newOrder.body, /GH¢70\.00/);
    assert.match(newOrder.body, /KoraPay Paid/);

    assert.equal(receipt.urgent, true);
    assert.equal(receipt.repeatAlert, true);

    assert.equal(accepted.stopAlert, true);
    assert.equal(accepted.clearOnClose, true);
    assert.equal(accepted.requireInteraction, false);

    assert.equal(cancelled.stopAlert, true);
    assert.equal(cancelled.clearOnClose, true);
  });

  it("serializes urgent, repeatAlert, stopAlert, and orderNumber safely", () => {
    const raw = buildWebPushPayload(
      buildVendorOrderAlertPushPayload({
        orderNumber: "CH-2055",
        stage: "new",
        itemsSummary: "1x Waakye",
        foodTotalPesewas: 4500,
      }),
    );
    const parsed = JSON.parse(raw) as {
      orderNumber?: string;
      urgent?: boolean;
      repeatAlert?: boolean;
      stopAlert?: boolean;
      requireInteraction?: boolean;
      url?: string;
    };
    assert.equal(parsed.orderNumber, "CH-2055");
    assert.equal(parsed.urgent, true);
    assert.equal(parsed.repeatAlert, true);
    assert.equal(parsed.stopAlert, false);
    assert.equal(parsed.requireInteraction, true);
    assert.equal(parsed.url, "/vendor");
  });
});

describe("courier persistent standby & ready-for-delivery alerts", () => {
  it("shares one stable tag across ready, claimed, and cancelled courier stages", () => {
    assert.equal(COURIER_STANDBY_TAG, "chopify-courier-standby");
    const tag = getCourierOrderAlertTag("CH-8812");
    assert.equal(tag, "courier-order-ch-8812");

    const ready = buildCourierOrderAlertPushPayload({
      orderNumber: "CH-8812",
      stage: "ready",
      vendorName: "Mama Tee Kitchen",
      vendorLocation: "Osu",
      dropTypeLabel: "Gate handover",
      deliveryFeePesewas: 800,
    });
    const claimed = buildCourierOrderAlertPushPayload({
      orderNumber: "CH-8812",
      stage: "claimed",
    });
    const cancelled = buildCourierOrderAlertPushPayload({
      orderNumber: "CH-8812",
      stage: "cancelled",
    });

    assert.equal(ready.tag, tag);
    assert.equal(ready.urgent, true);
    assert.equal(ready.repeatAlert, true);
    assert.equal(ready.requireInteraction, true);
    assert.equal(ready.url, "/courier?order=CH-8812");
    assert.match(ready.body, /GH¢8\.00/);

    assert.equal(claimed.tag, tag);
    assert.equal(claimed.stopAlert, true);
    assert.equal(claimed.clearOnClose, true);
    assert.equal(cancelled.tag, tag);
    assert.equal(cancelled.stopAlert, true);
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes URL-safe base64 VAPID keys into bytes", () => {
    const bytes = urlBase64ToUint8Array("AQAB");
    assert.deepEqual(Array.from(bytes), [1, 0, 1]);
  });
});

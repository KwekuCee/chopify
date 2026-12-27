import assert from "node:assert/strict";
import test from "node:test";
import {
  isPushNotificationDelivered,
  shouldSendSmsFallback,
  shouldUsePushFirstWithSmsFallback,
} from "./notification-routing.ts";

test("uses push-first routing only for transit and gate arrival alerts", () => {
  assert.equal(shouldUsePushFirstWithSmsFallback("picked_up"), true);
  assert.equal(shouldUsePushFirstWithSmsFallback("at_gate"), true);
  assert.equal(shouldUsePushFirstWithSmsFallback("preparing"), false);
  assert.equal(shouldUsePushFirstWithSmsFallback("ready"), false);
  assert.equal(shouldUsePushFirstWithSmsFallback("delivered"), false);
});

test("detects delivered web push accurately", () => {
  assert.equal(isPushNotificationDelivered({ channel: "web_push", sentCount: 1 }), true);
  assert.equal(isPushNotificationDelivered({ channel: "web_push", sentCount: 0 }), false);
  assert.equal(isPushNotificationDelivered({ channel: "preview", sentCount: 1 }), false);
  assert.equal(isPushNotificationDelivered(null), false);
});

test("skips SMS fallback when push-first notification succeeded", () => {
  assert.equal(
    shouldSendSmsFallback({ pushFirst: true, pushDelivered: true, hasTargetPhone: true }),
    false,
  );
  assert.equal(
    shouldSendSmsFallback({ pushFirst: true, pushDelivered: false, hasTargetPhone: true }),
    true,
  );
  assert.equal(
    shouldSendSmsFallback({ pushFirst: true, pushDelivered: false, hasTargetPhone: false }),
    false,
  );
});

test("always sends SMS/WhatsApp for non push-first stages when phone exists", () => {
  assert.equal(
    shouldSendSmsFallback({ pushFirst: false, pushDelivered: true, hasTargetPhone: true }),
    true,
  );
  assert.equal(
    shouldSendSmsFallback({ pushFirst: false, pushDelivered: false, hasTargetPhone: false }),
    false,
  );
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { maskRecipientValue } from "../lib/notifications-log.server.ts";

describe("maskRecipientValue", () => {
  it("masks email addresses while preserving domain", () => {
    assert.equal(maskRecipientValue("customer@chopify.shop"), "cu***@chopify.shop");
    assert.equal(maskRecipientValue("a@example.com"), "a***@example.com");
  });

  it("masks Ghanaian phone numbers without exposing full digits", () => {
    assert.equal(maskRecipientValue("+233245551234"), "+233***234");
    assert.equal(maskRecipientValue("0245551234"), "0245***234");
  });

  it("handles blank and short identifiers safely", () => {
    assert.equal(maskRecipientValue("   "), "unknown");
    assert.equal(maskRecipientValue("fcm-device"), "fcm-device");
  });
});

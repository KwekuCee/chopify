import test from "node:test";
import assert from "node:assert/strict";
import { toUserErrorMessage } from "./user-errors";
import {
  clearAllFormDrafts,
  clearFormDraft,
  isSensitiveDraftField,
  loadFormDraft,
  sanitizeDraftPayload,
  saveFormDraft,
  type StorageLike,
} from "./form-draft";
import {
  createClientIdempotencyKey,
  IdempotencyStore,
  normalizeIdempotencyKey,
} from "./idempotency";
import { computeKeyboardInset } from "./keyboard-viewport";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

// ---------------------------------------------------------------------------
// 1. Raw Error Sanitization
// ---------------------------------------------------------------------------

test("toUserErrorMessage hides Postgres, PostgREST, stack traces, and undefined/null", () => {
  const cases: Array<[unknown, string | undefined, "general" | "payment" | "order"]> = [
    [new Error('duplicate key value violates unique constraint "orders_pkey"'), undefined, "order"],
    [new Error("PGRST204: Could not find the column in schema cache"), undefined, "general"],
    [
      new Error("TypeError: Cannot read properties of undefined (reading 'id')"),
      undefined,
      "general",
    ],
    [new Error("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON"), undefined, "payment"],
    [new Error("undefined"), undefined, "general"],
    [new Error("null"), undefined, "general"],
    [null, undefined, "general"],
    [undefined, undefined, "payment"],
    [
      new Error("Error: boom\n    at placeOrder (/src/lib/ops.server.ts:2610:11)"),
      undefined,
      "order",
    ],
    [new Error("SUPABASE_SERVICE_ROLE_KEY is missing"), undefined, "general"],
  ];

  for (const [err, fallback, ctx] of cases) {
    const msg = toUserErrorMessage(err, fallback, ctx);
    assert.ok(msg.length > 10, `expected helpful message for ${String(err)}`);
    assert.equal(/PGRST|constraint|TypeError|undefined|null|stack|SUPABASE/i.test(msg), false, msg);
  }
});

test("toUserErrorMessage maps network and timeout errors to actionable guidance", () => {
  const netMsg = toUserErrorMessage(new TypeError("Failed to fetch"));
  assert.match(netMsg, /internet connection/i);

  const timeoutPayMsg = toUserErrorMessage(new Error("Request timed out"), undefined, "payment");
  assert.match(timeoutPayMsg, /Verify payment/i);
});

test("toUserErrorMessage preserves clean user-facing domain messages", () => {
  const msg = toUserErrorMessage(
    new Error("Enter your office building, floor, and room (e.g. Job 600, 4th Floor)."),
    undefined,
    "order",
  );
  assert.equal(msg, "Enter your office building, floor, and room (e.g. Job 600, 4th Floor).");
});

// ---------------------------------------------------------------------------
// 2. Form Draft Persistence & Sensitive Data Exclusion
// ---------------------------------------------------------------------------

test("sanitizeDraftPayload strips passwords, OTPs, PINs, card numbers, and secrets", () => {
  assert.equal(isSensitiveDraftField("password"), true);
  assert.equal(isSensitiveDraftField("confirmPassword"), true);
  assert.equal(isSensitiveDraftField("otpCode"), true);
  assert.equal(isSensitiveDraftField("handoverPin"), true);
  assert.equal(isSensitiveDraftField("cardNumber"), true);
  assert.equal(isSensitiveDraftField("cvv"), true);
  assert.equal(isSensitiveDraftField("officeAddress"), false);
  assert.equal(isSensitiveDraftField("senderEmail"), false);

  const clean = sanitizeDraftPayload({
    fullName: "Kwame Mensah",
    phone: "024 123 4567",
    password: "SuperSecretPassword123!",
    confirmPassword: "SuperSecretPassword123!",
    otp: ["1", "2", "3", "4", "5", "6"],
    cardCvv: "999",
    nested: {
      officeAddress: "Job 600, 4th Floor",
      momoPin: "1234",
    },
  });

  assert.equal(clean.fullName, "Kwame Mensah");
  assert.equal(clean.phone, "024 123 4567");
  assert.equal("password" in clean, false);
  assert.equal("confirmPassword" in clean, false);
  assert.equal("otp" in clean, false);
  assert.equal("cardCvv" in clean, false);
  assert.deepEqual(clean.nested, { officeAddress: "Job 600, 4th Floor" });
});

test("saveFormDraft / loadFormDraft / clearFormDraft / clearAllFormDrafts work cleanly", () => {
  const storage = createMemoryStorage();
  storage.setItem("unrelated_setting", "keep-me");

  saveFormDraft(
    "checkout",
    {
      officeAddress: "Ministry of Finance, Room 204",
      deliveryContactPhone: "0241112222",
      password: "never-store-this",
    },
    storage,
  );
  saveFormDraft("support_modal", { subject: "Late order", message: "Checking status" }, storage);

  const loaded = loadFormDraft<{ officeAddress: string; password?: string }>("checkout", storage);
  assert.equal(loaded?.officeAddress, "Ministry of Finance, Room 204");
  assert.equal(loaded?.password, undefined);

  clearFormDraft("checkout", storage);
  assert.equal(loadFormDraft("checkout", storage), null);
  assert.ok(loadFormDraft("support_modal", storage));

  const clearedCount = clearAllFormDrafts(storage);
  assert.equal(clearedCount, 1);
  assert.equal(loadFormDraft("support_modal", storage), null);
  assert.equal(storage.getItem("unrelated_setting"), "keep-me");
});

// ---------------------------------------------------------------------------
// 3. Server & Client Idempotency Deduplication
// ---------------------------------------------------------------------------

test("IdempotencyStore deduplicates concurrent & repeated calls with the same key and retries after error", async () => {
  const store = new IdempotencyStore({ ttlMs: 60_000 });
  const key = createClientIdempotencyKey("order");
  assert.ok(normalizeIdempotencyKey(key));

  let runs = 0;
  const slowOrder = async () => {
    runs += 1;
    await new Promise((r) => setTimeout(r, 25));
    return { orderId: `ord_${runs}` };
  };

  // Concurrent double-tap with identical idempotency key executes only once
  const [first, second] = await Promise.all([
    store.run("place_order", key, slowOrder),
    store.run("place_order", key, slowOrder),
  ]);
  assert.equal(runs, 1);
  assert.deepEqual(first, { orderId: "ord_1" });
  assert.deepEqual(second, { orderId: "ord_1" });

  // Replay within TTL returns cached result without creating duplicate
  const replay = await store.run("place_order", key, slowOrder);
  assert.equal(runs, 1);
  assert.deepEqual(replay, { orderId: "ord_1" });

  // Failed attempt evicts the key so retry succeeds cleanly
  const retryKey = createClientIdempotencyKey("order_retry");
  let attempts = 0;
  await assert.rejects(
    store.run("place_order", retryKey, async () => {
      attempts += 1;
      throw new Error("Transient failure");
    }),
    /Transient failure/,
  );

  const recovered = await store.run("place_order", retryKey, async () => {
    attempts += 1;
    return { orderId: "ord_recovered" };
  });
  assert.equal(attempts, 2);
  assert.deepEqual(recovered, { orderId: "ord_recovered" });
});

// ---------------------------------------------------------------------------
// 4. Mobile Keyboard Inset Calculation
// ---------------------------------------------------------------------------

test("computeKeyboardInset detects soft keyboard height and ignores small browser bar jitter", () => {
  assert.equal(computeKeyboardInset({ innerHeight: 844, visualHeight: 844, offsetTop: 0 }), 0);
  assert.equal(computeKeyboardInset({ innerHeight: 844, visualHeight: 800, offsetTop: 0 }), 0);
  assert.equal(computeKeyboardInset({ innerHeight: 844, visualHeight: 520, offsetTop: 0 }), 324);
  assert.equal(computeKeyboardInset({ innerHeight: 667, visualHeight: 380, offsetTop: 20 }), 267);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BLUE_GATE_BACKUP_MINUTES,
  BLUE_GATE_PREALERT_WINDOW_MINUTES,
  BLUE_GATE_REALERT_MINUTES,
  computeBlueGateAlertTiming,
  computeDailyOnSiteExpiry,
  evaluateBlueGateEscalation,
  isOnSiteCheckInActive,
  redactBlueGatePickupForCourier,
  redactOrderForCourier,
  withClaimLock,
} from "./blue-gate-dispatch.ts";

test("PIN redaction always strips handoverCode for couriers without mutating source", () => {
  const order = { id: "ord-1", handoverCode: "4821", customerName: "Ama" };
  const redactedOrder = redactOrderForCourier(order);
  assert.equal(redactedOrder.handoverCode, "");
  assert.equal(order.handoverCode, "4821");

  const pickup = { id: "bg-1", handoverCode: "9034", itemDescription: "Lunch bag" };
  const redactedPickup = redactBlueGatePickupForCourier(pickup);
  assert.equal(redactedPickup.handoverCode, "");
  assert.equal(pickup.handoverCode, "9034");
});

test("daily on-site check-in expires at end of current GMT day", () => {
  const morning = new Date("2026-12-26T08:15:00.000Z");
  const expiry = computeDailyOnSiteExpiry(morning);
  assert.equal(expiry, "2026-12-26T23:59:59.999Z");

  assert.equal(isOnSiteCheckInActive(expiry, Date.parse("2026-12-26T18:00:00.000Z")), true);
  assert.equal(isOnSiteCheckInActive(expiry, Date.parse("2026-12-27T00:00:00.000Z")), false);
  assert.equal(isOnSiteCheckInActive(null, Date.parse("2026-12-26T18:00:00.000Z")), false);
  assert.equal(isOnSiteCheckInActive("invalid", Date.parse("2026-12-26T18:00:00.000Z")), false);
});

test("15-minute ETA pre-alert schedules alerts cleanly", () => {
  const created = "2026-12-26T12:00:00.000Z";
  const near = computeBlueGateAlertTiming(BLUE_GATE_PREALERT_WINDOW_MINUTES, created);
  assert.equal(near.shouldAlertNow, true);
  assert.equal(near.alertScheduledAt, created);

  const imminent = computeBlueGateAlertTiming(5, created);
  assert.equal(imminent.shouldAlertNow, true);

  const far = computeBlueGateAlertTiming(35, created);
  assert.equal(far.shouldAlertNow, false);
  assert.equal(far.alertScheduledAt, "2026-12-26T12:20:00.000Z");
});

test("escalation fires initial alert at window, re-alert at 3m, backup at 7m, and resets on release", () => {
  const base = Date.parse("2026-12-26T12:00:00.000Z");
  const pickup = {
    status: "open",
    assignedCourierId: null as string | null,
    createdAt: "2026-12-26T12:00:00.000Z",
    alertScheduledAt: "2026-12-26T12:15:00.000Z",
    initialAlertSentAt: null as string | null,
    realertSentAt: null as string | null,
    backupAlertSentAt: null as string | null,
    lastReleasedAt: null as string | null,
  };

  assert.equal(evaluateBlueGateEscalation(pickup, base + 10 * 60_000), "none");
  assert.equal(evaluateBlueGateEscalation(pickup, base + 15 * 60_000), "initial_alert");

  pickup.initialAlertSentAt = "2026-12-26T12:15:00.000Z";
  assert.equal(
    evaluateBlueGateEscalation(pickup, base + (15 + BLUE_GATE_REALERT_MINUTES - 1) * 60_000),
    "none",
  );
  assert.equal(
    evaluateBlueGateEscalation(pickup, base + (15 + BLUE_GATE_REALERT_MINUTES) * 60_000),
    "realert",
  );

  pickup.realertSentAt = "2026-12-26T12:18:00.000Z";
  assert.equal(
    evaluateBlueGateEscalation(pickup, base + (15 + BLUE_GATE_BACKUP_MINUTES - 1) * 60_000),
    "none",
  );
  assert.equal(
    evaluateBlueGateEscalation(pickup, base + (15 + BLUE_GATE_BACKUP_MINUTES) * 60_000),
    "backup",
  );

  pickup.backupAlertSentAt = "2026-12-26T12:22:00.000Z";
  assert.equal(evaluateBlueGateEscalation(pickup, base + 30 * 60_000), "none");

  // Once released, deadline restarts from lastReleasedAt.
  pickup.lastReleasedAt = "2026-12-26T12:25:00.000Z";
  pickup.realertSentAt = null;
  pickup.backupAlertSentAt = null;
  assert.equal(evaluateBlueGateEscalation(pickup, base + 27 * 60_000), "none");
  assert.equal(evaluateBlueGateEscalation(pickup, base + 28 * 60_000), "realert");
  assert.equal(evaluateBlueGateEscalation(pickup, base + 32 * 60_000), "backup");

  // Claimed pickups never escalate.
  pickup.assignedCourierId = "courier-1";
  pickup.status = "accepted";
  assert.equal(evaluateBlueGateEscalation(pickup, base + 40 * 60_000), "none");
});

test("withClaimLock serializes concurrent claim attempts so only one courier wins", async () => {
  let claimedBy: string | null = null;
  const attempt = (courierId: string) =>
    withClaimLock("bg-race-1", async () => {
      if (claimedBy) return { ok: false, winner: claimedBy };
      await new Promise((resolve) => setTimeout(resolve, 25));
      claimedBy = courierId;
      return { ok: true, winner: courierId };
    });

  const [a, b] = await Promise.all([attempt("courier-a"), attempt("courier-b")]);
  const winners = [a, b].filter((r) => r.ok);
  assert.equal(winners.length, 1);
  assert.equal(a.winner, b.winner);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  buildExternalGoogleMapsUrl,
  calculateDistanceDeliveryFeePesewas,
  computeBearingDegrees,
  computePrepCountdown,
  DISTANCE_PRICING_PRESETS,
  estimateFallbackEta,
  formatGpsFreshness,
  haversineMeters,
  interpolateLatLng,
  isMapsQuotaError,
  isValidCoord,
  resolveTrackingRouteLeg,
  shouldBroadcastCourierGps,
  toValidLatLng,
} from "./live-tracking";

test("isValidCoord validates bounds and rejects null-island and NaN", () => {
  assert.equal(isValidCoord(5.5602, -0.1818), true);
  assert.equal(isValidCoord(0, 0), false);
  assert.equal(isValidCoord(91, 0), false);
  assert.equal(isValidCoord(5.5, -181), false);
  assert.equal(isValidCoord(Number.NaN, -0.18), false);
  assert.deepEqual(toValidLatLng(5.56, -0.18), { lat: 5.56, lng: -0.18 });
  assert.equal(toValidLatLng(null, -0.18), null);
});

test("haversineMeters computes Accra Osu-to-Parliament distance accurately", () => {
  const osu = { lat: 5.5602, lng: -0.1818 };
  const parliament = { lat: 5.5561, lng: -0.1969 };
  const meters = haversineMeters(osu, parliament);
  assert.ok(meters > 1500 && meters < 2000, `expected ~1730m, got ${meters}`);
});

test("shouldBroadcastCourierGps supports 1-2s live updates while throttling stationary noise", () => {
  const start = { lat: 5.5602, lng: -0.1818 };
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: null,
      lastSentAtMs: 0,
      nextCoords: start,
      nowMs: 1000,
    }),
    true,
  );
  // 800ms later even with movement -> throttled by 1.5s minIntervalMs
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: { lat: 5.5612, lng: -0.1818 },
      nowMs: 1800,
    }),
    false,
  );
  // 2 seconds later with <3m drift -> throttled by 5m minDistanceMeters
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: { lat: 5.56021, lng: -0.1818 },
      nowMs: 3000,
    }),
    false,
  );
  // 2 seconds later with ~110m movement -> broadcasts immediately for smooth live tracking
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: { lat: 5.5612, lng: -0.1818 },
      nowMs: 3000,
    }),
    true,
  );
  // 12 seconds later even stationary -> idle heartbeat broadcasts
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: start,
      nowMs: 13000,
    }),
    true,
  );
});

test("computeBearingDegrees and interpolateLatLng smoothly track rider direction and glide", () => {
  const east = computeBearingDegrees({ lat: 5.56, lng: -0.19 }, { lat: 5.56, lng: -0.18 });
  assert.ok(east > 85 && east < 95, `expected ~90 deg East, got ${east}`);
  const west = computeBearingDegrees({ lat: 5.56, lng: -0.18 }, { lat: 5.56, lng: -0.19 });
  assert.ok(west > 265 && west < 275, `expected ~270 deg West, got ${west}`);

  const mid = interpolateLatLng({ lat: 5.56, lng: -0.18 }, { lat: 5.58, lng: -0.2 }, 0.5);
  assert.ok(Math.abs(mid.lat - 5.57) < 1e-6);
  assert.ok(Math.abs(mid.lng - -0.19) < 1e-6);
});

test("computePrepCountdown starts strictly on preparing status and triggers ready-due at zero", () => {
  const startMs = 1_700_000_000_000;
  const createdAt = new Date(startMs).toISOString();
  const prepStartedAt = new Date(startMs + 2 * 60_000).toISOString();

  // Accepted (not yet preparing) -> inactive
  const accepted = computePrepCountdown({
    status: "accepted",
    createdAt,
    updatedAt: createdAt,
    prepMinutes: 25,
    nowMs: startMs + 5 * 60_000,
  });
  assert.equal(accepted.active, false);

  // 10 minutes 15 seconds into a 25-minute prep window -> 14:45 remaining
  const mid = computePrepCountdown({
    status: "preparing",
    createdAt,
    updatedAt: prepStartedAt,
    prepMinutes: 25,
    nowMs: startMs + 2 * 60_000 + 10 * 60_000 + 15_000,
  });
  assert.equal(mid.active, true);
  assert.equal(mid.remainingLabel, "14:45");
  assert.equal(mid.remainingMinutes, 14);
  assert.equal(mid.remainingSecondsPart, 45);
  assert.equal(mid.progressPercent, 41);
  assert.equal(mid.isReadyDue, false);

  // 26 minutes into a 25-minute prep window -> 00:00 and isReadyDue = true
  const done = computePrepCountdown({
    status: "preparing",
    createdAt,
    updatedAt: prepStartedAt,
    prepMinutes: 25,
    nowMs: startMs + 2 * 60_000 + 26 * 60_000,
  });
  assert.equal(done.active, true);
  assert.equal(done.remainingLabel, "00:00");
  assert.equal(done.remainingMinutes, 0);
  assert.equal(done.remainingSecondsPart, 0);
  assert.equal(done.isReadyDue, true);

  // Already picked_up -> inactive
  const shipped = computePrepCountdown({
    status: "picked_up",
    createdAt,
    updatedAt: prepStartedAt,
    prepMinutes: 25,
    nowMs: startMs + 5 * 60_000,
  });
  assert.equal(shipped.active, false);
});

test("resolveTrackingRouteLeg picks courier->kitchen pre-pickup and courier->drop post-pickup", () => {
  const kitchen = { lat: 5.5602, lng: -0.1818 };
  const drop = { lat: 5.5561, lng: -0.1969 };
  const gate = { lat: 5.5572, lng: -0.1955 };
  const rider = { lat: 5.562, lng: -0.185 };

  const prePickup = resolveTrackingRouteLeg({
    status: "preparing",
    kitchenPoint: kitchen,
    dropPoint: drop,
    liveCourierCoords: rider,
    vendorName: "Mike's Diner",
  });
  assert.equal(prePickup.headingToKitchen, true);
  assert.deepEqual(prePickup.origin, rider);
  assert.deepEqual(prePickup.destination, kitchen);

  const enRoute = resolveTrackingRouteLeg({
    status: "picked_up",
    dispatchTier: "direct_outside",
    kitchenPoint: kitchen,
    dropPoint: drop,
    liveCourierCoords: rider,
    vendorName: "Mike's Diner",
  });
  assert.equal(enRoute.headingToKitchen, false);
  assert.equal(enRoute.travelMode, "TWO_WHEELER");
  assert.deepEqual(enRoute.origin, rider);
  assert.deepEqual(enRoute.destination, drop);

  const footLeg = resolveTrackingRouteLeg({
    status: "picked_up",
    dispatchTier: "institutional_two_tier",
    handoffStage: "foot_courier_claimed",
    kitchenPoint: kitchen,
    dropPoint: drop,
    gatePoint: gate,
    gateName: "Blue Gate",
    liveCourierCoords: rider,
    vendorName: "Mike's Diner",
  });
  assert.equal(footLeg.travelMode, "WALKING");
  assert.deepEqual(footLeg.destination, drop);
});

test("formatGpsFreshness classifies live vs stale timestamps", () => {
  const now = 1_700_000_000_000;
  assert.deepEqual(formatGpsFreshness(null, now), {
    label: "Waiting for live GPS",
    isLive: false,
  });
  assert.deepEqual(formatGpsFreshness(new Date(now - 5_000).toISOString(), now), {
    label: "Live · just now",
    isLive: true,
  });
  assert.deepEqual(formatGpsFreshness(new Date(now - 42_000).toISOString(), now), {
    label: "Live · 42s ago",
    isLive: true,
  });
  assert.deepEqual(formatGpsFreshness(new Date(now - 10 * 60_000).toISOString(), now), {
    label: "Last GPS 10m ago",
    isLive: false,
  });
});

test("estimateFallbackEta, isMapsQuotaError, and buildExternalGoogleMapsUrl behave safely", () => {
  const fallback = estimateFallbackEta(
    { lat: 5.5602, lng: -0.1818 },
    { lat: 5.5561, lng: -0.1969 },
  );
  assert.match(fallback.eta, /^~\d+ min$/);
  assert.match(fallback.distance, /km$/);

  assert.equal(isMapsQuotaError(new Error("429 RESOURCE_EXHAUSTED")), true);
  assert.equal(isMapsQuotaError(new Error("OVER_QUERY_LIMIT")), true);
  assert.equal(isMapsQuotaError(new Error("ZERO_RESULTS")), false);
  assert.equal(isMapsQuotaError(new Error("Network error")), false);

  const url = buildExternalGoogleMapsUrl({ lat: 5.5561, lng: -0.1969 });
  assert.ok(url.includes("https://www.google.com/maps/dir/?"));
  assert.ok(url.includes("destination=5.556100%2C-0.196900"));
});

test("calculateDistanceDeliveryFeePesewas computes Accra distance-tiered fees with min/max caps", () => {
  const osu = { lat: 5.5602, lng: -0.1818 };
  const parliament = { lat: 5.5561, lng: -0.1969 }; // ~2.2 km road
  const eastLegon = { lat: 5.635, lng: -0.155 }; // ~11.4 km road

  // Short distance respects minimum fee
  const shortRun = calculateDistanceDeliveryFeePesewas({
    origin: osu,
    destination: { lat: 5.5605, lng: -0.182 },
    presetId: "standard",
  });
  assert.equal(shortRun.feePesewas, DISTANCE_PRICING_PRESETS.standard.minFeePesewas);

  // Mid distance (Osu -> Parliament) scales linearly and rounds to 50 pesewas
  const midRun = calculateDistanceDeliveryFeePesewas({
    origin: osu,
    destination: parliament,
    presetId: "standard",
  });
  assert.ok(midRun.distanceKm >= 1.8 && midRun.distanceKm <= 2.6);
  assert.equal(midRun.feePesewas % 50, 0);
  assert.ok(midRun.feePesewas > 1200 && midRun.feePesewas < 2500);

  // Long distance caps cleanly at maxFeePesewas
  const longRun = calculateDistanceDeliveryFeePesewas({
    origin: osu,
    destination: { lat: 5.75, lng: -0.05 },
    presetId: "economy",
  });
  assert.equal(longRun.feePesewas, DISTANCE_PRICING_PRESETS.economy.maxFeePesewas);

  // Express > Standard > Economy for same route
  const econ = calculateDistanceDeliveryFeePesewas({
    origin: osu,
    destination: eastLegon,
    presetId: "economy",
  });
  const std = calculateDistanceDeliveryFeePesewas({
    origin: osu,
    destination: eastLegon,
    presetId: "standard",
  });
  const expr = calculateDistanceDeliveryFeePesewas({
    origin: osu,
    destination: eastLegon,
    presetId: "express",
  });
  assert.ok(econ.feePesewas < std.feePesewas && std.feePesewas < expr.feePesewas);
});

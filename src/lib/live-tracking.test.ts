import test from "node:test";
import assert from "node:assert/strict";
import {
  buildExternalGoogleMapsUrl,
  estimateFallbackEta,
  formatGpsFreshness,
  haversineMeters,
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

test("shouldBroadcastCourierGps throttles stationary noise but broadcasts movement and idle heartbeats", () => {
  const start = { lat: 5.5602, lng: -0.1818 };
  // First broadcast always allowed
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: null,
      lastSentAtMs: 0,
      nextCoords: start,
      nowMs: 1000,
    }),
    true,
  );
  // 2 seconds later even with movement -> throttled by minIntervalMs (5s)
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: { lat: 5.5612, lng: -0.1818 },
      nowMs: 3000,
    }),
    false,
  );
  // 6 seconds later with <5m drift -> throttled by minDistanceMeters (15m)
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: { lat: 5.56022, lng: -0.1818 },
      nowMs: 7000,
    }),
    false,
  );
  // 6 seconds later with ~110m movement -> broadcasts
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: { lat: 5.5612, lng: -0.1818 },
      nowMs: 7000,
    }),
    true,
  );
  // 22 seconds later even stationary -> idle heartbeat broadcasts
  assert.equal(
    shouldBroadcastCourierGps({
      lastSentCoords: start,
      lastSentAtMs: 1000,
      nextCoords: start,
      nowMs: 23000,
    }),
    true,
  );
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

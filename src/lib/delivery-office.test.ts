import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSavedOfficeAddress,
  formatSavedOfficeDetails,
  getPrimarySavedDeliverySpot,
  mergeSavedDeliverySpots,
  resolveCheckoutPrefillFromSavedOffice,
} from "./delivery-office";
import type { SavedDeliverySpot } from "./growth";

const sampleSpot: SavedDeliverySpot = {
  id: "spot-1",
  label: "Main Office",
  deliveryType: "office",
  dropPoint: "Job 600",
  department: "Public Affairs",
  officeFloor: "4th Floor",
  officeRoom: "Room 412",
  createdAt: "2026-12-27T10:00:00.000Z",
};

test("formatSavedOfficeAddress includes building, department, floor, and room cleanly", () => {
  assert.equal(
    formatSavedOfficeAddress(sampleSpot),
    "Job 600, Public Affairs, 4th Floor, Room 412",
  );
  assert.equal(
    formatSavedOfficeDetails(sampleSpot),
    "Job 600 · Public Affairs · 4th Floor · Room 412",
  );
});

test("formatSavedOfficeAddress preserves legacy department placed in label when department is absent", () => {
  const legacySpot: SavedDeliverySpot = {
    id: "spot-legacy",
    label: "Finance Department",
    deliveryType: "office",
    dropPoint: "Job 600",
    officeFloor: "2nd Floor",
    officeRoom: "Room 204",
    createdAt: "2026-12-27T10:00:00.000Z",
  };
  assert.equal(
    formatSavedOfficeAddress(legacySpot),
    "Job 600, Finance Department, 2nd Floor, Room 204",
  );
});

test("formatSavedOfficeAddress omits generic labels and avoids duplicate text", () => {
  const genericSpot: SavedDeliverySpot = {
    id: "spot-generic",
    label: "Main Office",
    deliveryType: "office",
    dropPoint: "Job 600, Public Affairs",
    department: "Public Affairs",
    officeFloor: "4th Floor",
    createdAt: "2026-12-27T10:00:00.000Z",
  };
  assert.equal(formatSavedOfficeAddress(genericSpot), "Job 600, Public Affairs, 4th Floor");
});

test("getPrimarySavedDeliverySpot selects matching primary ID or falls back to newest spot", () => {
  const secondSpot: SavedDeliverySpot = {
    ...sampleSpot,
    id: "spot-2",
    label: "Annex",
    department: "Hansard",
  };
  assert.equal(getPrimarySavedDeliverySpot([sampleSpot, secondSpot], "spot-2")?.id, "spot-2");
  assert.equal(getPrimarySavedDeliverySpot([sampleSpot, secondSpot], "missing")?.id, "spot-1");
  assert.equal(getPrimarySavedDeliverySpot([], "spot-1"), null);
});

test("mergeSavedDeliverySpots deduplicates by ID with primary account spots taking precedence", () => {
  const updatedFirst: SavedDeliverySpot = { ...sampleSpot, department: "Legal Dept" };
  const extraLegacy: SavedDeliverySpot = { ...sampleSpot, id: "spot-2", label: "Committee Room" };
  const merged = mergeSavedDeliverySpots([updatedFirst], [sampleSpot, extraLegacy]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0]?.department, "Legal Dept");
  assert.equal(merged[1]?.id, "spot-2");
});

test("resolveCheckoutPrefillFromSavedOffice prefills office mode and formatted address including department", () => {
  const prefill = resolveCheckoutPrefillFromSavedOffice({
    spots: [sampleSpot],
    primarySpotId: "spot-1",
  });
  assert.deepEqual(prefill, {
    deliveryType: "office",
    officeAddress: "Job 600, Public Affairs, 4th Floor, Room 412",
  });
});

test("resolveCheckoutPrefillFromSavedOffice falls back to legacy savedOfficeAddress when no spots exist", () => {
  const prefill = resolveCheckoutPrefillFromSavedOffice({
    spots: [],
    legacySavedOfficeAddress: "Ministries Block B, Budget Unit, 3rd Floor",
  });
  assert.deepEqual(prefill, {
    deliveryType: "office",
    officeAddress: "Ministries Block B, Budget Unit, 3rd Floor",
  });
});

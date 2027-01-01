import type { SavedDeliverySpot } from "./growth";

export function normalizeSavedSpotField(value: string | undefined | null, maxLen: number): string {
  return (value ?? "").trim().replace(/\s+/g, " ").slice(0, maxLen);
}

/**
 * Formats a saved delivery office into a clear, courier-ready address string
 * containing building, department, floor, and room without duplicate segments.
 */
export function formatSavedOfficeAddress(
  spot: Pick<
    SavedDeliverySpot,
    "label" | "dropPoint" | "department" | "officeFloor" | "officeRoom"
  >,
): string {
  const parts: string[] = [];
  const pushUnique = (raw?: string) => {
    const clean = (raw ?? "").trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (
      parts.some(
        (existing) => existing.toLowerCase() === lower || existing.toLowerCase().includes(lower),
      )
    ) {
      return;
    }
    parts.push(clean);
  };

  pushUnique(spot.dropPoint);
  if (spot.department?.trim()) {
    pushUnique(spot.department);
  } else if (spot.label?.trim()) {
    const normalizedLabel = spot.label.trim().toLowerCase();
    const genericLabels = new Set([
      "office",
      "my office",
      "main office",
      "work",
      "desk",
      "default",
    ]);
    if (!genericLabels.has(normalizedLabel)) {
      pushUnique(spot.label);
    }
  }
  pushUnique(spot.officeFloor);
  pushUnique(spot.officeRoom);

  return parts.join(", ");
}

/**
 * Compact display summary for saved office cards and account overview.
 */
export function formatSavedOfficeDetails(
  spot: Pick<SavedDeliverySpot, "dropPoint" | "department" | "officeFloor" | "officeRoom">,
): string {
  return [spot.dropPoint, spot.department, spot.officeFloor, spot.officeRoom]
    .map((v) => (v ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

/**
 * Returns the customer's active/primary saved delivery office, falling back to the most recent one.
 */
export function getPrimarySavedDeliverySpot(
  spots: SavedDeliverySpot[] | null | undefined,
  primarySpotId?: string | null,
): SavedDeliverySpot | null {
  if (!Array.isArray(spots) || spots.length === 0) return null;
  if (primarySpotId) {
    const matched = spots.find((spot) => spot.id === primarySpotId);
    if (matched) return matched;
  }
  return spots[0] ?? null;
}

/**
 * Deduplicates and merges saved spots from primary account storage and legacy ops storage.
 */
export function mergeSavedDeliverySpots(
  primarySpots: SavedDeliverySpot[] | null | undefined,
  legacySpots: SavedDeliverySpot[] | null | undefined,
  maxSpots = 8,
): SavedDeliverySpot[] {
  const seen = new Set<string>();
  const merged: SavedDeliverySpot[] = [];

  for (const list of [primarySpots ?? [], legacySpots ?? []]) {
    for (const spot of list) {
      if (!spot || typeof spot.id !== "string" || !spot.id) continue;
      if (seen.has(spot.id)) continue;
      seen.add(spot.id);
      merged.push(spot);
      if (merged.length >= maxSpots) return merged;
    }
  }

  return merged;
}

export type CheckoutDestinationPrefill = {
  deliveryType: "handover_point" | "office";
  officeAddress: string;
  handoverPointId?: string;
};

/**
 * Resolves initial checkout delivery destination from the customer's active saved office
 * (or legacy savedOfficeAddress), so lunch checkout is automatically prefilled.
 */
export function resolveCheckoutPrefillFromSavedOffice(input: {
  spots: SavedDeliverySpot[] | null | undefined;
  primarySpotId?: string | null | undefined;
  legacySavedOfficeAddress?: string | null | undefined;
  handoverPoints?: Array<{ id: string; name: string }>;
}): CheckoutDestinationPrefill | null {
  const primary = getPrimarySavedDeliverySpot(input.spots, input.primarySpotId);
  if (primary) {
    if (primary.deliveryType === "office") {
      return {
        deliveryType: "office",
        officeAddress: formatSavedOfficeAddress(primary),
      };
    }
    const matchedHp = (input.handoverPoints ?? []).find((hp) =>
      hp.name.toLowerCase().includes(primary.dropPoint.toLowerCase()),
    );
    return {
      deliveryType: "handover_point",
      officeAddress: "",
      ...(matchedHp ? { handoverPointId: matchedHp.id } : {}),
    };
  }

  const legacy = (input.legacySavedOfficeAddress ?? "").trim();
  if (legacy) {
    return {
      deliveryType: "office",
      officeAddress: legacy,
    };
  }

  return null;
}

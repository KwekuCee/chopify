/**
 * Pure domain logic for Chopify's two-tier Accra dispatch network:
 *  - Supported institutional geofences & named gates (Parliament House, Ministries, Ridge, Airport City)
 *  - Outside motorcycle rider vs. institutional on-foot courier classification
 *  - Two-tier delivery fee split (GH¢5 break / GH¢7 off-break deducted from total delivery fee)
 *  - Configurable courier platform commission (default 20% = 2000 bps, adjustable in Admin)
 *  - Daily 6:00 PM Ghana time (18:00 Africa/Accra / UTC+0) EOD Moolre withdrawal gate
 */

export type CourierTier = "outside_rider" | "institutional_foot";
export type DispatchTierMode = "direct_one_tier" | "institutional_two_tier";
export type DispatchTier = DispatchTierMode | "direct_outside";
export type TwoTierHandoffStage =
  | "not_applicable"
  | "awaiting_outside_rider"
  | "rider_en_route_to_gate"
  | "arrived_at_gate"
  | "foot_courier_claimed"
  | "foot_courier_delivering"
  | "delivered";

export const DEFAULT_COURIER_COMMISSION_BPS = 2000; // 20.00%
export const DEFAULT_VENDOR_COMMISSION_BPS = 800; // 8.00%
export const MIN_COURIER_COMMISSION_BPS = 0;
export const MAX_COURIER_COMMISSION_BPS = 5000; // 50.00%
export const DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS = 500; // GH¢5.00
export const DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS = 700; // GH¢7.00
export const DEFAULT_TWO_TIER_MIN_DELIVERY_FEE_PESEWAS = 1500; // GH¢15.00
export const DEFAULT_OUTSIDE_DELIVERY_FEE_PESEWAS = 2000; // GH¢20.00
export const EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA = 18; // 6:00 PM Ghana time (UTC+0)
export const EOD_WITHDRAWAL_CLOSE_HOUR_GHANA = 22; // 10:00 PM Ghana time (UTC+0)
export const DEFAULT_EOD_UNLOCK_HOUR_GHANA = EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA;
export const GATE_ARRIVAL_GEOFENCE_METERS = 150;

export const ACCRA_OPERATING_ZONES = [
  "Osu / Labone",
  "Ridge / Ministries",
  "Airport City",
  "East Legon",
  "Cantonments",
  "Dzorwulu",
  "Spintex",
  "Adabraka / Circle",
] as const;

export type InstitutionGate = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  instructions: string;
};

export type SupportedInstitution = {
  id: string;
  name: string;
  shortName: string;
  area: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  gates: InstitutionGate[];
};

export const SUPPORTED_INSTITUTIONS: readonly SupportedInstitution[] = [
  {
    id: "parliament_house",
    name: "Parliament House of Ghana",
    shortName: "Parliament House",
    area: "Victoriaborg · Osu, Accra",
    lat: 5.5522,
    lng: -0.1932,
    radiusMeters: 420,
    gates: [
      {
        id: "blue_gate",
        name: "Blue Gate",
        lat: 5.5535,
        lng: -0.1924,
        instructions:
          "Outside motorcycle riders stop at Blue Gate security bay for on-foot handoff.",
      },
      {
        id: "main_gate",
        name: "Main Gate (Job 600)",
        lat: 5.5515,
        lng: -0.1942,
        instructions: "Meet Parliament on-foot couriers at the Job 600 / Main Gate reception.",
      },
      {
        id: "speakers_gate",
        name: "Speaker's Block Gate",
        lat: 5.5527,
        lng: -0.1938,
        instructions: "Drop at Speaker's Block checkpoint for internal runner collection.",
      },
    ],
  },
  {
    id: "ministries_enclave",
    name: "Ministries Enclave",
    shortName: "Ministries",
    area: "Ministries · Accra Central",
    lat: 5.5504,
    lng: -0.1995,
    radiusMeters: 480,
    gates: [
      {
        id: "ministries_main_gate",
        name: "Ministries Main Gate",
        lat: 5.5502,
        lng: -0.1984,
        instructions: "Handoff to on-foot courier at Ministries main entrance bay.",
      },
      {
        id: "finance_gate",
        name: "Ministry of Finance Gate",
        lat: 5.5512,
        lng: -0.2003,
        instructions: "Handoff at Ministry of Finance forecourt security desk.",
      },
    ],
  },
  {
    id: "ridge_corporate_zone",
    name: "Ridge Corporate & Hospital Zone",
    shortName: "Ridge Offices",
    area: "North Ridge · Accra",
    lat: 5.5618,
    lng: -0.1991,
    radiusMeters: 450,
    gates: [
      {
        id: "ridge_main_gate",
        name: "Ridge Main Gate",
        lat: 5.5614,
        lng: -0.1987,
        instructions: "Meet on-foot couriers at the Ridge Main Gate drop-off lane.",
      },
      {
        id: "ridge_tower_gate",
        name: "Ridge Tower Gate",
        lat: 5.5625,
        lng: -0.1996,
        instructions: "Handoff at Ridge Tower reception entrance.",
      },
    ],
  },
  {
    id: "airport_city",
    name: "Airport City Business Enclave",
    shortName: "Airport City",
    area: "Airport City · Accra",
    lat: 5.6037,
    lng: -0.1755,
    radiusMeters: 550,
    gates: [
      {
        id: "airport_main_gate",
        name: "Airport City Main Plaza Gate",
        lat: 5.6032,
        lng: -0.1758,
        instructions: "Handoff at the central Airport City plaza courier bay.",
      },
      {
        id: "one_airport_gate",
        name: "One Airport Square Gate",
        lat: 5.6044,
        lng: -0.1746,
        instructions: "Meet internal on-foot couriers at One Airport Square gate.",
      },
    ],
  },
] as const;

export function getInstitutionById(
  institutionId: string | null | undefined,
  institutions: readonly SupportedInstitution[] = SUPPORTED_INSTITUTIONS,
): SupportedInstitution | null {
  if (!institutionId) return null;
  const clean = institutionId.trim().toLowerCase();
  return institutions.find((item) => item.id.toLowerCase() === clean) ?? null;
}

export function getInstitutionGateById(
  institutionId: string | null | undefined,
  gateId: string | null | undefined,
  institutions: readonly SupportedInstitution[] = SUPPORTED_INSTITUTIONS,
): InstitutionGate | null {
  const inst = getInstitutionById(institutionId, institutions);
  if (!inst) return null;
  if (!gateId) return inst.gates[0] ?? null;
  const clean = gateId.trim().toLowerCase();
  return (
    inst.gates.find((g) => g.id.toLowerCase() === clean || g.name.toLowerCase() === clean) ??
    inst.gates[0] ??
    null
  );
}

export const getGateById = getInstitutionGateById;

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type GeofenceDetectionResult =
  | {
      inside: true;
      dispatchTier: "institutional_two_tier";
      institution: SupportedInstitution;
      nearestGate: InstitutionGate;
      distanceMeters: number;
    }
  | {
      inside: false;
      dispatchTier: "direct_one_tier";
      institution: null;
      nearestGate: null;
      nearestInstitution: SupportedInstitution | null;
      distanceMeters: number | null;
    };

/**
 * Evaluates a customer's GPS coordinates against registered Accra institutional geofences.
 * - Inside an institution radius -> automatic 2-tier dispatch (motorcycle rider + on-foot courier).
 * - Outside all institution radii -> 1-tier direct motorcycle delivery to customer's address.
 */
export function detectInstitutionFromCoords(
  lat: number,
  lng: number,
  institutions: readonly SupportedInstitution[] = SUPPORTED_INSTITUTIONS,
): GeofenceDetectionResult {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || institutions.length === 0) {
    return {
      inside: false,
      dispatchTier: "direct_one_tier",
      institution: null,
      nearestGate: null,
      nearestInstitution: null,
      distanceMeters: null,
    };
  }

  let closest: { inst: SupportedInstitution; dist: number } | null = null;
  let matched: { inst: SupportedInstitution; dist: number } | null = null;

  for (const inst of institutions) {
    const dist = Math.round(haversineMeters({ lat, lng }, { lat: inst.lat, lng: inst.lng }));
    if (!closest || dist < closest.dist) {
      closest = { inst, dist };
    }
    if (dist <= inst.radiusMeters && (!matched || dist < matched.dist)) {
      matched = { inst, dist };
    }
  }

  if (matched) {
    let nearestGate = matched.inst.gates[0]!;
    let bestGateDist = Number.POSITIVE_INFINITY;
    for (const gate of matched.inst.gates) {
      const gateDist = haversineMeters({ lat, lng }, { lat: gate.lat, lng: gate.lng });
      if (gateDist < bestGateDist) {
        bestGateDist = gateDist;
        nearestGate = gate;
      }
    }
    return {
      inside: true,
      dispatchTier: "institutional_two_tier",
      institution: matched.inst,
      nearestGate,
      distanceMeters: matched.dist,
    };
  }

  return {
    inside: false,
    dispatchTier: "direct_one_tier",
    institution: null,
    nearestGate: null,
    nearestInstitution: closest?.inst ?? null,
    distanceMeters: closest?.dist ?? null,
  };
}

export function isRiderNearGate(params: {
  riderLat: number;
  riderLng: number;
  gateLat: number;
  gateLng: number;
  thresholdMeters?: number;
}): boolean {
  const {
    riderLat,
    riderLng,
    gateLat,
    gateLng,
    thresholdMeters = GATE_ARRIVAL_GEOFENCE_METERS,
  } = params;
  if (
    !Number.isFinite(riderLat) ||
    !Number.isFinite(riderLng) ||
    !Number.isFinite(gateLat) ||
    !Number.isFinite(gateLng)
  ) {
    return false;
  }
  return (
    haversineMeters({ lat: riderLat, lng: riderLng }, { lat: gateLat, lng: gateLng }) <=
    thresholdMeters
  );
}

export function clampCourierCommissionBps(bps: number | null | undefined): number {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) {
    return DEFAULT_COURIER_COMMISSION_BPS;
  }
  return Math.max(
    MIN_COURIER_COMMISSION_BPS,
    Math.min(MAX_COURIER_COMMISSION_BPS, Math.round(bps)),
  );
}

export type TwoTierDeliverySplit = {
  dispatchTier: DispatchTierMode;
  deliveryWindow: "break" | "outside_break";
  totalDeliveryFeePesewas: number;
  courierCommissionBps: number;
  outsideRiderGrossPesewas: number;
  outsideRiderCommissionPesewas: number;
  outsideRiderNetPesewas: number;
  footCourierGrossPesewas: number;
  footCourierCommissionPesewas: number;
  footCourierNetPesewas: number;
  totalPlatformCommissionPesewas: number;
  totalCourierNetPesewas: number;
};

/**
 * Computes integer-pesewa delivery fee splits & adjustable Chopify platform commission:
 * - Direct 1-tier outside delivery: Outside motorcycle rider receives 100% of gross delivery fee
 *   minus the configurable courier commission (default 20%).
 * - Two-tier institutional delivery: On-foot courier's gross share (GH¢5.00 during break,
 *   GH¢7.00 outside break) is deducted directly from the customer's total delivery fee,
 *   and the outside motorcycle rider receives the remaining delivery fee. Both payouts have
 *   the configurable courier commission (default 20%) deducted before net withdrawal.
 */
export function computeTwoTierDeliverySplit(params: {
  totalDeliveryFeePesewas: number;
  dispatchTier: DispatchTierMode;
  deliveryWindow?: "break" | "outside_break";
  courierCommissionBps?: number;
  footBreakFeePesewas?: number;
  footOffBreakFeePesewas?: number;
}): TwoTierDeliverySplit {
  const totalDeliveryFeePesewas = Math.max(0, Math.round(params.totalDeliveryFeePesewas || 0));
  const deliveryWindow = params.deliveryWindow === "outside_break" ? "outside_break" : "break";
  const courierCommissionBps = clampCourierCommissionBps(params.courierCommissionBps);
  const footBreakFee = Math.max(
    0,
    Math.round(params.footBreakFeePesewas ?? DEFAULT_FOOT_COURIER_BREAK_FEE_PESEWAS),
  );
  const footOffBreakFee = Math.max(
    0,
    Math.round(params.footOffBreakFeePesewas ?? DEFAULT_FOOT_COURIER_OFF_BREAK_FEE_PESEWAS),
  );

  let footCourierGrossPesewas = 0;
  let outsideRiderGrossPesewas = totalDeliveryFeePesewas;

  if (params.dispatchTier === "institutional_two_tier") {
    const targetFootFee = deliveryWindow === "outside_break" ? footOffBreakFee : footBreakFee;
    footCourierGrossPesewas = Math.min(totalDeliveryFeePesewas, targetFootFee);
    outsideRiderGrossPesewas = Math.max(0, totalDeliveryFeePesewas - footCourierGrossPesewas);
  }

  const outsideRiderCommissionPesewas = Math.round(
    (outsideRiderGrossPesewas * courierCommissionBps) / 10_000,
  );
  const outsideRiderNetPesewas = Math.max(
    0,
    outsideRiderGrossPesewas - outsideRiderCommissionPesewas,
  );

  const footCourierCommissionPesewas = Math.round(
    (footCourierGrossPesewas * courierCommissionBps) / 10_000,
  );
  const footCourierNetPesewas = Math.max(0, footCourierGrossPesewas - footCourierCommissionPesewas);

  return {
    dispatchTier: params.dispatchTier,
    deliveryWindow,
    totalDeliveryFeePesewas,
    courierCommissionBps,
    outsideRiderGrossPesewas,
    outsideRiderCommissionPesewas,
    outsideRiderNetPesewas,
    footCourierGrossPesewas,
    footCourierCommissionPesewas,
    footCourierNetPesewas,
    totalPlatformCommissionPesewas: outsideRiderCommissionPesewas + footCourierCommissionPesewas,
    totalCourierNetPesewas: outsideRiderNetPesewas + footCourierNetPesewas,
  };
}

/**
 * Returns true strictly during the daily active withdrawal window in Ghana time
 * (Africa/Accra = UTC+0): from `unlockHourGhana` (default 18 = 6:00 PM) up to
 * `closeHourGhana` (default 22 = 10:00 PM exclusive, i.e., 18:00:00 through 21:59:59).
 */
export function isDailyWithdrawalWindowOpenGhana(
  nowIso: string = new Date().toISOString(),
  unlockHourGhana: number = EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  closeHourGhana: number = EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
): boolean {
  const safeStart = Math.max(0, Math.min(23, Math.floor(unlockHourGhana)));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Math.floor(closeHourGhana)));
  const nowMs = Date.parse(nowIso);
  const ref = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
  const ghanaHour = ref.getUTCHours();
  return ghanaHour >= safeStart && ghanaHour < safeEnd;
}

/**
 * Computes the exact ISO timestamp when today's withdrawal window opens in Ghana time
 * (6:00 PM / 18:00 GMT).
 */
export function computeEodUnlockIsoForGhanaDay(
  completedAtIso: string,
  unlockHourGhana: number = EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
): string {
  const ms = Date.parse(completedAtIso);
  const base = Number.isFinite(ms) ? new Date(ms) : new Date();
  const safeHour = Math.max(0, Math.min(23, Math.floor(unlockHourGhana)));
  return new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), safeHour, 0, 0, 0),
  ).toISOString();
}

/**
 * Returns true ONLY when the order is completed AND the daily Ghana withdrawal window
 * (6:00 PM – 10:00 PM GMT) is currently open. Outside 6:00 PM – 10:00 PM GMT,
 * manual withdrawals stay locked until the next 6:00 PM window.
 */
export function isOrderUnlockedForEodWithdrawal(
  completedAtIso: string | null | undefined,
  nowIso: string = new Date().toISOString(),
  unlockHourGhana: number = EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  closeHourGhana: number = EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
): boolean {
  if (!completedAtIso) return false;
  const completedMs = Date.parse(completedAtIso);
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(completedMs) || !Number.isFinite(nowMs)) return false;
  if (completedMs > nowMs + 60_000) return false;
  return isDailyWithdrawalWindowOpenGhana(nowIso, unlockHourGhana, closeHourGhana);
}

function formatHour12Gmt(hour24: number): string {
  const h = ((Math.floor(hour24) % 24) + 24) % 24;
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  const meridiem = h >= 12 ? "PM" : "AM";
  return `${hour12}:00 ${meridiem}`;
}

export function getGhanaEodWindowStatus(
  nowIso: string = new Date().toISOString(),
  unlockHourGhana: number = EOD_WITHDRAWAL_UNLOCK_HOUR_GHANA,
  closeHourGhana: number = EOD_WITHDRAWAL_CLOSE_HOUR_GHANA,
): {
  isOpenForToday: boolean;
  unlockHourGhana: number;
  closeHourGhana: number;
  unlockAtIso: string;
  closesAtIso: string;
  remainingMinutes: number;
  label: string;
} {
  const safeHour = Math.max(0, Math.min(23, Math.floor(unlockHourGhana)));
  const safeClose = Math.max(safeHour + 1, Math.min(24, Math.floor(closeHourGhana)));
  const nowMs = Date.parse(nowIso);
  const ref = Number.isFinite(nowMs) ? new Date(nowMs) : new Date();
  const todayUnlockMs = Date.UTC(
    ref.getUTCFullYear(),
    ref.getUTCMonth(),
    ref.getUTCDate(),
    safeHour,
    0,
    0,
    0,
  );
  const todayCloseMs = Date.UTC(
    ref.getUTCFullYear(),
    ref.getUTCMonth(),
    ref.getUTCDate(),
    safeClose,
    0,
    0,
    0,
  );
  const isOpenForToday = isDailyWithdrawalWindowOpenGhana(ref.toISOString(), safeHour, safeClose);
  const nextUnlockMs =
    ref.getTime() >= todayCloseMs ? todayUnlockMs + 24 * 60 * 60 * 1000 : todayUnlockMs;
  const remainingMinutes = isOpenForToday
    ? 0
    : Math.max(1, Math.ceil((nextUnlockMs - ref.getTime()) / 60_000));
  const openText = formatHour12Gmt(safeHour);
  const closeText = formatHour12Gmt(safeClose);

  if (isOpenForToday) {
    return {
      isOpenForToday: true,
      unlockHourGhana: safeHour,
      closeHourGhana: safeClose,
      unlockAtIso: new Date(todayUnlockMs).toISOString(),
      closesAtIso: new Date(todayCloseMs).toISOString(),
      remainingMinutes: 0,
      label: `Open · ${openText} – ${closeText} GMT`,
    };
  }

  const hrs = Math.floor(remainingMinutes / 60);
  const mins = remainingMinutes % 60;
  const countdown = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return {
    isOpenForToday: false,
    unlockHourGhana: safeHour,
    closeHourGhana: safeClose,
    unlockAtIso: new Date(nextUnlockMs).toISOString(),
    closesAtIso: new Date(todayCloseMs).toISOString(),
    remainingMinutes,
    label:
      ref.getTime() >= todayCloseMs
        ? `Closed (${openText} – ${closeText} GMT) · Reopens in ${countdown}`
        : `Opens at ${openText} GMT (${countdown})`,
  };
}

/**
 * Computes the exact integer-pesewa platform fee deducted from a courier's
 * Security Bond upon completing a delivery (default 20% of the courier's delivery fee share).
 * Example: GH¢20.00 (2000p) delivery at 20% (2000 bps) -> GH¢4.00 (400p) deducted from Security Bond.
 */
export function computeCourierBondCommissionPesewas(
  courierGrossSharePesewas: number,
  courierCommissionBps: number = DEFAULT_COURIER_COMMISSION_BPS,
): number {
  const safeGross = Math.max(0, Math.round(courierGrossSharePesewas || 0));
  const safeBps = clampCourierCommissionBps(courierCommissionBps);
  return Math.round((safeGross * safeBps) / 10_000);
}

export const DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS = 500; // GH¢5.00 default custom alert

export function isBondBelowAlertThreshold(
  bondBalancePesewas: number,
  alertThresholdPesewas: number = DEFAULT_LOW_BOND_ALERT_THRESHOLD_PESEWAS,
): boolean {
  const safeBalance = Math.max(0, Math.round(bondBalancePesewas || 0));
  const safeThreshold = Math.max(0, Math.round(alertThresholdPesewas || 0));
  return safeBalance <= safeThreshold;
}

export function resolveCourierTier(
  profile?: {
    courierTier?: CourierTier | string | null;
    vehicleType?: string | null;
  } | null,
): CourierTier {
  const vt = (profile?.vehicleType || "").trim().toLowerCase();
  if (vt === "motorbike" || vt === "bicycle") return "outside_rider";
  if (profile?.courierTier === "institutional_foot" || vt === "foot") {
    return "institutional_foot";
  }
  return "outside_rider";
}

export function isCourierMatchedForGateHandoff(params: {
  status: string;
  isOnline: boolean;
  bondEligible: boolean;
  courierTier?: CourierTier | string | null;
  vehicleType?: string | null;
  assignedInstitutionId?: string | null;
  assignedGateIds?: string[] | null;
  preferredZone?: string | null;
  targetInstitutionId: string;
  targetGateId?: string | null;
}): boolean {
  if (params.status !== "active" || !params.isOnline || !params.bondEligible) {
    return false;
  }
  if (resolveCourierTier(params) !== "institutional_foot") {
    return false;
  }

  const targetInst = params.targetInstitutionId.trim().toLowerCase();
  const courierInst = (params.assignedInstitutionId || "").trim().toLowerCase();
  const instInfo = getInstitutionById(targetInst);

  const instMatches =
    courierInst === targetInst ||
    (!courierInst &&
      Boolean(
        instInfo &&
        (params.preferredZone || "").toLowerCase().includes(instInfo.shortName.toLowerCase()),
      ));

  if (!instMatches) return false;

  if (params.targetGateId && params.assignedGateIds && params.assignedGateIds.length > 0) {
    const cleanTargetGate = params.targetGateId.trim().toLowerCase();
    const coversGate = params.assignedGateIds.some(
      (g) => g.trim().toLowerCase() === cleanTargetGate || g.trim().toLowerCase() === "all",
    );
    if (!coversGate) return false;
  }

  return true;
}

export function formatCommissionPct(bps: number | null | undefined): string {
  const safe = clampCourierCommissionBps(bps);
  const pct = safe / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

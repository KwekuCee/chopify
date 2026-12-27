export const BLUE_GATE_PREALERT_WINDOW_MINUTES = 15;
export const BLUE_GATE_REALERT_MINUTES = 3;
export const BLUE_GATE_BACKUP_MINUTES = 7;

export type BlueGateEscalationAction = "none" | "initial_alert" | "realert" | "backup";

export function redactOrderForCourier<T extends { handoverCode: string }>(order: T): T {
  return {
    ...order,
    handoverCode: "",
  };
}

export function redactBlueGatePickupForCourier<T extends { handoverCode: string }>(pickup: T): T {
  return {
    ...pickup,
    handoverCode: "",
  };
}

/**
 * Accra / Ghana is UTC+0 year-round, so the daily on-site check-in expires
 * at 23:59:59.999 GMT on the same calendar day.
 */
export function computeDailyOnSiteExpiry(now: Date = new Date()): string {
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999),
  );
  return end.toISOString();
}

export function isOnSiteCheckInActive(
  onSiteExpiresAt?: string | null,
  nowMs: number = Date.now(),
): boolean {
  if (!onSiteExpiresAt) return false;
  const expiryMs = Date.parse(onSiteExpiresAt);
  if (!Number.isFinite(expiryMs)) return false;
  return expiryMs > nowMs;
}

export function computeBlueGateAlertTiming(
  etaMinutes: number | undefined | null,
  createdAtIso: string,
): {
  clampedEtaMinutes: number;
  shouldAlertNow: boolean;
  alertScheduledAt: string;
} {
  const raw = Number(etaMinutes);
  const clampedEtaMinutes = Number.isFinite(raw)
    ? Math.max(0, Math.min(180, Math.round(raw)))
    : BLUE_GATE_PREALERT_WINDOW_MINUTES;
  const createdMs = Date.parse(createdAtIso);
  const baseMs = Number.isFinite(createdMs) ? createdMs : Date.now();

  if (clampedEtaMinutes <= BLUE_GATE_PREALERT_WINDOW_MINUTES) {
    return {
      clampedEtaMinutes,
      shouldAlertNow: true,
      alertScheduledAt: new Date(baseMs).toISOString(),
    };
  }

  const delayMinutes = clampedEtaMinutes - BLUE_GATE_PREALERT_WINDOW_MINUTES;
  return {
    clampedEtaMinutes,
    shouldAlertNow: false,
    alertScheduledAt: new Date(baseMs + delayMinutes * 60_000).toISOString(),
  };
}

export function evaluateBlueGateEscalation(
  pickup: {
    status: string;
    assignedCourierId?: string | null;
    createdAt: string;
    alertScheduledAt?: string | null;
    initialAlertSentAt?: string | null;
    realertSentAt?: string | null;
    backupAlertSentAt?: string | null;
    lastReleasedAt?: string | null;
  },
  nowMs: number = Date.now(),
): BlueGateEscalationAction {
  if (pickup.status !== "open" || pickup.assignedCourierId) return "none";

  const createdMs = Date.parse(pickup.createdAt);
  const scheduledMs = pickup.alertScheduledAt ? Date.parse(pickup.alertScheduledAt) : createdMs;
  const windowStartMs = Number.isFinite(scheduledMs)
    ? scheduledMs
    : Number.isFinite(createdMs)
      ? createdMs
      : nowMs;

  if (!pickup.initialAlertSentAt) {
    return nowMs >= windowStartMs ? "initial_alert" : "none";
  }

  const releasedMs = pickup.lastReleasedAt ? Date.parse(pickup.lastReleasedAt) : Number.NaN;
  const initialMs = Date.parse(pickup.initialAlertSentAt);
  const clockStartMs =
    Number.isFinite(releasedMs) && (!Number.isFinite(initialMs) || releasedMs > initialMs)
      ? releasedMs
      : Number.isFinite(initialMs)
        ? initialMs
        : windowStartMs;

  const elapsedMs = Math.max(0, nowMs - clockStartMs);
  if (!pickup.backupAlertSentAt && elapsedMs >= BLUE_GATE_BACKUP_MINUTES * 60_000) {
    return "backup";
  }
  if (!pickup.realertSentAt && elapsedMs >= BLUE_GATE_REALERT_MINUTES * 60_000) {
    return "realert";
  }
  return "none";
}

const claimLockTails = new Map<string, Promise<void>>();

/**
 * Serializes concurrent claim operations for the same order/pickup ID within a
 * server instance so two couriers cannot both pass the unassigned check.
 */
export async function withClaimLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const previous = claimLockTails.get(lockKey) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const chained = previous.then(() => current);
  claimLockTails.set(lockKey, chained);

  await previous;
  try {
    return await task();
  } finally {
    releaseCurrent();
    if (claimLockTails.get(lockKey) === chained) {
      claimLockTails.delete(lockKey);
    }
  }
}

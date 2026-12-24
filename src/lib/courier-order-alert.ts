import { money } from "./money";
import type { ConnectedOrder } from "./ops-types";

export const COURIER_ALARM_STORAGE_KEY = "chopify_courier_alarm_enabled";
export const COURIER_STANDBY_STORAGE_KEY = "chopify_courier_standby_enabled";
export const COURIER_WAKE_LOCK_STORAGE_KEY = "chopify_courier_keep_awake";
export const COURIER_ALARM_REPEAT_INTERVAL_MS = 2800;

export type MinimalCourierOrder = Pick<
  ConnectedOrder,
  | "id"
  | "orderNumber"
  | "vendorName"
  | "dropPoint"
  | "deliveryFeePesewas"
  | "deliveryType"
  | "status"
> & {
  assignedCourierId?: string | null | undefined;
};

/**
 * Only active, verified, security-bond-paid couriers receive persistent
 * standby notifications and loud ready-for-delivery alarms.
 */
export function isCourierAlertEligible(input: {
  role?: string | null | undefined;
  courierStatus?: string | null | undefined;
  isVerified: boolean;
  bondSatisfied: boolean;
}): boolean {
  return Boolean(
    input.role === "courier" &&
    input.courierStatus === "active" &&
    input.isVerified &&
    input.bondSatisfied,
  );
}

/**
 * Returns true if an order is ready for pickup, unclaimed, and allowed for
 * the courier's probation tier (office drops require graduated status).
 */
export function isOrderReadyForCourierClaim(
  order: MinimalCourierOrder,
  probationGraduated: boolean,
): boolean {
  if (order.status !== "ready") return false;
  if (order.assignedCourierId) return false;
  if (order.deliveryType === "office" && !probationGraduated) return false;
  return true;
}

export function getUnclaimedReadyOrders<T extends MinimalCourierOrder>(
  orders: T[],
  probationGraduated: boolean,
): T[] {
  return orders.filter((order) => isOrderReadyForCourierClaim(order, probationGraduated));
}

export function shouldContinueCourierAlarm(input: {
  eligible: boolean;
  soundEnabled: boolean;
  unclaimedCount: number;
}): boolean {
  return Boolean(input.eligible && input.soundEnabled && input.unclaimedCount > 0);
}

export function formatCourierAlertSummary(orders: MinimalCourierOrder[]): string {
  if (orders.length === 0) return "";
  const latest = orders[0]!;
  const fee = money(latest.deliveryFeePesewas);
  if (orders.length === 1) {
    return `${latest.orderNumber} · ${latest.vendorName} → ${latest.dropPoint} (${fee})`;
  }
  return `${orders.length} ready runs · Latest: ${latest.orderNumber} from ${latest.vendorName} (${fee})`;
}

export function readCourierStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    if (typeof window === "undefined") return fallback;
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Ignore storage read failures in private/restricted browsers.
  }
  return fallback;
}

export function writeCourierStoredBoolean(key: string, value: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, value ? "true" : "false");
    }
  } catch {
    // Ignore storage write failures.
  }
}

function getWebAudioConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export async function unlockCourierAudioContext(
  existingCtx?: AudioContext | null,
): Promise<AudioContext | null> {
  const Ctx = getWebAudioConstructor();
  if (!Ctx) return null;
  try {
    const ctx = existingCtx && existingCtx.state !== "closed" ? existingCtx : new Ctx();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    return ctx;
  } catch {
    return existingCtx ?? null;
  }
}

/**
 * Plays Chopify Courier's unmistakable loud dispatch ringtone:
 * an urgent double-pulse ascending chime + vibration pattern designed to cut
 * through outdoor street noise until the delivery run is claimed or muted.
 */
export async function playLoudCourierOrderChime(existingCtx?: AudioContext | null): Promise<{
  played: boolean;
  ctx: AudioContext | null;
}> {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate([320, 100, 320, 100, 480]);
    } catch {
      // Vibration can be blocked on browsers without an active gesture.
    }
  }

  const Ctx = getWebAudioConstructor();
  if (!Ctx) return { played: false, ctx: null };
  try {
    const ctx = existingCtx && existingCtx.state !== "closed" ? existingCtx : new Ctx();
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (ctx.state !== "running") {
      return { played: false, ctx };
    }

    const now = ctx.currentTime;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-14, now);
    compressor.knee.setValueAtTime(6, now);
    compressor.ratio.setValueAtTime(12, now);
    compressor.attack.setValueAtTime(0.002, now);
    compressor.release.setValueAtTime(0.15, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.0, now);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Distinct Chopify Courier dispatch ringtone (double ascending siren-chime pulse)
    const notes = [
      { freq: 783.99, start: 0.0, dur: 0.14, gain: 0.8 },
      { freq: 1046.5, start: 0.14, dur: 0.14, gain: 0.86 },
      { freq: 1318.51, start: 0.28, dur: 0.22, gain: 0.94 },
      { freq: 1567.98, start: 0.56, dur: 0.16, gain: 0.95 },
      { freq: 1046.5, start: 0.78, dur: 0.14, gain: 0.86 },
      { freq: 1318.51, start: 0.92, dur: 0.14, gain: 0.92 },
      { freq: 1567.98, start: 1.06, dur: 0.34, gain: 0.98 },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(n.freq * 2, now + n.start);

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2800, now + n.start);

      gainNode.gain.setValueAtTime(0.001, now + n.start);
      gainNode.gain.exponentialRampToValueAtTime(n.gain * 0.65, now + n.start + 0.01);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);

      osc.connect(filter);
      overtone.connect(filter);
      filter.connect(gainNode);
      gainNode.connect(compressor);

      osc.start(now + n.start);
      overtone.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.03);
      overtone.stop(now + n.start + n.dur + 0.03);
    }

    return { played: true, ctx };
  } catch {
    return { played: false, ctx: existingCtx ?? null };
  }
}

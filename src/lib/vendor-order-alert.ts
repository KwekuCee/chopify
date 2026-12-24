import { money } from "./money";
import type { ConnectedOrder } from "./ops-types";

export const VENDOR_ALARM_STORAGE_KEY = "chopify_vendor_alarm_enabled";
export const VENDOR_WAKE_LOCK_STORAGE_KEY = "chopify_vendor_keep_awake";
export const VENDOR_ALARM_REPEAT_INTERVAL_MS = 2600;

export type MinimalVendorOrder = Pick<
  ConnectedOrder,
  "id" | "orderNumber" | "vendorId" | "customerName" | "foodTotalPesewas" | "status"
> & {
  paymentProvider?: string | undefined;
  momoConfirmed?: boolean | undefined;
  items?: Array<{ quantity: number; name: string }> | undefined;
};

/**
 * Returns true for orders that need immediate vendor review/acceptance right now.
 * Unpaid KoraPay checkouts are excluded so abandoned payments never ring the kitchen.
 */
export function isOrderAwaitingVendorAcceptance(
  order: MinimalVendorOrder,
  vendorId: string,
): boolean {
  if (!vendorId || order.vendorId !== vendorId) return false;
  if (order.paymentProvider === "korapay" && !order.momoConfirmed) return false;
  if (order.status === "placed") return true;
  if (order.status === "awaiting_payment" && order.paymentProvider !== "korapay") {
    return true;
  }
  return false;
}

export function getActionableUnacceptedOrders<T extends MinimalVendorOrder>(
  orders: T[],
  vendorId: string,
): T[] {
  if (!vendorId) return [];
  return orders.filter((order) => isOrderAwaitingVendorAcceptance(order, vendorId));
}

export function shouldContinueVendorAlarm(input: {
  isVendor: boolean;
  soundEnabled: boolean;
  actionableCount: number;
}): boolean {
  return Boolean(input.isVendor && input.soundEnabled && input.actionableCount > 0);
}

export function formatVendorAlertSummary(orders: MinimalVendorOrder[]): string {
  if (orders.length === 0) return "";
  const latest = orders[0]!;
  if (orders.length === 1) {
    return `${latest.orderNumber} from ${latest.customerName} (${money(latest.foodTotalPesewas)})`;
  }
  return `${orders.length} orders waiting · Latest: ${latest.orderNumber} (${money(latest.foodTotalPesewas)})`;
}

export function readStoredBoolean(key: string, fallback: boolean): boolean {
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

export function writeStoredBoolean(key: string, value: boolean): void {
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

export async function unlockVendorAudioContext(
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
 * Plays one loud, dynamics-compressed kitchen chime sequence (rising triad +
 * urgent double-bell). Callers repeat this on VENDOR_ALARM_REPEAT_INTERVAL_MS
 * until all pending orders are accepted.
 */
export async function playLoudVendorOrderChime(existingCtx?: AudioContext | null): Promise<{
  played: boolean;
  ctx: AudioContext | null;
}> {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate([260, 90, 260, 90, 420]);
    } catch {
      // Vibration can be blocked without user gesture on some mobile browsers.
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
    compressor.threshold.setValueAtTime(-16, now);
    compressor.knee.setValueAtTime(8, now);
    compressor.ratio.setValueAtTime(10, now);
    compressor.attack.setValueAtTime(0.002, now);
    compressor.release.setValueAtTime(0.18, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.0, now);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Unmistakable loud kitchen bell pattern: rising triad + urgent twin high bell
    const notes = [
      { freq: 880, start: 0.0, dur: 0.16, gain: 0.72 },
      { freq: 1174.66, start: 0.16, dur: 0.16, gain: 0.78 },
      { freq: 1567.98, start: 0.32, dur: 0.26, gain: 0.88 },
      { freq: 1567.98, start: 0.64, dur: 0.26, gain: 0.92 },
      { freq: 1760, start: 0.96, dur: 0.38, gain: 0.95 },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      harmonic.type = "sine";
      harmonic.frequency.setValueAtTime(n.freq * 2, now + n.start);

      gainNode.gain.setValueAtTime(0.001, now + n.start);
      gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.012);
      gainNode.gain.exponentialRampToValueAtTime(0.001, now + n.start + n.dur);

      osc.connect(gainNode);
      harmonic.connect(gainNode);
      gainNode.connect(compressor);

      osc.start(now + n.start);
      harmonic.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.03);
      harmonic.stop(now + n.start + n.dur + 0.03);
    }

    return { played: true, ctx };
  } catch {
    return { played: false, ctx: existingCtx ?? null };
  }
}

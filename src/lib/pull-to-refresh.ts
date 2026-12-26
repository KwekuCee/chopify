export const PULL_TRIGGER_PX = 76;
export const PULL_MAX_PX = 128;
export const PULL_HOLD_PX = 64;
export const PULL_MIN_REFRESH_MS = 700;

export type PullToRefreshPhase = "idle" | "pulling" | "ready" | "refreshing";

export type PullGuardContext = {
  scrollY: number;
  hasScrollableAncestorAboveTop: boolean;
  isInteractiveTarget: boolean;
  isDialogOpen: boolean;
  isRefreshing: boolean;
  isMultiTouch: boolean;
};

/**
 * Applies smooth rubber-band resistance to vertical pull distance so dragging
 * down feels tactile and never exceeds maxPx.
 */
export function computePullDistance(rawDeltaY: number, maxPx: number = PULL_MAX_PX): number {
  if (!Number.isFinite(rawDeltaY) || rawDeltaY <= 0) return 0;
  const effectiveMax = Math.max(1, maxPx);
  // Asymptotic rubber-band curve: responsive near 0, progressively firmer near maxPx
  const damped = effectiveMax * (1 - Math.exp((-rawDeltaY * 0.65) / effectiveMax));
  return Math.min(effectiveMax, Math.max(0, Math.round(damped * 10) / 10));
}

export function computePullProgress(pullPx: number, triggerPx: number = PULL_TRIGGER_PX): number {
  if (!Number.isFinite(pullPx) || pullPx <= 0) return 0;
  const effectiveTrigger = Math.max(1, triggerPx);
  return Math.min(1, Math.max(0, pullPx / effectiveTrigger));
}

export function shouldTriggerRefresh(pullPx: number, triggerPx: number = PULL_TRIGGER_PX): boolean {
  return Number.isFinite(pullPx) && pullPx >= triggerPx;
}

export function shouldBlockPullToRefresh(ctx: PullGuardContext): boolean {
  return (
    ctx.isRefreshing ||
    ctx.isMultiTouch ||
    ctx.isDialogOpen ||
    ctx.isInteractiveTarget ||
    ctx.hasScrollableAncestorAboveTop ||
    ctx.scrollY > 1
  );
}

export function resolvePullPhase(
  isRefreshing: boolean,
  pullPx: number,
  triggerPx: number = PULL_TRIGGER_PX,
): PullToRefreshPhase {
  if (isRefreshing) return "refreshing";
  if (pullPx <= 0) return "idle";
  return shouldTriggerRefresh(pullPx, triggerPx) ? "ready" : "pulling";
}

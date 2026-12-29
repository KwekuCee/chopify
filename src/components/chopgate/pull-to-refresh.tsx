import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  PULL_HOLD_PX,
  PULL_MIN_REFRESH_MS,
  PULL_TRIGGER_PX,
  computePullDistance,
  computePullProgress,
  resolvePullPhase,
  shouldBlockPullToRefresh,
  shouldTriggerRefresh,
  type PullToRefreshPhase,
} from "@/lib/pull-to-refresh";
import { useChopGate } from "./provider";

const RING_RADIUS = 21;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const INTERACTIVE_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [data-no-pull-refresh='true'], [role='slider']";

function getWindowScrollY(): number {
  if (typeof window === "undefined") return 0;
  return Math.max(
    window.scrollY || 0,
    document.documentElement.scrollTop || 0,
    document.body.scrollTop || 0,
  );
}

function hasScrollableAncestorAboveTop(target: EventTarget | null): boolean {
  if (!(target instanceof Element) || typeof window === "undefined") return false;
  let el: Element | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    const isScrollable =
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      el.scrollHeight > el.clientHeight + 2;
    if (isScrollable && el.scrollTop > 1) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function isAnyDialogOpen(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [aria-modal="true"]',
    ),
  );
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

export function BrandedPullToRefresh() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const { refreshAccountSession } = useChopGate();

  const [pullPx, setPullPx] = useState(0);
  const [phase, setPhase] = useState<PullToRefreshPhase>("idle");
  const [isDragging, setIsDragging] = useState(false);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const activePullRef = useRef(0);
  const refreshingRef = useRef(false);
  const engagedRef = useRef(false);
  const hapticFiredRef = useRef(false);
  const canceledHorizontalRef = useRef(false);

  const runRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setPhase("refreshing");
    setIsDragging(false);
    setPullPx(PULL_HOLD_PX);
    activePullRef.current = PULL_HOLD_PX;

    const startedAt = Date.now();
    try {
      await Promise.allSettled([
        refreshAccountSession({ force: true }),
        queryClient.invalidateQueries(),
        router.invalidate(),
      ]);
    } catch {
      // Errors are surfaced by route/query boundaries; never show native reload chrome.
    }

    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(0, PULL_MIN_REFRESH_MS - elapsed);
    if (remaining > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, remaining));
    }

    refreshingRef.current = false;
    activePullRef.current = 0;
    setPullPx(0);
    setPhase("idle");
  }, [queryClient, refreshAccountSession, router]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const resetGesture = () => {
      startYRef.current = null;
      startXRef.current = null;
      engagedRef.current = false;
      hapticFiredRef.current = false;
      canceledHorizontalRef.current = false;
      setIsDragging(false);
      if (!refreshingRef.current) {
        activePullRef.current = 0;
        setPullPx(0);
        setPhase("idle");
      }
    };

    const onTouchStart = (event: TouchEvent) => {
      if (refreshingRef.current) return;
      const blocked = shouldBlockPullToRefresh({
        scrollY: getWindowScrollY(),
        hasScrollableAncestorAboveTop: hasScrollableAncestorAboveTop(event.target),
        isInteractiveTarget: isInteractiveTarget(event.target),
        isDialogOpen: isAnyDialogOpen(),
        isRefreshing: refreshingRef.current,
        isMultiTouch: event.touches.length !== 1,
      });
      if (blocked) {
        startYRef.current = null;
        startXRef.current = null;
        engagedRef.current = false;
        return;
      }

      const touch = event.touches[0];
      if (!touch) return;
      startYRef.current = touch.clientY;
      startXRef.current = touch.clientX;
      engagedRef.current = false;
      hapticFiredRef.current = false;
      canceledHorizontalRef.current = false;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (refreshingRef.current || startYRef.current === null || startXRef.current === null) return;
      if (canceledHorizontalRef.current) return;
      if (event.touches.length !== 1) {
        resetGesture();
        return;
      }

      const touch = event.touches[0];
      if (!touch) return;

      const deltaY = touch.clientY - startYRef.current;
      const deltaX = Math.abs(touch.clientX - startXRef.current);

      if (!engagedRef.current) {
        if (deltaY <= 0) {
          // Scrolling down the page normally — release control
          startYRef.current = null;
          startXRef.current = null;
          return;
        }
        if (deltaX > 12 && deltaX > deltaY) {
          // Horizontal swipe (carousel / chip row) — do not hijack
          canceledHorizontalRef.current = true;
          return;
        }
        if (deltaY < 8) return;
        if (getWindowScrollY() > 1) {
          startYRef.current = null;
          startXRef.current = null;
          return;
        }
        engagedRef.current = true;
        setIsDragging(true);
      }

      if (deltaY <= 0) {
        activePullRef.current = 0;
        setPullPx(0);
        setPhase("idle");
        return;
      }

      // Suppress native browser pull-to-refresh / overscroll reload spinner
      if (event.cancelable) {
        event.preventDefault();
      }

      const nextPull = computePullDistance(deltaY);
      const nextPhase = resolvePullPhase(false, nextPull);
      activePullRef.current = nextPull;
      setPullPx(nextPull);
      setPhase(nextPhase);

      if (nextPhase === "ready" && !hapticFiredRef.current) {
        hapticFiredRef.current = true;
        try {
          if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            navigator.vibrate(12);
          }
        } catch {
          // Haptics unsupported
        }
      } else if (nextPhase !== "ready") {
        hapticFiredRef.current = false;
      }
    };

    const onTouchEnd = () => {
      if (refreshingRef.current) return;
      const shouldRefresh = engagedRef.current && shouldTriggerRefresh(activePullRef.current);
      startYRef.current = null;
      startXRef.current = null;
      engagedRef.current = false;
      hapticFiredRef.current = false;
      canceledHorizontalRef.current = false;
      setIsDragging(false);

      if (shouldRefresh) {
        void runRefresh();
      } else {
        activePullRef.current = 0;
        setPullPx(0);
        setPhase("idle");
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [runRefresh]);

  const progress = phase === "refreshing" ? 1 : computePullProgress(pullPx, PULL_TRIGGER_PX);
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progress);
  const isVisible = phase !== "idle" || pullPx > 0;
  const translateY =
    phase === "refreshing"
      ? 10
      : isVisible
        ? Math.round(Math.min(18, Math.max(-72, pullPx * 0.56 - 44)))
        : -96;
  const emblemScale = phase === "refreshing" ? 1 : phase === "ready" ? 1.05 : 0.8 + progress * 0.2;

  return (
    <>
      <div
        className={`cg-ptr-topbar ${phase === "refreshing" ? "is-active" : ""}`}
        aria-hidden="true"
      />
      <div
        data-testid="branded-pull-to-refresh"
        data-state={phase}
        aria-live="polite"
        aria-hidden={!isVisible}
        className={`cg-ptr-host ${isVisible ? "is-visible" : ""} ${isDragging ? "is-dragging" : ""} ${phase === "ready" ? "is-ready" : ""} ${phase === "refreshing" ? "is-refreshing" : ""}`}
        style={{ transform: `translate3d(-50%, ${translateY}px, 0)` }}
      >
        <div className="cg-ptr-badge">
          <svg
            className="cg-ptr-ring"
            viewBox="0 0 48 48"
            width={48}
            height={48}
            aria-hidden="true"
          >
            <circle cx="24" cy="24" r={RING_RADIUS} className="cg-ptr-ring-track" />
            <circle
              cx="24"
              cy="24"
              r={RING_RADIUS}
              className="cg-ptr-ring-progress"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <div className="cg-ptr-emblem-wrap" style={{ transform: `scale(${emblemScale})` }}>
            <img
              src="/pwa-maskable-512x512.png?v=2"
              alt=""
              width={32}
              height={32}
              className="cg-ptr-emblem"
              draggable={false}
            />
          </div>
          {phase === "refreshing" && <span className="sr-only">Refreshing Chopify</span>}
        </div>
        <span className="cg-ptr-label">
          {phase === "refreshing" ? "Refreshing" : phase === "ready" ? "Release" : "Pull to reload"}
        </span>
      </div>
    </>
  );
}

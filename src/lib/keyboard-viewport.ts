import { useEffect } from "react";

export type ViewportMetrics = {
  innerHeight: number;
  visualHeight: number;
  offsetTop: number;
};

/**
 * Computes the on-screen soft keyboard height in CSS pixels from layout vs
 * visualViewport dimensions. Ignores tiny browser chrome fluctuations (< 80px).
 */
export function computeKeyboardInset(metrics: ViewportMetrics): number {
  const rawInset = Math.round(metrics.innerHeight - metrics.visualHeight - metrics.offsetTop);
  if (!Number.isFinite(rawInset) || rawInset < 80) {
    return 0;
  }
  return Math.min(rawInset, Math.round(metrics.innerHeight * 0.75));
}

function isEditableElement(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    return !["checkbox", "radio", "button", "submit", "reset", "file", "hidden"].includes(type);
  }
  return el.isContentEditable;
}

/**
 * Keeps focused inputs and their surrounding form submit button visible and
 * scrollable above mobile virtual keyboards on both iOS Safari and Android Chrome.
 */
export function useKeyboardViewport(): void {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const root = document.documentElement;
    let focusScrollTimer: number | null = null;

    const syncViewportVars = () => {
      const vv = window.visualViewport;
      if (!vv) {
        root.style.setProperty("--cg-keyboard-inset", "0px");
        root.style.setProperty("--cg-vvh", `${window.innerHeight}px`);
        delete root.dataset["cgKeyboardOpen"];
        return;
      }

      const inset = computeKeyboardInset({
        innerHeight: window.innerHeight,
        visualHeight: vv.height,
        offsetTop: vv.offsetTop,
      });

      root.style.setProperty("--cg-keyboard-inset", `${inset}px`);
      root.style.setProperty("--cg-vvh", `${Math.round(vv.height)}px`);
      if (inset > 0) {
        root.dataset["cgKeyboardOpen"] = "1";
      } else {
        delete root.dataset["cgKeyboardOpen"];
      }
    };

    const ensureFocusedControlVisible = (target: Element | null) => {
      if (!isEditableElement(target)) return;
      if (window.innerWidth > 900) return;

      const scrollTargetIntoView = () => {
        if (document.activeElement !== target) return;
        const rect = target.getBoundingClientRect();
        const visibleHeight = window.visualViewport?.height ?? window.innerHeight;
        // Leave room below the focused field so a submit button or next input is reachable.
        const safeTop = 72;
        const safeBottom = Math.max(140, visibleHeight - 76);

        if (rect.top < safeTop || rect.bottom > safeBottom) {
          try {
            target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
          } catch {
            target.scrollIntoView(false);
          }
        }
      };

      if (focusScrollTimer !== null) {
        window.clearTimeout(focusScrollTimer);
      }
      // Wait briefly for the mobile OS keyboard animation to settle.
      focusScrollTimer = window.setTimeout(scrollTargetIntoView, 220);
    };

    const onFocusIn = (event: FocusEvent) => {
      syncViewportVars();
      ensureFocusedControlVisible(event.target as Element | null);
    };

    const onFocusOut = () => {
      window.setTimeout(syncViewportVars, 120);
    };

    const onVisualViewportChange = () => {
      syncViewportVars();
      if (document.activeElement && isEditableElement(document.activeElement)) {
        ensureFocusedControlVisible(document.activeElement);
      }
    };

    syncViewportVars();
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("resize", syncViewportVars, { passive: true });
    window.visualViewport?.addEventListener("resize", onVisualViewportChange, { passive: true });
    window.visualViewport?.addEventListener("scroll", syncViewportVars, { passive: true });

    return () => {
      if (focusScrollTimer !== null) {
        window.clearTimeout(focusScrollTimer);
      }
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("resize", syncViewportVars);
      window.visualViewport?.removeEventListener("resize", onVisualViewportChange);
      window.visualViewport?.removeEventListener("scroll", syncViewportVars);
      root.style.removeProperty("--cg-keyboard-inset");
      root.style.removeProperty("--cg-vvh");
      delete root.dataset["cgKeyboardOpen"];
    };
  }, []);
}

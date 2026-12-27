import { AnimatePresence, motion, type HTMLMotionProps } from "framer-motion";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  getPageSlideKeyframes,
  MOBILE_PAGE_TRANSITION_EASE,
  MOBILE_PAGE_TRANSITION_MS,
  type SlideDirection,
} from "@/lib/mobile-nav-transition";

export const CHOPIFY_EASE = [0.22, 1, 0.36, 1] as const;

export const CHOPIFY_SPRING = {
  type: "spring",
  stiffness: 400,
  damping: 33,
  mass: 0.85,
} as const;

export const CHOPIFY_SOFT_SPRING = {
  type: "spring",
  stiffness: 320,
  damping: 28,
  mass: 0.9,
} as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function MotionPageTransition({
  transitionKey,
  routeKey,
  direction = 0,
  children,
  className,
}: {
  transitionKey: string;
  routeKey?: string;
  direction?: SlideDirection;
  children: ReactNode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastKeyRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Skip animation on initial app load (direction === 0), but animate
    // immediately when navigating between tabs/routes with a direction.
    if (lastKeyRef.current === null) {
      lastKeyRef.current = transitionKey;
      if (direction === 0) return;
    } else if (lastKeyRef.current === transitionKey) {
      return;
    } else {
      lastKeyRef.current = transitionKey;
    }

    if (prefersReducedMotion() || typeof el.animate !== "function") return;

    const existing = el.getAnimations();
    for (const anim of existing) {
      anim.cancel();
    }

    el.animate(getPageSlideKeyframes(direction), {
      duration: MOBILE_PAGE_TRANSITION_MS,
      easing: MOBILE_PAGE_TRANSITION_EASE,
      fill: "none",
    });
  }, [transitionKey, direction]);

  return (
    <div
      ref={containerRef}
      key={routeKey ?? transitionKey}
      className={className ? `cg-page-stage ${className}` : "cg-page-stage"}
      data-transition-key={transitionKey}
      data-slide-dir={direction}
    >
      {children}
    </div>
  );
}

function canUseIntersectionObserver(): boolean {
  return typeof window !== "undefined" && "IntersectionObserver" in window;
}

export function MotionFadeUp({
  children,
  delay = 0,
  className,
  inView = false,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  inView?: boolean;
}) {
  if (inView && canUseIntersectionObserver()) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: "some" }}
        transition={{ duration: 0.24, delay: Math.min(delay, 0.06), ease: CHOPIFY_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    );
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: Math.min(delay, 0.05), ease: CHOPIFY_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionStagger({
  children,
  className,
  stagger = 0.03,
  inView = false,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
  inView?: boolean;
}) {
  const variants = {
    hidden: {},
    visible: {
      transition: {
        staggerChildren: Math.min(stagger, 0.035),
      },
    },
  };
  const useInView = inView && canUseIntersectionObserver();
  return (
    <motion.div
      variants={variants}
      initial="hidden"
      {...(useInView
        ? { whileInView: "visible", viewport: { once: true, amount: "some" } }
        : { animate: "visible" })}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionStaggerItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 10 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.22, ease: CHOPIFY_EASE },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionCard({
  children,
  className,
  hoverLift = true,
  ...rest
}: HTMLMotionProps<"div"> & { hoverLift?: boolean }) {
  return (
    <motion.div
      {...(hoverLift ? { whileHover: { y: -3, transition: CHOPIFY_SPRING } } : {})}
      whileTap={{ scale: 0.988, transition: { duration: 0.1 } }}
      {...(className ? { className } : {})}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export function MotionValuePop({
  valueKey,
  children,
  className,
}: {
  valueKey: string | number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.span
      key={String(valueKey)}
      initial={{ opacity: 0.45, y: 4, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={CHOPIFY_SPRING}
      className={className ? `inline-block ${className}` : "inline-block"}
    >
      {children}
    </motion.span>
  );
}

export function MotionTabPanel({
  panelKey,
  children,
  className,
}: {
  panelKey: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={panelKey}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.22, ease: CHOPIFY_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

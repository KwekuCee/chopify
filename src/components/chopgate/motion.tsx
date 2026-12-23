import { AnimatePresence, motion, type HTMLMotionProps } from "framer-motion";
import type { ReactNode } from "react";

export const CHOPIFY_EASE = [0.22, 1, 0.36, 1] as const;

export const CHOPIFY_SPRING = {
  type: "spring",
  stiffness: 380,
  damping: 32,
  mass: 0.9,
} as const;

export const CHOPIFY_SOFT_SPRING = {
  type: "spring",
  stiffness: 280,
  damping: 26,
  mass: 1,
} as const;

export function MotionPageTransition({
  transitionKey,
  children,
  className,
}: {
  transitionKey: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      key={transitionKey}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: CHOPIFY_EASE }}
      className={className}
    >
      {children}
    </motion.div>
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
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: "some" }}
        transition={{ duration: 0.36, delay, ease: CHOPIFY_EASE }}
        className={className}
      >
        {children}
      </motion.div>
    );
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.34, delay, ease: CHOPIFY_EASE }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionStagger({
  children,
  className,
  stagger = 0.045,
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
        staggerChildren: stagger,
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
        hidden: { opacity: 0, y: 14, scale: 0.985 },
        visible: {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: { duration: 0.32, ease: CHOPIFY_EASE },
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

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { BrandLogo } from "./brand-logo";

const SPLASH_SESSION_KEY = "chopify_mobile_splash_seen";
const MOBILE_MAX_WIDTH = 767;
const SPLASH_DURATION_MS = 1850;
const REDUCED_MOTION_DURATION_MS = 650;

export function MobileSplashScreen() {
  const [visible, setVisible] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const dismiss = useCallback(() => {
    setVisible(false);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const forceSplash = params.get("splash") === "1";
    const isMobile = window.innerWidth <= MOBILE_MAX_WIDTH;
    if (!isMobile && !forceSplash) return;

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SPLASH_SESSION_KEY) === "1";
    } catch {
      alreadySeen = false;
    }

    if (alreadySeen && !forceSplash) return;

    const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReducedMotion(prefersReduced);
    setVisible(true);

    try {
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
    } catch {
      // Ignore storage errors (private mode)
    }
  }, []);

  useEffect(() => {
    if (!visible || typeof window === "undefined") return;

    const timeout = window.setTimeout(
      () => setVisible(false),
      reducedMotion ? REDUCED_MOTION_DURATION_MS : SPLASH_DURATION_MS,
    );

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setVisible(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [visible, reducedMotion]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="dialog"
          aria-modal="false"
          aria-label="Opening Chopify"
          data-testid="mobile-splash-screen"
          className="cg-mobile-splash"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: reducedMotion ? 1 : 1.03 }}
          transition={{ duration: reducedMotion ? 0.25 : 0.36, ease: [0.22, 1, 0.36, 1] }}
          onClick={dismiss}
        >
          <span className="cg-splash-glow cg-splash-glow-gold" aria-hidden="true" />
          <span className="cg-splash-glow cg-splash-glow-crimson" aria-hidden="true" />

          <div className="cg-splash-stage">
            <div className="cg-splash-emblem-wrap">
              {!reducedMotion && (
                <motion.span
                  className="cg-splash-ring"
                  aria-hidden="true"
                  initial={{ scale: 0.72, opacity: 0.7 }}
                  animate={{ scale: 1.52, opacity: 0 }}
                  transition={{ duration: 0.95, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
                />
              )}
              <motion.img
                src="/pwa-maskable-512x512.png?v=2"
                alt=""
                aria-hidden="true"
                className="cg-splash-emblem"
                width={84}
                height={84}
                initial={
                  reducedMotion ? { opacity: 0 } : { scale: 0.52, rotate: -14, opacity: 0, y: 8 }
                }
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : {
                        scale: [0.52, 1.08, 0.98, 1],
                        rotate: [-14, 5, -2, 0],
                        opacity: 1,
                        y: 0,
                      }
                }
                transition={{
                  duration: reducedMotion ? 0.25 : 0.68,
                  ...(reducedMotion ? {} : { times: [0, 0.52, 0.78, 1] }),
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            </div>

            <motion.div
              className="cg-splash-wordmark-wrap"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{
                duration: reducedMotion ? 0.25 : 0.52,
                delay: reducedMotion ? 0 : 0.32,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <BrandLogo className="cg-splash-wordmark" />
              {!reducedMotion && (
                <div className="cg-splash-shimmer-mask" aria-hidden="true">
                  <motion.span
                    className="cg-splash-shimmer"
                    initial={{ x: "-130%" }}
                    animate={{ x: "260%" }}
                    transition={{ duration: 0.95, delay: 0.6, ease: [0.4, 0, 0.2, 1] }}
                  />
                </div>
              )}
            </motion.div>

            <motion.p
              className="cg-splash-tagline"
              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: reducedMotion ? 0.2 : 0.42,
                delay: reducedMotion ? 0 : 0.52,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              Your lunch, sorted.
            </motion.p>

            <div className="cg-splash-progress-track" aria-hidden="true">
              <motion.span
                className="cg-splash-progress-fill"
                initial={{ scaleX: reducedMotion ? 1 : 0 }}
                animate={{ scaleX: 1 }}
                transition={{
                  duration: reducedMotion ? 0.2 : 1.15,
                  delay: reducedMotion ? 0 : 0.38,
                  ease: [0.22, 1, 0.36, 1],
                }}
              />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

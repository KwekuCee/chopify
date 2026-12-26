import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { motion } from "framer-motion";
import { CHOPIFY_EASE, CHOPIFY_SPRING } from "./motion";

type DashboardHeroProps = {
  eyebrow: string;
  title: string;
  description?: string;
  icon: LucideIcon;
  tone?: "account" | "vendor" | "courier" | "admin";
  children?: ReactNode;
};

export function DashboardHero({
  eyebrow,
  title,
  description,
  icon: Icon,
  tone = "account",
  children,
}: DashboardHeroProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, ease: CHOPIFY_EASE }}
      className={`dashboard-hero dashboard-hero-${tone}`}
    >
      <div className="dashboard-hero-main">
        <div className="dashboard-hero-kicker">
          <motion.span
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ ...CHOPIFY_SPRING, delay: 0.08 }}
            className="dashboard-hero-icon"
          >
            <Icon size={21} strokeWidth={1.8} />
          </motion.span>
          <span>{eyebrow}</span>
        </div>
        <h1>
          {title}
          <span>.</span>
        </h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children ? (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: 0.1, ease: CHOPIFY_EASE }}
          className="dashboard-hero-side"
        >
          {children}
        </motion.div>
      ) : null}
    </motion.section>
  );
}

type DashboardMetricProps = {
  label: string;
  value: ReactNode;
  detail: ReactNode;
  icon: LucideIcon;
  tone?: "green" | "gold" | "neutral";
};

export function DashboardMetric({
  label,
  value,
  detail,
  icon: Icon,
  tone = "green",
}: DashboardMetricProps) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -3, transition: CHOPIFY_SPRING }}
      whileTap={{ scale: 0.99 }}
      transition={{ duration: 0.32, ease: CHOPIFY_EASE }}
      className={`dashboard-metric dashboard-metric-${tone}`}
    >
      <div className="dashboard-metric-top">
        <span>{label}</span>
        <span className="dashboard-metric-icon">
          <Icon size={18} strokeWidth={1.8} />
        </span>
      </div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </motion.article>
  );
}

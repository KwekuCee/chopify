import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { motion } from "framer-motion";
import { CHOPIFY_SPRING } from "./motion";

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
    <section className={`dashboard-hero dashboard-hero-${tone}`}>
      <div className="dashboard-hero-main">
        <div className="dashboard-hero-kicker">
          <span className="dashboard-hero-icon">
            <Icon size={21} strokeWidth={1.8} />
          </span>
          <span>{eyebrow}</span>
        </div>
        <h1>
          {title}
          <span>.</span>
        </h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children ? <div className="dashboard-hero-side">{children}</div> : null}
    </section>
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
      initial={false}
      whileHover={{ y: -3, transition: CHOPIFY_SPRING }}
      whileTap={{ scale: 0.99 }}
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

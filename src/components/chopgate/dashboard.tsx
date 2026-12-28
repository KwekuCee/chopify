import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { BadgeCheck } from "lucide-react";
import { motion } from "framer-motion";
import { CHOPIFY_SPRING } from "./motion";

type DashboardHeroProps = {
  eyebrow?: string;
  title?: string;
  identityName?: string;
  verified?: boolean;
  verifiedLabel?: string;
  description?: string;
  icon: LucideIcon;
  avatarUrl?: string | null;
  avatarAlt?: string;
  hideLeadingVisual?: boolean;
  badge?: ReactNode;
  tone?: "account" | "vendor" | "courier" | "admin";
  children?: ReactNode;
};

export function DashboardHero({
  eyebrow,
  title,
  identityName,
  verified,
  verifiedLabel,
  description,
  icon: Icon,
  avatarUrl,
  avatarAlt,
  hideLeadingVisual = false,
  badge,
  tone = "account",
  children,
}: DashboardHeroProps) {
  const showIdentity = Boolean(identityName);
  return (
    <section className={`dashboard-hero dashboard-hero-${tone}`}>
      <div className="dashboard-hero-main">
        <div
          className={`dashboard-hero-kicker ${showIdentity ? "is-identity" : ""} ${
            hideLeadingVisual ? "no-visual" : ""
          }`}
        >
          {!hideLeadingVisual && (
            <span
              className={`dashboard-hero-icon ${
                avatarUrl ? "overflow-hidden ring-2 ring-white/30" : ""
              }`}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={avatarAlt || identityName || title || "Profile"}
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Icon size={21} strokeWidth={1.8} />
              )}
            </span>
          )}
          {showIdentity ? (
            <span className="dashboard-hero-identity">
              <strong className="dashboard-hero-identity-name">{identityName}</strong>
              {verified ? (
                <BadgeCheck
                  size={19}
                  className="shrink-0 text-[var(--dashboard-gold)]"
                  aria-label={verifiedLabel || "Verified"}
                />
              ) : null}
            </span>
          ) : eyebrow ? (
            <span>{eyebrow}</span>
          ) : null}
        </div>
        {title ? (
          <h1>
            {title}
            <span>.</span>
          </h1>
        ) : null}
        {badge ? <div className="mt-2">{badge}</div> : null}
        {description ? <p>{description}</p> : null}
      </div>
      {children ? <div className="dashboard-hero-side">{children}</div> : null}
    </section>
  );
}

type DashboardPageHeaderProps = {
  title: string;
  description?: string;
  children?: ReactNode;
};

export function DashboardPageHeader({ title, description, children }: DashboardPageHeaderProps) {
  return (
    <header className="dashboard-page-header">
      <div className="dashboard-page-header-main">
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {children ? <div className="dashboard-page-header-side">{children}</div> : null}
    </header>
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

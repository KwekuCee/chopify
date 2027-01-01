import type { ReactNode } from "react";
import { Search, X } from "lucide-react";

export function AdminPageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground text-balance">
          {title}
        </h1>
        {description ? (
          <p className="text-xs sm:text-[13px] leading-relaxed text-muted-foreground max-w-2xl">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

export type AdminStatItem = {
  label: string;
  value: string | number;
  detail?: string;
  tone?: "default" | "success" | "warning" | "danger";
};

export function AdminStatStrip({ items }: { items: AdminStatItem[] }) {
  const colsClass =
    items.length === 2
      ? "grid-cols-2"
      : items.length === 3
        ? "grid-cols-1 sm:grid-cols-3"
        : "grid-cols-2 lg:grid-cols-4";

  return (
    <div
      className={`grid ${colsClass} overflow-hidden rounded-2xl border border-border bg-card divide-y sm:divide-y-0 sm:divide-x divide-border`}
    >
      {items.map((item) => {
        const valueColor =
          item.tone === "success"
            ? "text-emerald-700 dark:text-emerald-400"
            : item.tone === "warning"
              ? "text-amber-700 dark:text-amber-400"
              : item.tone === "danger"
                ? "text-red-700 dark:text-red-400"
                : "text-foreground";
        return (
          <div key={item.label} className="min-w-0 px-4 py-3.5 sm:px-5 sm:py-4">
            <span className="block truncate text-[11.5px] font-medium text-muted-foreground">
              {item.label}
            </span>
            <strong
              className={`mt-1 block truncate text-xl sm:text-[22px] font-bold tracking-tight tabular-nums font-mono ${valueColor}`}
            >
              {item.value}
            </strong>
            {item.detail ? (
              <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                {item.detail}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function AdminSurface({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-border bg-card ${className}`}>
      {children}
    </section>
  );
}

export function AdminEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        {icon}
      </div>
      <div className="space-y-1 max-w-sm">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {action ? <div className="pt-1.5">{action}</div> : null}
    </div>
  );
}

export function AdminSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Search
        size={14}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="h-9 w-full rounded-xl border border-border bg-background pl-9 pr-8 text-xs text-foreground placeholder:text-muted-foreground transition-colors focus:border-primary focus:outline-none"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X size={12} />
        </button>
      ) : null}
    </div>
  );
}

export function AdminFilterTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
}: {
  items: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel ?? "Filter"}
      className="flex items-center gap-1 overflow-x-auto rounded-xl bg-muted/70 p-1"
    >
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-medium transition-colors ${
              active
                ? "bg-card text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>{item.label}</span>
            {typeof item.count === "number" ? (
              <span
                className={`tabular-nums font-mono text-[10.5px] ${
                  active ? "text-primary" : "text-muted-foreground/80"
                }`}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

const MONOGRAM_TONES = [
  "bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
  "bg-amber-50 text-amber-800 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
  "bg-sky-50 text-sky-800 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60",
  "bg-rose-50 text-rose-800 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60",
  "bg-stone-100 text-stone-800 border-stone-200/80 dark:bg-stone-800/70 dark:text-stone-200 dark:border-stone-700",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return (parts[0] ?? "").slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

function getToneIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % MONOGRAM_TONES.length;
}

export function AdminInitials({
  name,
  imageUrl,
  size = "md",
}: {
  name: string;
  imageUrl?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const sizeClass =
    size === "sm"
      ? "h-8 w-8 rounded-lg text-[10.5px]"
      : size === "lg"
        ? "h-11 w-11 rounded-xl text-sm"
        : "h-9 w-9 rounded-xl text-xs";
  const safeImg =
    imageUrl &&
    (imageUrl.startsWith("https://") ||
      imageUrl.startsWith("http://") ||
      (imageUrl.startsWith("/") && !imageUrl.startsWith("//")))
      ? imageUrl
      : null;

  if (safeImg) {
    return (
      <img
        src={safeImg}
        alt={name}
        referrerPolicy="no-referrer"
        className={`${sizeClass} shrink-0 border border-border object-cover`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex ${sizeClass} shrink-0 items-center justify-center border font-bold tracking-tight ${
        MONOGRAM_TONES[getToneIndex(name)]
      }`}
    >
      {getInitials(name)}
    </span>
  );
}

export function AdminStatusLabel({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "success" | "warning" | "danger" | "neutral";
}) {
  const textClass =
    tone === "success"
      ? "text-emerald-700 dark:text-emerald-400"
      : tone === "warning"
        ? "text-amber-700 dark:text-amber-400"
        : tone === "danger"
          ? "text-red-700 dark:text-red-400"
          : "text-muted-foreground";
  return (
    <span className={`whitespace-nowrap text-[11.5px] font-semibold capitalize ${textClass}`}>
      {label}
    </span>
  );
}

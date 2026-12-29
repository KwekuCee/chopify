import type { ReactNode } from "react";

/**
 * Wraps live page content or field groups with a frosted-blur loading lock.
 * While `loading` is true, fields gently blur and shimmer while preventing
 * premature taps; once data resolves, the veil smoothly unblurs and unlocks.
 */
export function DataLoadGate({
  loading,
  label = "Loading fresh details…",
  className = "",
  children,
}: {
  loading: boolean;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={`cg-load-gate ${loading ? "is-loading" : "is-ready"} ${className}`.trim()}
      data-loading-veil={loading ? "true" : "false"}
      aria-busy={loading}
    >
      <div className="cg-load-gate-content" inert={loading ? true : undefined}>
        {children}
      </div>
      {loading && (
        <div className="cg-load-gate-veil" role="status" aria-live="polite">
          <span className="cg-load-gate-shimmer" aria-hidden="true" />
          <span className="sr-only">{label}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Structured blurred placeholder layout for initial kitchen menu loading
 * when opening a kitchen link before catalog data has arrived.
 */
export function KitchenMenuBlurPlaceholder() {
  return (
    <div className="customer-layout" aria-hidden="true">
      <section className="home-content">
        <div className="cg-blur-block h-4 w-28 rounded-md mb-4" />
        <div className="cg-blur-block h-52 w-full rounded-2xl mb-5" />
        <div className="space-y-2.5 mb-6">
          <div className="cg-blur-block h-3 w-40 rounded" />
          <div className="cg-blur-block h-7 w-60 rounded-lg" />
          <div className="cg-blur-block h-4 w-full max-w-md rounded" />
        </div>
        <div className="cg-blur-block h-12 w-full rounded-xl mb-5" />
        <div className="menu-items">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="menu-item">
              <div className="cg-blur-block h-24 w-24 rounded-xl shrink-0" />
              <div className="flex-1 space-y-2 py-1">
                <div className="cg-blur-block h-3 w-20 rounded" />
                <div className="cg-blur-block h-4 w-44 rounded" />
                <div className="cg-blur-block h-3.5 w-full max-w-xs rounded" />
                <div className="flex items-center justify-between pt-2">
                  <div className="cg-blur-block h-4 w-16 rounded" />
                  <div className="cg-blur-block h-9 w-28 rounded-xl" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * Structured blurred placeholder for kitchen list cards on Home.
 */
export function HomeKitchensBlurPlaceholder() {
  return (
    <div className="vendor-grid" aria-hidden="true">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="vendor-card overflow-hidden">
          <div className="cg-blur-block h-36 sm:h-40 w-full" />
          <div className="p-3 space-y-2">
            <div className="cg-blur-block h-3.5 w-3/4 rounded" />
            <div className="cg-blur-block h-3 w-1/2 rounded" />
            <div className="flex items-center justify-between pt-1">
              <div className="cg-blur-block h-3 w-16 rounded" />
              <div className="cg-blur-block h-3 w-10 rounded" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Structured blurred placeholder for orders, account, vendor, or courier fields.
 */
export function PageFieldsBlurPlaceholder({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-border bg-card p-4 space-y-2.5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="cg-blur-block h-4 w-36 rounded" />
            <div className="cg-blur-block h-5 w-20 rounded-full" />
          </div>
          <div className="cg-blur-block h-3.5 w-full max-w-sm rounded" />
          <div className="cg-blur-block h-3.5 w-2/3 rounded" />
        </div>
      ))}
    </div>
  );
}

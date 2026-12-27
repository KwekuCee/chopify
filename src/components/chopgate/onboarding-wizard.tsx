import type { ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";

export type OnboardingWizardStep = {
  id: string;
  label: string;
  complete?: boolean;
};

export function OnboardingWizardShell({
  eyebrow,
  title,
  steps,
  activeStep,
  onSelectStep,
  onBack,
  onNext,
  onFinish,
  finishLabel = "Save & continue",
  busy = false,
  children,
}: {
  eyebrow: string;
  title: string;
  steps: OnboardingWizardStep[];
  activeStep: number;
  onSelectStep: (index: number) => void;
  onBack?: () => void;
  onNext?: () => void;
  onFinish?: () => void;
  finishLabel?: string;
  busy?: boolean;
  children: ReactNode;
}) {
  const safeIndex = Math.max(0, Math.min(activeStep, steps.length - 1));
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === steps.length - 1;
  const progressPct = steps.length > 1 ? Math.round(((safeIndex + 1) / steps.length) * 100) : 100;

  return (
    <section className="checkout-section space-y-5" aria-label={title}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h2 className="mt-0.5 text-lg font-extrabold tracking-tight text-foreground">
              {title}
            </h2>
          </div>
          <span className="subtle-tag tabular-nums">
            STEP {safeIndex + 1} OF {steps.length}
          </span>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Onboarding steps">
          {steps.map((step, index) => {
            const isActive = index === safeIndex;
            const isDone = Boolean(step.complete) || index < safeIndex;
            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectStep(index)}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : isDone
                      ? "border-emerald-500/40 bg-emerald-50 text-emerald-800 hover:border-emerald-600"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
              >
                {isDone && !isActive ? (
                  <Check size={13} strokeWidth={2.8} className="shrink-0" />
                ) : (
                  <span className="tabular-nums">{index + 1}.</span>
                )}
                <span className="truncate">{step.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>{children}</div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <button
          type="button"
          className="outline-button min-h-[42px]"
          disabled={isFirst || busy}
          onClick={() => (onBack ? onBack() : onSelectStep(Math.max(0, safeIndex - 1)))}
        >
          <ArrowLeft size={15} />
          Back
        </button>

        {isLast ? (
          <button
            type="button"
            className="primary-button min-h-[42px]"
            disabled={busy}
            onClick={() => onFinish?.()}
          >
            <Check size={15} />
            {busy ? "Saving..." : finishLabel}
          </button>
        ) : (
          <button
            type="button"
            className="primary-button min-h-[42px]"
            disabled={busy}
            onClick={() =>
              onNext ? onNext() : onSelectStep(Math.min(steps.length - 1, safeIndex + 1))
            }
          >
            Next step
            <ArrowRight size={15} />
          </button>
        )}
      </div>
    </section>
  );
}

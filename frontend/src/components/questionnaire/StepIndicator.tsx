import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

export function StepIndicator({
  steps,
  current,
  maxReached,
  onJump,
}: {
  steps: string[];
  current: number;
  maxReached: number;
  onJump: (i: number) => void;
}) {
  return (
    <nav aria-label="Questionnaire progress">
      <p className="mb-3 text-sm text-ink-muted sm:hidden">
        Step {current + 1} of {steps.length}: <span className="font-medium text-ink">{steps[current]}</span>
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-navy-100 sm:hidden" aria-hidden>
        <div className="h-full rounded-full bg-teal-600 transition-[width]" style={{ width: `${((current + 1) / steps.length) * 100}%` }} />
      </div>
      <ol className="hidden items-center sm:flex">
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const reachable = i <= maxReached;
          return (
            <li key={s} className="flex flex-1 items-center last:flex-none">
              <button
                type="button"
                disabled={!reachable}
                onClick={() => onJump(i)}
                aria-current={active ? 'step' : undefined}
                className="group flex items-center gap-2.5 disabled:cursor-default"
              >
                <span
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold transition-colors',
                    active ? 'bg-teal-600 text-white ring-4 ring-teal-600/15' : done ? 'bg-teal-600/90 text-white' : 'bg-navy-100 text-ink-muted',
                  )}
                >
                  {done ? <Check className="size-4" /> : i + 1}
                </span>
                <span className={cn('hidden text-sm font-medium xl:block', active ? 'text-ink' : 'text-ink-muted', reachable && 'group-hover:text-ink')}>
                  {s}
                </span>
              </button>
              {i < steps.length - 1 && <span className={cn('mx-3 h-px flex-1', done ? 'bg-teal-600' : 'bg-line')} aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

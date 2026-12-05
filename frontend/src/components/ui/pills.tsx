import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface PillOption {
  value: string;
  label: string;
  icon?: ReactNode;
  count?: number;
}

/** Horizontal pill filter (reference: category pills). Single-select radiogroup. */
export function PillFilter({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: PillOption[];
  value: string;
  onChange: (v: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('-mx-1 flex gap-2 overflow-x-auto px-1 pb-1', className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex h-12 shrink-0 items-center gap-2.5 rounded-full pr-5 pl-1.5 text-sm font-medium transition-colors',
              active ? 'bg-navy-900 text-white' : 'bg-white text-ink ring-1 ring-line hover:bg-mint-50',
              !o.icon && 'pl-5',
            )}
          >
            {o.icon && (
              <span className={cn('grid size-9 place-items-center rounded-full [&_svg]:size-4', active ? 'bg-white text-navy-900' : 'bg-canvas text-ink-soft')}>
                {o.icon}
              </span>
            )}
            {o.label}
            {o.count != null && (
              <span className={cn('rounded-full px-2 py-0.5 text-xs', active ? 'bg-white/15' : 'bg-canvas text-ink-muted')}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

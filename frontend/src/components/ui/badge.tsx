import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'teal' | 'navy' | 'amber' | 'info' | 'ok' | 'danger' | 'violet';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-canvas text-ink-soft border-line',
  teal: 'bg-mint-100 text-teal-800 border-mint-200',
  navy: 'bg-navy-100 text-navy-800 border-navy-100',
  amber: 'bg-amber-soft text-amber-ink border-amber-200/60',
  info: 'bg-info-soft text-info-ink border-blue-200/60',
  ok: 'bg-ok-soft text-ok-ink border-green-200/60',
  danger: 'bg-danger-soft text-danger-ink border-red-200/60',
  violet: 'bg-violet-50 text-violet-800 border-violet-200/70',
};

export function Badge({
  tone = 'neutral',
  className,
  ...p
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium [&_svg]:size-3',
        tones[tone],
        className,
      )}
      {...p}
    />
  );
}

/** Interest / subject chip. */
export function Chip({ className, ...p }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn('inline-flex items-center rounded-md bg-canvas px-2.5 py-1 text-sm text-ink ring-1 ring-line', className)}
      {...p}
    />
  );
}

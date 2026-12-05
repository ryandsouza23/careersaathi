import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { initials } from '@/utils/text';

export function Skeleton({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('animate-pulse rounded-md bg-navy-100/70', className)} {...p} />;
}

export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuenow={v}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-navy-100', className)}
    >
      <div className="h-full rounded-full bg-teal-600 transition-[width] duration-500" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Avatar({ name, className }: { name?: string; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-navy-900 text-sm font-semibold text-white', className)}
    >
      {initials(name)}
    </div>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn('border-line', className)} />;
}

export function KeyValue({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="mt-0.5 truncate text-[15px] text-ink">{children}</dd>
    </div>
  );
}

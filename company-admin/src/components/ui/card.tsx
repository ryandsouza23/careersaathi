import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Card({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-[28px] border border-line/70 bg-white', className)} {...p} />;
}

export function CardHeader({
  title,
  description,
  action,
  icon,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-6 pt-6', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-mint-100 text-teal-700 [&_svg]:size-4">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-9">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-6', className)} {...p} />;
}

export type Tint = 'mint' | 'sky' | 'amber' | 'green' | 'navy' | 'white';
export const TINT_BG: Record<Tint, string> = {
  mint: 'bg-mint-100',
  sky: 'bg-info-soft',
  amber: 'bg-amber-soft',
  green: 'bg-ok-soft',
  navy: 'bg-navy-900 text-white',
  white: 'bg-white border border-line/70',
};

/** Soft pastel card, used for highlight tiles (reference: colourful course cards). */
export function TintCard({ tint = 'mint', className, ...p }: HTMLAttributes<HTMLDivElement> & { tint?: Tint }) {
  return <div className={cn('rounded-[28px] p-6', TINT_BG[tint], className)} {...p} />;
}

/** Round white icon chip that sits on a tinted card. */
export function IconBubble({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-white text-navy-900 shadow-card [&_svg]:size-[18px]', className)}>
      {children}
    </span>
  );
}

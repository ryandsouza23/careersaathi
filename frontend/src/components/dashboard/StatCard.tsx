import type { ReactNode } from 'react';
import { IconBubble, TintCard, type Tint } from '@/components/ui/card';

const TONE_TINT: Record<'teal' | 'navy' | 'amber' | 'ok', Tint> = {
  teal: 'mint',
  navy: 'sky',
  amber: 'amber',
  ok: 'green',
};

/** Metric tile on a soft tinted background. Value must come from the backend. */
export function StatCard({
  label,
  value,
  icon,
  hint,
  tone = 'teal',
}: {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  hint?: ReactNode;
  tone?: 'teal' | 'navy' | 'amber' | 'ok';
}) {
  return (
    <TintCard tint={TONE_TINT[tone]} className="flex min-h-40 flex-col">
      <div className="flex items-center gap-3">
        <IconBubble>{icon}</IconBubble>
        <p className="text-sm font-medium text-ink-soft">{label}</p>
      </div>
      <p className="mt-auto pt-4 text-4xl font-medium tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-sm text-ink-soft">{hint}</p>}
    </TintCard>
  );
}

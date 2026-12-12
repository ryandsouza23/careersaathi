/** Small pieces shared by the panel's pages. */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import type { DataRequestStatus, InvoiceStatus, MemberStatus, SchoolStatus, SubscriptionStatus } from '@/types';

export const SCHOOL_STATUS: Record<SchoolStatus, { label: string; tone: BadgeTone }> = {
  pending_approval: { label: 'Waiting for approval', tone: 'amber' },
  active: { label: 'Active', tone: 'ok' },
  suspended: { label: 'Suspended', tone: 'danger' },
  offboarding: { label: 'Offboarding', tone: 'violet' },
  offboarded: { label: 'Offboarded', tone: 'neutral' },
};

export const SUB_STATUS: Record<SubscriptionStatus, { label: string; tone: BadgeTone }> = {
  trial: { label: 'Trial', tone: 'info' },
  active: { label: 'Active', tone: 'ok' },
  past_due: { label: 'Past due', tone: 'amber' },
  suspended: { label: 'Suspended', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export const INVOICE_STATUS: Record<InvoiceStatus, { label: string; tone: BadgeTone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  issued: { label: 'Issued', tone: 'info' },
  paid: { label: 'Paid', tone: 'ok' },
  overdue: { label: 'Overdue', tone: 'danger' },
  void: { label: 'Void', tone: 'neutral' },
};

export const MEMBER_STATUS: Record<MemberStatus, { label: string; tone: BadgeTone }> = {
  invited: { label: 'Invited', tone: 'info' },
  active: { label: 'Active', tone: 'ok' },
  disabled: { label: 'Disabled', tone: 'neutral' },
};

export const DATA_STATUS: Record<DataRequestStatus, { label: string; tone: BadgeTone }> = {
  open: { label: 'Open', tone: 'amber' },
  in_progress: { label: 'In progress', tone: 'info' },
  scheduled: { label: 'Deletion scheduled', tone: 'violet' },
  completed: { label: 'Completed', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'neutral' },
};

export function StatusBadge<K extends string>({ map, value }: { map: Record<K, { label: string; tone: BadgeTone }>; value: K }) {
  const m = map[value];
  return <Badge tone={m?.tone ?? 'neutral'}>{m?.label ?? value}</Badge>;
}

export const FEATURE_LABEL: Record<string, string> = {
  voice_calls: 'Voice counselling (app)',
  phone_calls: 'Phone calls',
  integrations: 'School system integrations',
  report_card_reading: 'Report-card reading',
  whatsapp: 'WhatsApp messages',
  sms: 'SMS messages',
  assessments: 'Assessments',
  analytics: 'Class analytics',
};

/** Number tile for dashboards. */
export function StatTile({ label, value, hint, tone = 'default', to }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'default' | 'danger' | 'amber' | 'ok'; to?: string }) {
  const body = (
    <>
      <p className="text-sm text-ink-muted">{label}</p>
      <p className={cn('mt-1 text-2xl font-semibold tabular-nums', tone === 'danger' && 'text-danger-ink', tone === 'amber' && 'text-amber-ink', tone === 'ok' && 'text-ok-ink')}>{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-muted">{hint}</p>}
    </>
  );
  const cls = 'block rounded-2xl border border-line/70 bg-white p-5';
  return to ? (
    <Link to={to} className={cn(cls, 'transition-colors hover:border-teal-600/50 hover:bg-mint-50/40')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Used / total bar (seats, limits). Turns amber at 80% and red at 100%. */
export function UsageBar({ used, total, label, className }: { used: number; total: number; label: string; className?: string }) {
  const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
  return (
    <div className={cn('min-w-24', className)}>
      <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-navy-100">
        <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-danger-ink' : pct >= 80 ? 'bg-amber-500' : 'bg-teal-600')} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Section({ title, description, action, children, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-[24px] border border-line/70 bg-white', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 pt-5 pb-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">
      {(error as Error).message ?? 'Something went wrong.'}
    </p>
  );
}

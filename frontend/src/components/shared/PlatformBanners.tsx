import { useEffect, useState } from 'react';
import { Ban, CreditCard, Eye, Info, TriangleAlert, Wrench, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBanners, useStructure } from '@/hooks/useAdmin';
import { isAdminRole } from '@/lib/permissions';
import { setReadOnly } from '@/services/api';
import { safeSession } from '@/lib/storage';
import { cn } from '@/lib/cn';
import type { PortalBanner } from '@/types/admin';

const DISMISSED = 'raahi.banners.dismissed';
const time = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

function Bar({ tone, icon, children, onDismiss }: { tone: 'info' | 'amber' | 'danger' | 'navy'; icon: React.ReactNode; children: React.ReactNode; onDismiss?: () => void }) {
  const tones = { info: 'bg-info-soft text-info-ink', amber: 'bg-amber-soft text-amber-ink', danger: 'bg-danger-soft text-danger-ink', navy: 'bg-navy-900 text-white' };
  return (
    <div role="status" className={cn('flex items-start gap-3 rounded-2xl px-4 py-3 text-sm', tones[tone])}>
      <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="-my-1 grid size-7 shrink-0 place-items-center rounded-lg hover:bg-black/5">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

/**
 * Messages from Raahi at the top of the school portal:
 * support session (read-only), trial ending, payment overdue, suspended, and announcements.
 */
export function PlatformBanners() {
  const { user } = useAuth();
  const admin = isAdminRole(user?.role);
  const structure = useStructure();
  const banners = useBanners(!!user);
  const [dismissed, setDismissed] = useState<string[]>(() => {
    try {
      return JSON.parse(safeSession.get(DISMISSED) ?? '[]');
    } catch {
      return [];
    }
  });
  const [suspended, setSuspended] = useState(false);
  const support = user?.supportSession && new Date(user.supportSession.endsAt).getTime() > Date.now() ? user.supportSession : undefined;

  useEffect(() => {
    setReadOnly(!!support);
    return () => setReadOnly(false);
  }, [support]);
  useEffect(() => {
    const on = () => setSuspended(true);
    window.addEventListener('raahi:school-suspended', on);
    return () => window.removeEventListener('raahi:school-suspended', on);
  }, []);

  const dismiss = (id: string) => {
    const next = [...dismissed, id];
    setDismissed(next);
    safeSession.set(DISMISSED, JSON.stringify(next));
  };
  const p = structure.data?.profile;
  const trialDays = p?.subscriptionStatus === 'trial' && p.trialEndsAt ? daysLeft(p.trialEndsAt) : null;
  const live = (banners.data ?? []).filter((b: PortalBanner) => !dismissed.includes(b.id) && new Date(b.endsAt).getTime() > Date.now());

  const items = [
    support && (
      <div key="support" className="sticky top-0 z-40">
        <Bar tone="navy" icon={<Eye />}>
          <strong>Raahi support is viewing this school (read-only) until {time(support.endsAt)}.</strong> {support.staffName}
          {support.reason ? `: ${support.reason}` : ''}. Changes are turned off.
        </Bar>
      </div>
    ),
    suspended && (
      <Bar key="suspended" tone="danger" icon={<Ban />}>
        <strong>Your school's Raahi account is suspended.</strong> Staff can't make changes and students can't call. Please contact Raahi.
      </Bar>
    ),
    admin && p?.subscriptionStatus === 'past_due' && (
      <Bar key="overdue" tone="danger" icon={<CreditCard />}>
        <strong>Payment overdue: contact Raahi.</strong> Your school's account will be suspended if it isn't paid soon. Settings → Plan & billing shows your invoices.
      </Bar>
    ),
    admin && trialDays != null && trialDays <= 14 && !dismissed.includes('trial') && (
      <Bar key="trial" tone="amber" icon={<Info />} onDismiss={() => dismiss('trial')}>
        <strong>{trialDays === 0 ? 'Your trial ends today.' : `Trial ends in ${trialDays} ${trialDays === 1 ? 'day' : 'days'}.`}</strong> Contact Raahi to choose a plan and keep everything you've set up.
      </Bar>
    ),
    ...live.map((b) => (
      <Bar key={b.id} tone={b.level === 'maintenance' ? 'navy' : b.level === 'warning' ? 'amber' : 'info'} icon={b.level === 'maintenance' ? <Wrench /> : b.level === 'warning' ? <TriangleAlert /> : <Info />} onDismiss={() => dismiss(b.id)}>
        <strong>{b.title}</strong> {b.message}
      </Bar>
    )),
  ].filter(Boolean);

  if (!items.length) return null;
  return <div className="mb-4 space-y-2">{items}</div>;
}

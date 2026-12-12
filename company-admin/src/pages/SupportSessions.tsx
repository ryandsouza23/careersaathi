import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Headset } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Notice } from '@/components/ui/admin';
import { EmptyState, QueryState } from '@/components/shared/States';
import { ErrorText, Section } from '@/components/shared/bits';
import { usePlatformMutation, useSupportSessions } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { time } from '@/lib/format';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import type { SupportSession } from '@/types';

/** Minutes left, updated every 30 s. */
function useMinutesLeft(endsAt: string) {
  const calc = () => Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 60000));
  const [m, setM] = useState(calc);
  useEffect(() => {
    const id = window.setInterval(() => setM(calc()), 30_000);
    return () => window.clearInterval(id);
  });
  return m;
}

function Row({ s, onEnd, showSchool }: { s: SupportSession; onEnd?: () => void; showSchool: boolean }) {
  const left = useMinutesLeft(s.endsAt);
  return (
    <li className="flex flex-wrap items-center gap-3 px-6 py-3">
      <span className="grid size-8 place-items-center rounded-full bg-info-soft text-info-ink">
        <Headset className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">
          {s.staffName}
          {showSchool && (
            <>
              {' '}in <Link to={`/schools/${s.schoolId}`} className="text-teal-700 hover:underline">{s.schoolName}</Link>
            </>
          )}
        </p>
        <p className="text-xs text-ink-muted">
          Until {time(s.endsAt)} IST ({left} min left) · {s.reason}
        </p>
      </div>
      {onEnd && (
        <Button size="sm" variant="outline" onClick={onEnd}>
          End
        </Button>
      )}
    </li>
  );
}

/** Active support sessions, optionally for one school. */
export function SupportSessionsPanel({ schoolId }: { schoolId?: string }) {
  const { user } = useAuth();
  const q = useSupportSessions();
  const [ending, setEnding] = useState<SupportSession | null>(null);
  const end = usePlatformMutation((id: string) => platform.endSupport(id), 'Support session ended');
  const mayEnd = can(user?.role, 'support.sessions');
  return (
    <Section title="Active support sessions" description="Read-only access to a school's portal. Each session ends on its own.">
      <QueryState query={q} compact>
        {(list) => {
          const rows = schoolId ? list.filter((s) => s.schoolId === schoolId) : list;
          return rows.length === 0 ? (
            <EmptyState icon={<Headset />} title="No active sessions" className="py-6" />
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {rows.map((s) => (
                <Row key={s.id} s={s} showSchool={!schoolId} onEnd={mayEnd ? () => setEnding(s) : undefined} />
              ))}
            </ul>
          );
        }}
      </QueryState>
      <ConfirmDialog
        open={!!ending}
        onClose={() => (setEnding(null), end.reset())}
        onConfirm={() => ending && end.mutate(ending.id, { onSuccess: () => setEnding(null) })}
        loading={end.isPending}
        title="End this support session?"
        description={ending ? `${ending.staffName} loses access to ${ending.schoolName} straight away.` : undefined}
        confirmLabel="End session"
      >
        <ErrorText error={end.error} />
      </ConfirmDialog>
    </Section>
  );
}

export default function SupportSessions() {
  return (
    <>
      <PageHeader title="Support sessions" description="Open a school as support from its page: Schools → a school → Open as support." />
      <Notice tone="info" className="mb-6">
        Support sessions are read-only, last 15 to 60 minutes and are recorded in the school's activity log and the audit log. Raahi staff never see counselling transcripts or summaries the student hasn't shared.
      </Notice>
      <SupportSessionsPanel />
    </>
  );
}

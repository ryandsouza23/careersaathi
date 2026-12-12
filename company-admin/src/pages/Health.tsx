import { Link } from 'react-router-dom';
import { CheckCircle2, CircleAlert, CircleX, RefreshCw } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { EmptyState, QueryState } from '@/components/shared/States';
import { Section, StatTile, UsageBar } from '@/components/shared/bits';
import { useHealth } from '@/hooks/queries';
import { number, time } from '@/lib/format';
import { cn } from '@/lib/cn';

const STATE = {
  ok: { label: 'Working', icon: CheckCircle2, cls: 'text-ok-ink bg-ok-soft' },
  degraded: { label: 'Slow or partly failing', icon: CircleAlert, cls: 'text-amber-ink bg-amber-soft' },
  down: { label: 'Down', icon: CircleX, cls: 'text-danger-ink bg-danger-soft' },
};

export default function Health() {
  const q = useHealth();
  return (
    <>
      <PageHeader
        title="Platform health"
        description="Refreshes every minute. Counts only; no personal data."
        actions={
          <Button variant="outline" onClick={() => q.refetch()} loading={q.isFetching}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      <QueryState query={q}>
        {(h) => (
          <div className="space-y-6">
            <p className="text-sm text-ink-muted" aria-live="polite">Checked at {time(h.checkedAt)} IST</p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {h.services.map((s) => {
                const S = STATE[s.status];
                return (
                  <div key={s.key} className="rounded-2xl border border-line/70 bg-white p-5">
                    <p className="text-sm font-medium">{s.name}</p>
                    <p className={cn('mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', S.cls)}>
                      <S.icon className="size-3.5" aria-hidden /> {S.label}
                    </p>
                    <p className="mt-3 text-xs text-ink-muted">
                      {s.latencyMs != null && `${number(s.latencyMs)} ms`}
                      {s.errorRate != null && ` · ${s.errorRate}% errors`}
                    </p>
                    {s.detail && <p className="mt-2 text-xs text-ink-soft">{s.detail}</p>}
                  </div>
                );
              })}
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Jobs waiting" value={number(h.queue.waiting)} hint={`${h.queue.running} running`} />
              <StatTile label="Failed jobs (24 h)" value={number(h.queue.failed24h)} tone={h.queue.failed24h ? 'amber' : 'default'} />
              <StatTile label="Server errors (24 h)" value={number(h.errors.last24h)} hint={`${h.errors.lastHour} in the last hour`} />
              <div className="rounded-2xl border border-line/70 bg-white p-5">
                <p className="text-sm text-ink-muted">Storage used</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{number(h.storage.usedGb)} GB</p>
                <UsageBar used={h.storage.usedGb} total={h.storage.totalGb} label="Storage used" className="mt-2" />
                <p className="mt-1 text-xs text-ink-muted">of {number(h.storage.totalGb)} GB</p>
              </div>
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <Section title="Server errors by hour" description="Last 24 hours">
                <div className="h-48 px-4 pb-4" role="img" aria-label={`Server errors in the last 24 hours: ${h.errors.last24h}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={h.errors.byHour}>
                      <XAxis dataKey="hour" tickLine={false} axisLine={false} interval={3} tick={{ fontSize: 11, fill: '#5d6c7e' }} />
                      <Tooltip formatter={(v) => [v, 'Errors']} contentStyle={{ borderRadius: 12, border: '1px solid #e3e8ee', fontSize: 12 }} cursor={{ fill: '#f2faf7' }} />
                      <Bar dataKey="count" fill="#b45309" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Section>
              <Section title="Sync failures by school" description="Last 24 hours">
                {h.syncFailures.length === 0 ? (
                  <EmptyState title="No sync failures" className="py-6" />
                ) : (
                  <Table label="Sync failures">
                    <THead>
                      <Th>School</Th>
                      <Th className="text-right">Failures</Th>
                      <Th>Last error</Th>
                    </THead>
                    <tbody>
                      {h.syncFailures.map((s) => (
                        <Tr key={s.schoolId}>
                          <Td><Link to={`/schools/${s.schoolId}`} className="font-medium hover:underline">{s.schoolName}</Link></Td>
                          <Td className="text-right tabular-nums">{s.count}</Td>
                          <Td className="text-xs text-ink-muted">{s.lastError}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Section>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}

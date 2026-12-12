import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { QueryState } from '@/components/shared/States';
import { Section } from '@/components/shared/bits';
import { useUsage } from '@/hooks/queries';
import { month, number } from '@/lib/format';
import type { SchoolDetail, UsageMonth } from '@/types';

function MiniChart({ title, data, k, limit, unit = '', color = '#0e8a83' }: { title: string; data: UsageMonth[]; k: keyof UsageMonth; limit?: number; unit?: string; color?: string }) {
  const rows = data.map((d) => ({ label: month(d.month).slice(0, 3), value: d[k] as number }));
  const latest = rows.at(-1)?.value ?? 0;
  const over = limit != null && latest >= limit;
  return (
    <div className="rounded-2xl border border-line/70 bg-white p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        <p className={over ? 'text-sm font-semibold text-danger-ink tabular-nums' : 'text-sm font-semibold tabular-nums'}>
          {number(latest)}{unit}
          {limit != null && <span className="font-normal text-ink-muted"> / {number(limit)}{unit}</span>}
        </p>
      </div>
      <div className="mt-3 h-36" role="img" aria-label={`${title}: ${rows.map((r) => `${r.label} ${r.value}`).join(', ')}${limit != null ? `. Limit ${limit}` : ''}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#e3e8ee" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#5d6c7e' }} />
            <YAxis tickLine={false} axisLine={false} width={44} tick={{ fontSize: 11, fill: '#5d6c7e' }} domain={[0, (max: number) => Math.max(max, limit ?? 0)]} />
            <Tooltip formatter={(v) => [`${number(Number(v))}${unit}`, title]} contentStyle={{ borderRadius: 12, border: '1px solid #e3e8ee', fontSize: 12 }} cursor={{ fill: '#f2faf7' }} />
            {limit != null && <ReferenceLine y={limit} stroke="#b42323" strokeDasharray="4 4" label={{ value: 'Limit', position: 'insideTopRight', fontSize: 11, fill: '#b42323' }} />}
            <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function UsageTab({ school }: { school: SchoolDetail }) {
  const q = useUsage(school.id);
  return (
    <Section title="Usage" description="Last 6 months. The current month is live; earlier months are nightly snapshots.">
      <div className="px-6 pb-6">
        <QueryState query={q}>
          {(u) => (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <MiniChart title="Active students" data={u.months} k="students" limit={u.limits.seats} />
              <MiniChart title="Voice minutes" data={u.months} k="voiceMinutes" limit={u.limits.voiceMinutes} />
              <MiniChart title="Calls" data={u.months} k="calls" />
              <MiniChart title="Phone calls" data={u.months} k="phoneCalls" />
              <MiniChart title="Messages sent" data={u.months} k="messages" />
              <MiniChart title="Storage" data={u.months} k="storageGb" limit={u.limits.storageGb} unit=" GB" />
              <MiniChart title="Staff accounts" data={u.months} k="staff" limit={u.limits.staffAccounts} />
              <MiniChart title="Syncs run" data={u.months} k="syncs" />
              <MiniChart title="Sync failures" data={u.months} k="syncFailures" color="#b45309" />
            </div>
          )}
        </QueryState>
      </div>
    </Section>
  );
}

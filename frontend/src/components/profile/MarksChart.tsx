import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { percent } from '@/utils/text';
import type { AcademicRecord } from '@/types/student';

const COLORS = ['#0E8A83', '#5FD3C6', '#1D3654', '#13A59C', '#2A4868', '#9ADFD6'];

/** Latest result per subject (as % of max), from institution-provided records. */
export function MarksChart({ records }: { records: AcademicRecord[] }) {
  const latest = new Map<string, AcademicRecord>();
  for (const r of records) {
    if (r.marks == null) continue;
    const prev = latest.get(r.subject);
    if (!prev || (r.date ?? '') > (prev.date ?? '')) latest.set(r.subject, r);
  }
  const rows = [...latest.values()].map((r) => ({
    subject: r.subject.length > 8 ? r.subject.slice(0, 7) + '…' : r.subject,
    full: r.subject,
    value: percent(r.marks, r.maxMarks) ?? 0,
    label: `${r.marks}${r.maxMarks ? `/${r.maxMarks}` : ''}`,
  }));
  if (!rows.length) return <p className="py-6 text-center text-sm text-ink-muted">No marks recorded yet.</p>;
  return (
    <div className="h-40 w-full" role="img" aria-label={`Latest marks: ${rows.map((r) => `${r.full} ${r.label}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <XAxis dataKey="subject" tickLine={false} axisLine={false} tick={{ fill: '#6b7a8c', fontSize: 11 }} interval={0} />
          <Tooltip
            cursor={{ fill: '#e7f5f1' }}
            contentStyle={{ borderRadius: 12, border: '1px solid #e3e8ee', fontSize: 13 }}
            formatter={(_v, _n, item) => [(item.payload as { label: string }).label, (item.payload as { full: string }).full]}
            labelFormatter={() => ''}
          />
          <Bar dataKey="value" radius={[10, 10, 10, 10]} maxBarSize={34}>
            {rows.map((_, i) => (
              <Cell key={i} fill={COLORS[i % COLORS.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

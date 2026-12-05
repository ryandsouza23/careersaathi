import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { monthLabel } from '@/utils/formatDate';

/** Sessions per month. Only rendered when the backend supplies sessionsByMonth. */
export function SessionsChart({ data }: { data: { month: string; count: number }[] }) {
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.month) }));
  return (
    <div className="h-56 w-full" role="img" aria-label={`Sessions per month: ${rows.map((r) => `${r.label} ${r.count}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e3e8ee" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#6b7a8c', fontSize: 12 }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: '#6b7a8c', fontSize: 12 }} />
          <Tooltip
            cursor={{ fill: '#e7f5f1' }}
            contentStyle={{ borderRadius: 10, border: '1px solid #e3e8ee', fontSize: 13 }}
            formatter={(v) => [v, 'Sessions']}
          />
          <Bar dataKey="count" fill="#0E8A83" radius={[6, 6, 0, 0]} maxBarSize={44} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

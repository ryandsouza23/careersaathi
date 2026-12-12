import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { month, rupees, rupeesShort } from '@/lib/format';

/** Revenue (payments received) by month. Amounts in paise. */
export function RevenueChart({ data, height = 260 }: { data: { month: string; amount: number }[]; height?: number }) {
  const rows = data.map((d) => ({ ...d, label: month(d.month).replace(' 20', " '") }));
  return (
    <div style={{ height }} role="img" aria-label={`Revenue by month. Latest month ${rupees(data.at(-1)?.amount ?? 0)}.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke="#e3e8ee" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#5d6c7e' }} />
          <YAxis tickLine={false} axisLine={false} width={64} tick={{ fontSize: 12, fill: '#5d6c7e' }} tickFormatter={(v: number) => rupeesShort(v)} />
          <Tooltip
            cursor={{ fill: '#f2faf7' }}
            formatter={(v) => [rupees(Number(v)), 'Received']}
            labelFormatter={(_l, p) => (p?.[0]?.payload ? month(p[0].payload.month) : '')}
            contentStyle={{ borderRadius: 12, border: '1px solid #e3e8ee', fontSize: 13 }}
          />
          <Bar dataKey="amount" fill="#0e8a83" radius={[6, 6, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

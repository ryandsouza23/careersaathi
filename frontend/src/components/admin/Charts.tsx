import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/** Chart colours, all taken from the existing design tokens (globals.css). */
export const SERIES = ['#0e8a83', '#2a4868', '#5fd3c6', '#1f5fae', '#8a5a06', '#1c7a43'];
const AXIS = { fill: '#5d6c7e', fontSize: 12 };
const TIP = { borderRadius: 10, border: '1px solid #e3e8ee', fontSize: 13 };

/** Horizontal bars, e.g. "what students are interested in". */
export function HBarChart({ data, label, valueLabel = 'Students' }: { data: { name: string; value: number }[]; label: string; valueLabel?: string }) {
  return (
    <div className="w-full" style={{ height: Math.max(180, data.length * 34) }} role="img" aria-label={`${label}: ${data.map((d) => `${d.name} ${d.value}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="#e3e8ee" />
          <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS} />
          <YAxis type="category" dataKey="name" width={96} tickLine={false} axisLine={false} tick={{ ...AXIS, fill: '#14283f' }} />
          <Tooltip cursor={{ fill: '#e7f5f1' }} contentStyle={TIP} formatter={(v) => [v, valueLabel]} />
          <Bar dataKey="value" fill={SERIES[0]} radius={[0, 6, 6, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Stacked columns, e.g. career clusters per grade. */
export function StackedBars({ data, keys, xKey, label }: { data: Record<string, string | number>[]; keys: string[]; xKey: string; label: string }) {
  return (
    <div className="h-72 w-full" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e3e8ee" />
          <XAxis dataKey={xKey} tickLine={false} axisLine={false} tick={AXIS} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={AXIS} />
          <Tooltip cursor={{ fill: '#e7f5f1' }} contentStyle={TIP} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          {keys.map((k, i) => (
            <Bar key={k} dataKey={k} stackId="a" fill={SERIES[i % SERIES.length]} maxBarSize={48} radius={i === keys.length - 1 ? [6, 6, 0, 0] : 0} stroke="#fff" strokeWidth={1} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Grouped columns: current vs previous (term-on-term). */
export function CompareBars({ data, label, aLabel, bLabel }: { data: { name: string; a: number; b?: number }[]; label: string; aLabel: string; bLabel: string }) {
  return (
    <div className="h-72 w-full" role="img" aria-label={`${label}: ${data.map((d) => `${d.name} ${d.a}%${d.b != null ? ` (was ${d.b}%)` : ''}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e3e8ee" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={AXIS} interval={0} />
          <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={AXIS} unit="%" />
          <Tooltip cursor={{ fill: '#e7f5f1' }} contentStyle={TIP} formatter={(v) => `${v}%`} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          <Bar dataKey="b" name={bLabel} fill={SERIES[2]} radius={[6, 6, 0, 0]} maxBarSize={28} />
          <Bar dataKey="a" name={aLabel} fill={SERIES[0]} radius={[6, 6, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Trend lines across terms, one line per subject. */
export function TrendLines({ data, keys, label }: { data: Record<string, string | number | null>[]; keys: string[]; label: string }) {
  return (
    <div className="h-72 w-full" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e3e8ee" />
          <XAxis dataKey="exam" tickLine={false} axisLine={false} tick={AXIS} />
          <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={AXIS} unit="%" />
          <Tooltip contentStyle={TIP} formatter={(v) => (v == null ? '—' : `${v}%`)} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          {keys.map((k, i) => (
            <Line key={k} type="monotone" dataKey={k} stroke={SERIES[i % SERIES.length]} strokeWidth={2.5} dot={{ r: 4 }} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

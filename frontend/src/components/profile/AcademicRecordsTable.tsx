import { SourceBadge } from '@/components/shared/SourceBadge';
import { formatDate } from '@/utils/formatDate';
import { percent } from '@/utils/text';
import { cn } from '@/lib/cn';
import type { AcademicRecord } from '@/types/student';

function scoreTone(p: number | null) {
  if (p == null) return 'bg-navy-100';
  if (p >= 85) return 'bg-teal-600';
  if (p >= 70) return 'bg-teal-500/80';
  return 'bg-navy-700/60';
}

/** Institution-provided marks. Responsive: table on desktop, stacked cards on mobile. */
export function AcademicRecordsTable({ records, showSource = true }: { records: AcademicRecord[]; showSource?: boolean }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs tracking-wide text-ink-muted uppercase">
              <th className="py-2.5 pr-4 font-medium">Subject</th>
              <th className="py-2.5 pr-4 font-medium">Assessment</th>
              <th className="py-2.5 pr-4 font-medium">Result</th>
              <th className="py-2.5 pr-4 font-medium">Date</th>
              {showSource && <th className="py-2.5 font-medium">Source</th>}
            </tr>
          </thead>
          <tbody>
            {records.map((r, i) => {
              const p = percent(r.marks, r.maxMarks);
              return (
                <tr key={r.id ?? r._id ?? i} className="border-b border-line/70 last:border-0">
                  <td className="py-3 pr-4 font-medium">{r.subject}</td>
                  <td className="py-3 pr-4 text-ink-soft">{r.assessmentName ?? '—'}</td>
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-3">
                      <span className="w-16 font-semibold tabular-nums">
                        {r.marks != null ? `${r.marks}${r.maxMarks ? `/${r.maxMarks}` : ''}` : r.grade ?? '—'}
                      </span>
                      {p != null && (
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-navy-100" aria-hidden>
                          <div className={cn('h-full rounded-full', scoreTone(p))} style={{ width: `${Math.min(p, 100)}%` }} />
                        </div>
                      )}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-ink-soft">{formatDate(r.date)}</td>
                  {showSource && (
                    <td className="py-3 text-ink-soft">
                      <span className="block max-w-56 truncate" title={r.source}>{r.source ?? '—'}</span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 md:hidden">
        {records.map((r, i) => (
          <li key={r.id ?? r._id ?? i} className="rounded-lg border border-line p-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-medium">{r.subject}</p>
              <p className="font-semibold tabular-nums">
                {r.marks != null ? `${r.marks}${r.maxMarks ? `/${r.maxMarks}` : ''}` : r.grade ?? '—'}
              </p>
            </div>
            <p className="mt-0.5 text-sm text-ink-muted">
              {[r.assessmentName, formatDate(r.date, '')].filter(Boolean).join(' · ')}
            </p>
            {showSource && r.source && <p className="mt-1 text-xs text-ink-muted">Source: {r.source}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

export function AcademicHighlights({ records }: { records: AcademicRecord[] }) {
  const sorted = [...records].filter((r) => r.marks != null).sort((a, b) => (percent(b.marks, b.maxMarks) ?? 0) - (percent(a.marks, a.maxMarks) ?? 0));
  if (!sorted.length) return <p className="text-sm text-ink-muted">No marks recorded yet.</p>;
  return (
    <ul className="space-y-2.5">
      {sorted.slice(0, 4).map((r, i) => {
        const p = percent(r.marks, r.maxMarks) ?? 0;
        return (
          <li key={r.id ?? r._id ?? i}>
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium">{r.subject}</span>
              <span className="tabular-nums text-ink-soft">{r.marks}{r.maxMarks ? `/${r.maxMarks}` : ''}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-100" aria-hidden>
              <div className={cn('h-full rounded-full', scoreTone(p))} style={{ width: `${Math.min(p, 100)}%` }} />
            </div>
          </li>
        );
      })}
      <li className="pt-1"><SourceBadge source="institution" /></li>
    </ul>
  );
}

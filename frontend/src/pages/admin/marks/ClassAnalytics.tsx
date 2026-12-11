import { useSearchParams, Link } from 'react-router-dom';
import { BarChart3, Medal, TriangleAlert } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { EmptyState, ErrorState, LoadingBlock } from '@/components/shared/States';
import { CompareBars } from '@/components/admin/Charts';
import { ClassSelect, ExamSelect, useMarksMeta } from '@/components/admin/MarksCommon';
import { useAnalytics } from '@/hooks/useAdmin';
import { useAuth } from '@/hooks/useAuth';
import { isTeacherRole } from '@/lib/permissions';

export default function ClassAnalytics() {
  const meta = useMarksMeta();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const teacher = isTeacherRole(user?.role);
  const mine = teacher ? [...new Set(meta.data?.myAssignments.map((a) => a.classId) ?? [])] : undefined;
  const examId = params.get('exam') || meta.currentExamId;
  const classId = params.get('class') || mine?.[0] || '10-A';
  const q = useAnalytics(classId, examId);
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    n.set(k, v);
    setParams(n, { replace: true });
  };
  const exam = meta.exams.find((e) => e.id === examId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-3">
        <ExamSelect value={examId} onChange={(v) => set('exam', v)} onlyPast />
        <ClassSelect value={classId} onChange={(v) => set('class', v)} only={mine} />
      </div>
      {q.isPending ? <Card><LoadingBlock rows={8} /></Card> : q.isError ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (() => {
        const d = q.data;
        const withMarks = d.subjectAverages.filter((s) => s.average > 0);
        if (!withMarks.length)
          return <Card><EmptyState icon={<BarChart3 />} title={`No marks for ${classId} in ${exam?.name ?? 'this exam'} yet`} description="Charts appear once teachers start entering marks." action={<Link className="text-sm font-medium text-teal-700 underline" to="/institution/marks">Go to marks</Link>} /></Card>;
        return (
          <>
            <Card>
              <CardHeader title={`Subject averages · ${classId}`} description={d.subjectAverages.some((s) => s.previous) ? 'Average percentage, compared with Unit Test 1.' : 'Average percentage per subject.'} icon={<BarChart3 />} />
              <CardBody>
                <CompareBars data={withMarks.map((s) => ({ name: s.subject, a: s.average, b: s.previous }))} label={`${classId} subject averages`} aLabel={exam?.name ?? 'This exam'} bLabel="Unit Test 1" />
                <Table label="Subject averages" className="mt-4">
                  <THead><Th>Subject</Th><Th className="text-right">Average</Th><Th className="text-right">Change</Th><Th className="text-right">Pass rate</Th></THead>
                  <tbody>
                    {withMarks.map((s) => {
                      const diff = s.previous ? Math.round((s.average - s.previous) * 10) / 10 : null;
                      return (
                        <Tr key={s.subject}>
                          <Td className="font-medium">{s.subject}</Td>
                          <Td className="text-right tabular-nums">{s.average}%</Td>
                          <Td className={`text-right tabular-nums ${diff == null ? 'text-ink-muted' : diff >= 0 ? 'text-ok-ink' : 'text-danger-ink'}`}>{diff == null ? '—' : `${diff >= 0 ? '▲' : '▼'} ${Math.abs(diff)}`}</Td>
                          <Td className="text-right tabular-nums">{s.passRate}%</Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </CardBody>
            </Card>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader title="Top performers" icon={<Medal />} />
                <CardBody>
                  <ol className="space-y-2">
                    {d.topPerformers.map((s, i) => (
                      <li key={s.studentId} className="flex items-center gap-3 text-sm">
                        <span className="grid size-7 place-items-center rounded-full bg-mint-100 font-semibold text-teal-800">{i + 1}</span>
                        <Link to={`/institution/students/${encodeURIComponent(s.studentId)}?tab=academics`} className="flex-1 font-medium hover:underline">{s.name}</Link>
                        <span className="tabular-nums">{s.percentage}%</span>
                      </li>
                    ))}
                  </ol>
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Below pass marks" description="Students who may need extra help." icon={<TriangleAlert />} />
                <CardBody>
                  {!d.belowPass.length ? <p className="text-sm text-ink-muted">Everyone with marks has passed every subject. 🎉</p> : (
                    <Table label="Below pass marks">
                      <THead><Th>Student</Th><Th>Subject</Th><Th className="text-right">Marks</Th></THead>
                      <tbody>
                        {d.belowPass.map((s) => (
                          <Tr key={`${s.studentId}-${s.subject}`}>
                            <Td><Link to={`/institution/students/${encodeURIComponent(s.studentId)}?tab=academics`} className="font-medium hover:underline">{s.name}</Link></Td>
                            <Td>{s.subject}</Td>
                            <Td className="text-right tabular-nums text-danger-ink">{s.marks} <span className="text-ink-muted">/ pass {s.passMarks}</span></Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </CardBody>
              </Card>
            </div>
          </>
        );
      })()}
    </div>
  );
}

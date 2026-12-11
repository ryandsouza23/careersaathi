import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BookOpenCheck, CalendarClock, ClipboardList, Compass, Eye, FileText, Flag, NotebookPen, ScrollText, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardBody, CardHeader, IconBubble, TintCard } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Checkbox, InlineError, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { useToast } from '@/components/ui/toast';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { AssessmentBadge } from './StatusBadges';
import { TrendLines } from './Charts';
import { DOC_TYPE_LABEL, DocIcon, DocumentPreviewDialog } from './DocumentPreview';
import {
  useAdminMutation,
  useMatches,
  useNotes,
  useResults,
  useStudentActivity,
  useStudentAssessments,
  useStudentBoardResults,
  useStudentDocuments,
} from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { roleLabel } from '@/lib/permissions';
import { formatDate, formatRelative } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { StudentDocument, StudentExamResult } from '@/types/admin';

const pctOf = (r: StudentExamResult['subjects'][number]) => (r.marks == null ? null : Math.round((r.marks / r.max) * 100));

/** Academics: every exam, trends across terms, strongest/weakest subjects, board results, original report cards. */
export function AcademicsTab({ studentId, otherRecords }: { studentId: string; otherRecords: React.ReactNode }) {
  const results = useResults(studentId);
  const board = useStudentBoardResults(studentId);
  const docs = useStudentDocuments(studentId);
  const [preview, setPreview] = useState<StudentDocument | null>(null);

  const analysis = useMemo(() => {
    const list = results.data ?? [];
    const subjects = [...new Set(list.flatMap((r) => r.subjects.map((s) => s.subject)))];
    const trend = list.map((r) => ({ exam: r.examName.replace(' 2025–26', ' ’26'), ...Object.fromEntries(r.subjects.map((s) => [s.subject, pctOf(s)])) }));
    const avg = subjects.map((sub) => {
      const vals = list.map((r) => r.subjects.find((s) => s.subject === sub)).map((s) => (s ? pctOf(s) : null)).filter((v): v is number => v != null);
      const latest = vals[vals.length - 1];
      const first = vals[0];
      return { sub, avg: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0, change: vals.length > 1 ? latest - first : 0 };
    });
    const sorted = [...avg].sort((a, b) => b.avg - a.avg);
    return { subjects, trend, strongest: sorted.slice(0, 2), weakest: sorted.slice(-2).reverse() };
  }, [results.data]);

  const reportCards = (docs.data ?? []).filter((d) => d.type === 'report_card' || d.type === 'marksheet');

  return (
    <div className="space-y-6">
      <QueryState query={results} loading={<Card><LoadingBlock rows={6} /></Card>} isEmpty={(d) => !d.length} empty={<Card><EmptyState icon={<BookOpenCheck />} title="No exam marks yet" description="Marks appear here once they are synced, imported or entered by teachers." action={<Link to="/institution/marks" className={buttonClasses('primary')}>Go to marks</Link>} /></Card>}>
        {(list) => (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <TintCard tint="green" className="flex gap-4">
                <IconBubble><TrendingUp /></IconBubble>
                <div>
                  <p className="text-sm font-medium text-ink-soft">Strongest subjects</p>
                  <ul className="mt-1 space-y-0.5">
                    {analysis.strongest.map((s) => <li key={s.sub} className="text-lg font-medium">{s.sub} <span className="text-sm font-normal text-ink-soft tabular-nums">avg {s.avg}%</span></li>)}
                  </ul>
                </div>
              </TintCard>
              <TintCard tint="amber" className="flex gap-4">
                <IconBubble><TrendingDown /></IconBubble>
                <div>
                  <p className="text-sm font-medium text-ink-soft">Needs most support</p>
                  <ul className="mt-1 space-y-0.5">
                    {analysis.weakest.map((s) => <li key={s.sub} className="text-lg font-medium">{s.sub} <span className="text-sm font-normal text-ink-soft tabular-nums">avg {s.avg}%{s.change ? ` · ${s.change > 0 ? '+' : ''}${s.change} since first exam` : ''}</span></li>)}
                  </ul>
                </div>
              </TintCard>
            </div>
            <Card>
              <CardHeader icon={<TrendingUp />} title="Trend across terms" description="Percentage per subject in each exam." />
              <CardBody>
                <TrendLines data={analysis.trend} keys={analysis.subjects} label={`Marks trend: ${analysis.trend.map((r) => `${r.exam}: ${analysis.subjects.map((s) => `${s} ${(r as Record<string, unknown>)[s] ?? '—'}%`).join(', ')}`).join('; ')}`} />
              </CardBody>
            </Card>
            {[...list].reverse().map((r) => (
              <Card key={r.examId} className="overflow-hidden">
                <CardHeader
                  icon={<BookOpenCheck />}
                  title={`${r.examName} · ${r.academicYear}`}
                  description={`${formatDate(r.date)}${r.percentage != null ? ` · Overall ${r.percentage}%` : ''}${r.rank ? ` · Rank ${r.rank} in class` : ''}`}
                  action={r.status === 'locked' ? <Badge tone="navy">Final (locked)</Badge> : r.status === 'approved' ? <Badge tone="ok">Approved</Badge> : <Badge tone="amber">Being entered</Badge>}
                />
                <Table className="mt-3" label={`${r.examName} marks`}>
                  <THead>
                    <Th>Subject</Th>
                    <Th className="text-right">Marks</Th>
                    <Th>Grade</Th>
                    <Th>Source</Th>
                  </THead>
                  <tbody>
                    {r.subjects.map((s) => (
                      <Tr key={s.subjectId}>
                        <Td className="font-medium">{s.subject}</Td>
                        <Td className="text-right tabular-nums">{s.code ? <Badge tone="amber">{t.marks.codes[s.code]}</Badge> : s.marks != null ? `${s.marks}/${s.max}` : <span className="text-ink-muted">Not entered</span>}</Td>
                        <Td className="font-medium">{s.grade ?? '—'}</Td>
                        <Td><SourceBadge source={s.source} /></Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            ))}
          </>
        )}
      </QueryState>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={<Award />} title="Board results" description="Grade 10 and 12 board marksheets." />
          <CardBody>
            <QueryState query={board} compact isEmpty={(d) => !d.length} empty={<p className="text-sm text-ink-muted">No board marksheet uploaded. Add one from Report Cards & Marks → Board marksheets.</p>}>
              {(d) => (
                <ul className="space-y-2">
                  {d.map((b) => (
                    <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas px-4 py-3">
                      <span><span className="font-medium">{b.board} {b.year}</span> <span className="text-sm text-ink-muted">Roll no. {b.rollNo}</span></span>
                      <span className="flex items-center gap-2"><span className="text-lg font-medium tabular-nums">{b.percentage}%</span><SourceBadge source={b.source} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </QueryState>
          </CardBody>
        </Card>
        <Card>
          <CardHeader icon={<FileText />} title="Original report cards" description="Always kept, so you can check against the marks above." />
          <CardBody>
            {reportCards.length ? (
              <ul className="space-y-2">
                {reportCards.map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => setPreview(d)} className="flex w-full items-center gap-3 rounded-xl bg-canvas px-4 py-3 text-left hover:bg-mint-50">
                      <DocIcon mime={d.mime} className="size-5 text-teal-700" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{d.fileName}</span>
                      <Eye className="size-4 text-ink-muted" aria-hidden /> <span className="sr-only">Preview</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">No report card files yet.</p>
            )}
          </CardBody>
        </Card>
      </div>
      {otherRecords}
      <DocumentPreviewDialog doc={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

export function DocumentsTab({ studentId }: { studentId: string }) {
  const q = useStudentDocuments(studentId);
  const [preview, setPreview] = useState<StudentDocument | null>(null);
  return (
    <Card className="overflow-hidden">
      <CardHeader icon={<FileText />} title="Document vault" description="Report cards, marksheets, ID and certificates for this student." action={<Link to="/institution/documents" className={buttonClasses('outline', 'sm')}>Upload files</Link>} />
      <div className="mt-4">
        <QueryState query={q} isEmpty={(d) => !d.length} empty={<EmptyState icon={<FileText />} title="No documents yet" description="Upload files named with the admission number (e.g. 0024_marksheet.pdf) and they'll appear here automatically." action={<Link to="/institution/documents" className={buttonClasses('primary')}>Upload documents</Link>} />}>
          {(d) => (
            <Table label="Documents">
              <THead><Th>File</Th><Th>Type</Th><Th>Year</Th><Th>Uploaded</Th><Th>Source</Th><Th><span className="sr-only">Preview</span></Th></THead>
              <tbody>
                {d.map((doc) => (
                  <Tr key={doc.id}>
                    <Td><span className="flex items-center gap-2 font-medium"><DocIcon mime={doc.mime} className="size-4 text-teal-700" />{doc.fileName}</span></Td>
                    <Td><Badge tone="teal">{DOC_TYPE_LABEL[doc.type]}</Badge></Td>
                    <Td>{doc.year}</Td>
                    <Td className="text-ink-soft">{formatDate(doc.uploadedAt)}</Td>
                    <Td><SourceBadge source={doc.source} /></Td>
                    <Td><Button variant="ghost" size="sm" onClick={() => setPreview(doc)}><Eye /> Preview</Button></Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </QueryState>
      </div>
      <DocumentPreviewDialog doc={preview} onClose={() => setPreview(null)} />
    </Card>
  );
}

export function AssessmentsTab({ studentId }: { studentId: string }) {
  const q = useStudentAssessments(studentId);
  return (
    <Card className="overflow-hidden">
      <CardHeader icon={<ClipboardList />} title="Assessments & results" description="Career-interest assessments assigned to this student." />
      <div className="mt-4">
        <QueryState query={q} isEmpty={(d) => !d.length} empty={<EmptyState icon={<ClipboardList />} title="No assessments for this grade" action={<Link to="/institution/assessments" className={buttonClasses('primary')}>Assign an assessment</Link>} />}>
          {(d) => (
            <Table label="Assessments">
              <THead><Th>Assessment</Th><Th>Status</Th><Th>Due</Th><Th>Result</Th></THead>
              <tbody>
                {d.map((a) => (
                  <Tr key={a.assessmentId}>
                    <Td className="font-medium">{a.name}</Td>
                    <Td><AssessmentBadge status={a.status} /></Td>
                    <Td className="text-ink-soft">{formatDate(a.dueDate)}</Td>
                    <Td>
                      {a.status === 'completed' && a.cluster ? (
                        <span className="flex flex-wrap items-center gap-1.5 text-sm">
                          Leans towards <strong>{a.cluster}</strong> <SourceBadge source="ai_generated" />
                        </span>
                      ) : (
                        <span className="text-sm text-ink-muted">Not finished yet</span>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </QueryState>
      </div>
    </Card>
  );
}

export function MatchesTab({ studentId }: { studentId: string }) {
  const q = useMatches(studentId);
  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm text-ink-muted"><Sparkles className="size-4 text-violet-700" aria-hidden /> AI suggestions to start conversations. They are not decisions and may be wrong.</p>
      <QueryState query={q} loading={<Card><LoadingBlock /></Card>} isEmpty={(d) => !d.length} empty={<Card><EmptyState icon={<Compass />} title="No career matches yet" description="Matches appear after the student finishes the Interest Explorer or a voice call." /></Card>}>
        {(d) => (
          <div className="grid gap-4 md:grid-cols-3">
            {d.map((m) => (
              <Card key={m.cluster}>
                <CardBody className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <IconBubble className="bg-mint-100 shadow-none"><Compass /></IconBubble>
                    <SourceBadge source="ai_generated" />
                  </div>
                  <h3 className="font-semibold">{m.cluster}</h3>
                  <div>
                    <div className="mb-1 flex justify-between text-sm"><span className="text-ink-muted">Fit</span><span className="font-medium tabular-nums">{m.fit}%</span></div>
                    <div className="h-2 rounded-full bg-navy-100"><div className="h-full rounded-full bg-violet-600/70" style={{ width: `${m.fit}%` }} /></div>
                  </div>
                  <p className="text-sm text-ink-soft">{m.why}</p>
                </CardBody>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}

export function NotesTab({ studentId, studentName }: { studentId: string; studentName: string }) {
  const q = useNotes(studentId);
  const toast = useToast();
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const add = useAdminMutation((v: { text: string; followUpDue?: string }) => adminService.addNote(studentId, v));
  const done = useAdminMutation((v: { id: string; done: boolean }) => adminService.updateNote(v.id, { done: v.done }));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
      <Card className="lg:self-start">
        <CardHeader icon={<NotebookPen />} title="Add a private note" description="Visible to school admins and counsellors only. Never to teachers or the student." />
        <CardBody>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await add.mutateAsync({ text, followUpDue: due || undefined });
                setText('');
                setDue('');
                toast('Note saved', { body: due ? `Follow-up flagged for ${formatDate(due)}.` : undefined });
              } catch {
                /* inline */
              }
            }}
          >
            <Field label="Note" htmlFor="note-text">
              <Textarea id="note-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={`What did you discuss with ${studentName.split(' ')[0]}? What should happen next?`} />
            </Field>
            <Field label="Follow up by" htmlFor="note-due" optional hint="Adds a follow-up flag and shows it on the calendar.">
              <Input id="note-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
            {add.error && <InlineError>{add.error instanceof ApiError ? add.error.message : t.errors.generic}</InlineError>}
            <Button type="submit" loading={add.isPending} disabled={!text.trim()}>Save note</Button>
          </form>
        </CardBody>
      </Card>
      <QueryState query={q} loading={<Card><LoadingBlock /></Card>} isEmpty={(d) => !d.length} empty={<Card><EmptyState icon={<NotebookPen />} title="No notes yet" description="Notes from counsellors and admins appear here, newest first." /></Card>}>
        {(d) => (
          <ul className="space-y-3">
            {d.map((n) => (
              <li key={n.id}>
                <Card>
                  <CardBody className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-medium">{n.authorName} <span className="font-normal text-ink-muted">· {roleLabel(n.authorRole)} · {formatRelative(n.createdAt)}</span></span>
                      {n.followUp && (
                        <label className={cn('flex items-center gap-2 rounded-full px-3 py-1', n.followUp.done ? 'bg-ok-soft text-ok-ink' : 'bg-amber-soft text-amber-ink')}>
                          <Checkbox checked={n.followUp.done} onChange={(v) => done.mutate({ id: n.id, done: v })} label="Follow-up done" />
                          <Flag className="size-3.5" aria-hidden /> {n.followUp.done ? 'Followed up' : `Follow up by ${formatDate(n.followUp.due)}`}
                        </label>
                      )}
                    </div>
                    <p className="text-[15px] leading-relaxed">{n.text}</p>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}

export function ActivityTab({ studentId }: { studentId: string }) {
  const q = useStudentActivity(studentId);
  return (
    <Card>
      <CardHeader icon={<ScrollText />} title="Activity" description="Changes to this student's record." />
      <CardBody>
        <QueryState query={q} isEmpty={(d) => !d.length} empty={<p className="py-6 text-center text-sm text-ink-muted">No changes recorded yet.</p>}>
          {(d) => (
            <ol className="space-y-3">
              {d.map((a) => (
                <li key={a.id} className="flex gap-3">
                  <CalendarClock className="mt-0.5 size-4 shrink-0 text-ink-muted" aria-hidden />
                  <div className="text-sm">
                    <p><strong>{a.actorName}</strong> {a.action.charAt(0).toLowerCase() + a.action.slice(1)}{a.reason ? ` — “${a.reason}”` : ''}</p>
                    <p className="text-ink-muted">{formatRelative(a.at)} · {a.target}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </QueryState>
      </CardBody>
    </Card>
  );
}

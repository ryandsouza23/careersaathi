import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CircleHelp,
  Compass,
  ExternalLink,
  GraduationCap,
  Heart,
  ListChecks,
  Pencil,
  Phone,
  Wrench,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Badge, Chip } from '@/components/ui/badge';
import { buttonClasses } from '@/components/ui/button';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { EmptyState, LoadingBlock, QueryState } from '@/components/shared/States';
import { useStudentId } from '@/hooks/useAuth';
import { useRecommendations, useStudentInterests } from '@/hooks/useStudents';
import { formatDate } from '@/utils/formatDate';
import { cn } from '@/lib/cn';
import type { CareerPathway } from '@/types/student';

const STATUS: Record<string, { label: string; tone: 'teal' | 'info' | 'amber' | 'neutral' }> = {
  exploring: { label: 'Exploring', tone: 'teal' },
  interested: { label: 'Interested in', tone: 'info' },
  worth_researching: { label: 'Worth researching', tone: 'amber' },
  set_aside: { label: 'Set aside for now', tone: 'neutral' },
};

const TINTS = ['bg-mint-100', 'bg-info-soft', 'bg-amber-soft', 'bg-ok-soft'];

function PathwayCard({ p, index }: { p: CareerPathway; index: number }) {
  const [open, setOpen] = useState(index === 0);
  const st = STATUS[p.status ?? 'exploring'] ?? { label: 'Possible pathway', tone: 'teal' as const };
  const Section = ({ icon, title, items }: { icon: React.ReactNode; title: string; items?: string[] }) =>
    items?.length ? (
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-ink-muted [&_svg]:size-4">{icon}{title}</p>
        <ul className="space-y-1 text-[15px]">
          {items.map((x) => <li key={x} className="flex gap-2"><span className="text-teal-600">•</span>{x}</li>)}
        </ul>
      </div>
    ) : null;

  return (
    <article className={cn('rounded-3xl p-5 sm:p-6', TINTS[index % TINTS.length])}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid size-9 place-items-center rounded-full bg-white text-teal-700"><Compass className="size-4" /></span>
        <Badge tone={st.tone} className="bg-white/80">{st.label}</Badge>
        {p.needsVerification && (
          <Badge tone="amber" className="bg-white/80" title="Requirements change — check official sources">
            <AlertTriangle /> Verify current details
          </Badge>
        )}
      </div>
      <h3 className="mt-4 text-xl font-semibold leading-snug">{p.title}</h3>
      {p.description && <p className="mt-1.5 text-[15px] text-ink-soft">{p.description}</p>}
      {p.rationale && (
        <p className="mt-3 rounded-2xl bg-white/70 p-3 text-sm">
          <span className="font-medium">Why it came up: </span>{p.rationale}
        </p>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-teal-800 hover:underline"
      >
        {open ? 'Hide details' : 'Show subjects, routes & next steps'}
        <ArrowRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="mt-4 grid gap-4 rounded-2xl bg-white p-4 sm:grid-cols-2">
          <Section icon={<BookOpen />} title="Relevant subjects" items={p.relevantSubjects} />
          <Section icon={<GraduationCap />} title="Possible education routes" items={p.educationRoutes} />
          <Section icon={<ListChecks />} title="Requirements to check" items={p.requirements} />
          <Section icon={<Wrench />} title="Skills to build" items={p.skills} />
          <Section icon={<ArrowRight />} title="Next steps" items={p.nextSteps} />
          {p.sources?.length ? (
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-medium text-ink-muted">Sources</p>
              <ul className="space-y-1 text-sm">
                {p.sources.map((s) => (
                  <li key={s.label}>
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-teal-700 hover:underline">
                        {s.label} <ExternalLink className="size-3.5" />
                      </a>
                    ) : (
                      s.label
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </article>
  );
}

export default function CareerJourney() {
  const studentId = useStudentId();
  const recs = useRecommendations(studentId);
  const interests = useStudentInterests(studentId);

  return (
    <>
      <PageHeader
        title="My Career Journey"
        description="Possibilities you've explored so far. Nothing here is a final decision — it grows as you do."
        actions={
          <>
            <Link to="/student/interests" className={buttonClasses('outline')}><Pencil /> Update interests</Link>
            <Link to="/student/request-call" className={buttonClasses('primary')}><Phone /> Talk it through</Link>
          </>
        }
      />
      <QueryState
        query={recs}
        loading={<Card><LoadingBlock rows={6} /></Card>}
        isEmpty={(d) => !d.pathways.length && !d.nextSteps?.length}
        empty={
          <Card>
            <EmptyState
              icon={<Compass />}
              title="Your journey starts with a conversation"
              description="After your first call, the interests, subjects and pathways you explore will appear here."
              action={<Link to="/student/request-call" className={buttonClasses('primary')}><Phone /> Request a Call</Link>}
            />
          </Card>
        }
      >
        {(d) => (
          <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Pathways you're exploring</h2>
                <SourceBadge source="ai_generated" />
              </div>
              {d.pathways.length ? (
                <div className="grid gap-4 lg:grid-cols-2">
                  {d.pathways.map((p, i) => <PathwayCard key={p.id ?? p.title} p={p} index={i} />)}
                </div>
              ) : (
                <Card><EmptyState title="No pathways yet" /></Card>
              )}
              <p className="flex gap-2 text-sm text-ink-muted">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Entrance exams, eligibility and fees change. Always check official websites before deciding anything.
              </p>
            </div>

            <aside className="space-y-6">
              <Card>
                <CardHeader icon={<Heart />} title="Interests explored" />
                <CardBody className="flex flex-wrap gap-1.5">
                  {(d.interestsExplored?.length ? d.interestsExplored : interests.data?.hobbies ?? []).map((x) => <Chip key={x}>{x}</Chip>)}
                  {!d.interestsExplored?.length && !interests.data?.hobbies?.length && <p className="text-sm text-ink-muted">None yet.</p>}
                </CardBody>
              </Card>
              {d.subjectsDiscussed?.length ? (
                <Card>
                  <CardHeader icon={<BookOpen />} title="Subjects discussed" />
                  <CardBody className="flex flex-wrap gap-1.5">
                    {d.subjectsDiscussed.map((x) => <Chip key={x}>{x}</Chip>)}
                  </CardBody>
                </Card>
              ) : null}
              {d.skillsToDevelop?.length ? (
                <Card>
                  <CardHeader icon={<Wrench />} title="Skills to develop" />
                  <CardBody className="flex flex-wrap gap-1.5">
                    {d.skillsToDevelop.map((x) => <Chip key={x}>{x}</Chip>)}
                  </CardBody>
                </Card>
              ) : null}
              {d.nextSteps?.length ? (
                <Card className="bg-navy-900 text-white">
                  <CardHeader title={<span className="text-white">Next steps</span>} />
                  <CardBody>
                    <ol className="space-y-3">
                      {d.nextSteps.map((x, i) => (
                        <li key={x} className="flex gap-3 text-[15px]">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-teal-500 text-xs font-semibold">{i + 1}</span>
                          {x}
                        </li>
                      ))}
                    </ol>
                  </CardBody>
                </Card>
              ) : null}
              {d.openQuestions?.length ? (
                <Card>
                  <CardHeader icon={<CircleHelp />} title="Questions to explore next" />
                  <CardBody>
                    <ul className="space-y-2 text-[15px]">
                      {d.openQuestions.map((x) => <li key={x}>{x}</li>)}
                    </ul>
                  </CardBody>
                </Card>
              ) : null}
              {d.generatedAt && <p className="text-xs text-ink-muted">Last updated {formatDate(d.generatedAt)}</p>}
            </aside>
          </div>
        )}
      </QueryState>
    </>
  );
}

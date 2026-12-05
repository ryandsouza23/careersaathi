import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Target } from 'lucide-react';
import { Chip } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import type { ProfileEvolutionField, ProfileEvolutionItem, StudentInterests } from '@/types/student';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[200px_1fr] sm:gap-4">
      <dt className="text-sm font-medium text-ink-muted">{label}</dt>
      <dd className="text-[15px] text-ink">{children}</dd>
    </div>
  );
}

function Chips({ items }: { items?: string[] }) {
  if (!items?.length) return <span className="text-ink-muted">—</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <Chip key={i}>{i}</Chip>
      ))}
    </div>
  );
}

function Text({ value }: { value?: string }) {
  return value?.trim() ? <>{value}</> : <span className="text-ink-muted">—</span>;
}

const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : undefined;

function itemTitle(i: ProfileEvolutionItem) {
  const when = fmtDate(i.changedAt);
  if (i.status === 'removed') return `You said this no longer applies${when ? ` (call on ${when})` : ''}${i.reason ? `: ${i.reason}` : ''}`;
  if (i.origin === 'conversation') return `New from your call${when ? ` on ${when}` : ''}${i.reason ? `: ${i.reason}` : ''}`;
  return 'From your questionnaire';
}

/** Chips coloured by where each answer came from: questionnaire, new in a call, or no longer true. */
export function EvolvingChips({ items, fallback }: { items?: ProfileEvolutionItem[]; fallback?: string[] }) {
  if (!items) return <Chips items={fallback} />;
  if (!items.length) return <span className="text-ink-muted">—</span>;
  const original = items.filter((i) => i.origin === 'questionnaire').length;
  const dropped = items.filter((i) => i.origin === 'questionnaire' && i.status === 'removed').length;
  const added = items.filter((i) => i.origin === 'conversation' && i.status === 'current').length;
  const changedALot = original > 0 && dropped >= Math.ceil(original / 2) && added > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {items.map((i) => (
          <span
            key={`${i.value}-${i.status}`}
            title={itemTitle(i)}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-sm ring-1',
              i.status === 'removed'
                ? 'bg-transparent text-ink-muted line-through decoration-ink-muted/60 ring-line [--tw-ring-style:dashed]'
                : i.origin === 'conversation'
                  ? 'bg-mint-100 font-medium text-teal-800 ring-teal-300'
                  : 'bg-canvas text-ink ring-line',
            )}
          >
            {i.status === 'current' && i.origin === 'conversation' && <Sparkles className="size-3.5" aria-hidden />}
            {i.status === 'removed' && <span className="sr-only">No longer: </span>}
            {i.value}
            {i.status === 'current' && i.origin === 'conversation' && <span className="sr-only"> (new from a call)</span>}
          </span>
        ))}
      </div>
      {changedALot && (
        <p className="text-sm text-amber-ink">This has changed a lot since your questionnaire, and that's completely normal.</p>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl bg-canvas px-3 py-2 text-xs text-ink-soft">
      <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-white ring-1 ring-line" />From your questionnaire</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-mint-100 ring-1 ring-teal-300" />New from your calls</span>
      <span className="inline-flex items-center gap-1.5"><span className="text-ink-muted line-through">abc</span>No longer true</span>
    </div>
  );
}

/** Read-only view of the student's answers: questionnaire, plus what changed in calls. */
export function InterestsPanel({ interests }: { interests: StudentInterests }) {
  const evo = interests.profileEvolution;
  const hasChanges =
    !!evo &&
    (Object.values(evo) as ProfileEvolutionItem[][]).some((list) => list.some((i) => i.origin === 'conversation' || i.status === 'removed'));
  const field = (f: ProfileEvolutionField, fallback?: string[]) => <EvolvingChips items={evo?.[f]} fallback={fallback} />;
  const focus = interests.focusAreas ?? [];
  return (
    <>
      {hasChanges && <Legend />}
      <dl className="divide-y divide-line/70">
        {focus.length > 0 && (
          <Row label="Where to focus next">
            <ul className="space-y-1.5">
              {focus.map((f) => (
                <li key={f.area} className="flex gap-2">
                  <Target className="mt-0.5 size-4 shrink-0 text-teal-700" aria-hidden />
                  <span>
                    <span className="font-medium">{f.area}</span>
                    {f.why && <span className="text-ink-soft"> — {f.why}</span>}
                    {f.sessionId && (
                      <Link to={`/student/sessions/${encodeURIComponent(f.sessionId)}`} className="ml-1.5 text-xs text-teal-700 underline-offset-2 hover:underline">
                        from your call{f.at ? ` on ${fmtDate(f.at)}` : ''}
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Row>
        )}
        <Row label="Hobbies & interests">{field('interests', interests.hobbies)}</Row>
        <Row label="Favourite subjects">{field('favoriteSubjects', interests.favoriteSubjects)}</Row>
        <Row label="Finds harder / less interesting">{field('difficultSubjects', interests.difficultSubjects)}</Row>
        <Row label="Enjoys learning about"><Text value={interests.enjoyLearningAbout} /></Row>
        <Row label="Activities"><Text value={interests.extracurriculars} /></Row>
        <Row label="Projects"><Text value={interests.projects} /></Row>
        <Row label="Competitions"><Text value={interests.competitions} /></Row>
        <Row label="Skills"><Text value={interests.skills} /></Row>
        <Row label="Enjoys practising"><Text value={interests.practiceExamples} /></Row>
        <Row label="Careers curious about">{field('curiousCareers', interests.curiousCareers)}</Row>
        <Row label="Wants to explore"><Text value={interests.wantToExplore} /></Row>
        <Row label="What matters in a career"><Chips items={interests.careerValues} /></Row>
        {interests.isUncertain && <Row label="Career certainty">Still exploring — not sure yet (that's completely fine)</Row>}
      </dl>
    </>
  );
}

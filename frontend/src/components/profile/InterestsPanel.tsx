import type { ReactNode } from 'react';
import { Chip } from '@/components/ui/badge';
import type { StudentInterests } from '@/types/student';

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

/** Read-only view of the student's questionnaire answers (student-provided information). */
export function InterestsPanel({ interests }: { interests: StudentInterests }) {
  return (
    <dl className="divide-y divide-line/70">
      <Row label="Hobbies & interests"><Chips items={interests.hobbies} /></Row>
      <Row label="Favourite subjects"><Chips items={interests.favoriteSubjects} /></Row>
      <Row label="Finds harder / less interesting"><Chips items={interests.difficultSubjects} /></Row>
      <Row label="Enjoys learning about"><Text value={interests.enjoyLearningAbout} /></Row>
      <Row label="Activities"><Text value={interests.extracurriculars} /></Row>
      <Row label="Projects"><Text value={interests.projects} /></Row>
      <Row label="Competitions"><Text value={interests.competitions} /></Row>
      <Row label="Skills"><Text value={interests.skills} /></Row>
      <Row label="Enjoys practising"><Text value={interests.practiceExamples} /></Row>
      <Row label="Careers curious about"><Chips items={interests.curiousCareers} /></Row>
      <Row label="Wants to explore"><Text value={interests.wantToExplore} /></Row>
      <Row label="What matters in a career"><Chips items={interests.careerValues} /></Row>
      {interests.isUncertain && <Row label="Career certainty">Still exploring — not sure yet (that's completely fine)</Row>}
    </dl>
  );
}

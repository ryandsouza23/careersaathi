import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Cloud, Pencil, Phone, Save } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody } from '@/components/ui/card';
import { Button, buttonClasses } from '@/components/ui/button';
import { Chip } from '@/components/ui/badge';
import { Field, Select, Textarea } from '@/components/ui/form';
import { KeyValue } from '@/components/ui/misc';
import { SourceBadge } from '@/components/shared/SourceBadge';
import { ErrorState, LoadingBlock } from '@/components/shared/States';
import { StepIndicator } from '@/components/questionnaire/StepIndicator';
import { ChipSelect } from '@/components/questionnaire/ChipSelect';
import { CAREER_IDEAS, CAREER_VALUES, HOBBY_OPTIONS, LANGUAGES, SUBJECT_OPTIONS } from '@/components/questionnaire/options';
import { useStudentId } from '@/hooks/useAuth';
import { useSaveInterests, useStudent, useStudentInterests } from '@/hooks/useStudents';
import type { StudentInterests } from '@/types/student';
import { formatRelative } from '@/utils/formatDate';
import { ApiError } from '@/services/api';

const text = z.string().trim().max(600, 'Please keep this under 600 characters').optional();
const schema = z.object({
  preferredLanguage: z.string().min(1, 'Choose the language you are most comfortable in'),
  hobbies: z.array(z.string()).min(1, 'Pick at least one thing you enjoy — anything counts'),
  favoriteSubjects: z.array(z.string()).min(1, 'Pick at least one subject you like'),
  difficultSubjects: z.array(z.string()),
  enjoyLearningAbout: text,
  extracurriculars: text,
  projects: text,
  competitions: text,
  skills: text,
  practiceExamples: text,
  curiousCareers: z.array(z.string()),
  wantToExplore: text,
  isUncertain: z.boolean(),
  careerValues: z.array(z.string()).max(5, 'Pick up to 5'),
});
type Values = z.infer<typeof schema>;

const STEPS = ['About you', 'Hobbies & interests', 'Academic interests', 'Strengths & activities', 'Aspirations', 'Review'];
const STEP_FIELDS: (keyof Values)[][] = [
  ['preferredLanguage'],
  ['hobbies'],
  ['favoriteSubjects', 'difficultSubjects', 'enjoyLearningAbout'],
  ['extracurriculars', 'projects', 'competitions', 'skills', 'practiceExamples'],
  ['curiousCareers', 'wantToExplore', 'isUncertain', 'careerValues'],
  [],
];

const EMPTY: Values = {
  preferredLanguage: 'English',
  hobbies: [],
  favoriteSubjects: [],
  difficultSubjects: [],
  enjoyLearningAbout: '',
  extracurriculars: '',
  projects: '',
  competitions: '',
  skills: '',
  practiceExamples: '',
  curiousCareers: [],
  wantToExplore: '',
  isUncertain: false,
  careerValues: [],
};

function fromApi(i: StudentInterests | null | undefined, lang?: string): Values {
  if (!i) return { ...EMPTY, preferredLanguage: lang || EMPTY.preferredLanguage };
  return {
    preferredLanguage: i.preferredLanguage || lang || 'English',
    hobbies: i.hobbies ?? [],
    favoriteSubjects: i.favoriteSubjects ?? [],
    difficultSubjects: i.difficultSubjects ?? [],
    enjoyLearningAbout: i.enjoyLearningAbout ?? '',
    extracurriculars: i.extracurriculars ?? '',
    projects: i.projects ?? '',
    competitions: i.competitions ?? '',
    skills: i.skills ?? '',
    practiceExamples: i.practiceExamples ?? '',
    curiousCareers: i.curiousCareers ?? [],
    wantToExplore: i.wantToExplore ?? '',
    isUncertain: !!i.isUncertain,
    careerValues: i.careerValues ?? [],
  };
}

function StepTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children && <p className="mt-1 text-ink-muted">{children}</p>}
    </div>
  );
}

export default function Onboarding() {
  const studentId = useStudentId();
  const student = useStudent(studentId);
  const interests = useStudentInterests(studentId);
  const save = useSaveInterests(studentId);

  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [done, setDone] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: EMPTY, mode: 'onTouched' });
  const { control, register, trigger, getValues, reset, formState: { errors } } = form;

  // Load existing answers once and resume where the student left off.
  // A 404 simply means the student hasn't started the questionnaire yet.
  const interestsMissing = interests.error instanceof ApiError && interests.error.isNotFound;
  useEffect(() => {
    if (ready || student.isPending || interests.isPending) return;
    if (interests.isError && !interestsMissing) return;
    setReady(true);
    const i = interestsMissing ? null : interests.data;
    reset(fromApi(i, student.data?.preferredLanguage));
    if (i?.status === 'completed') {
      setStep(5);
      setMaxReached(5);
    } else if (i?.lastCompletedStep) {
      const s = Math.min(i.lastCompletedStep, 5);
      setStep(s);
      setMaxReached(s);
    }
    if (i?.updatedAt) setSavedAt(i.updatedAt);
  }, [ready, interests.isPending, interests.isError, interestsMissing, interests.data, student.isPending, student.data, reset]);

  const persist = async (status: 'in_progress' | 'completed', lastCompletedStep: number) => {
    const v = getValues();
    const saved = await save.mutateAsync({ ...v, status, lastCompletedStep });
    setSavedAt(saved?.updatedAt ?? new Date().toISOString());
  };

  const goTo = (s: number) => {
    setStep(s);
    setMaxReached((m) => Math.max(m, s));
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const next = async () => {
    const ok = await trigger(STEP_FIELDS[step]);
    if (!ok) return;
    const already = interests.data?.status === 'completed';
    // Save progress as they go so they can return later.
    persist(already ? 'completed' : 'in_progress', Math.max(step + 1, interests.data?.lastCompletedStep ?? 0)).catch(() => undefined);
    goTo(step + 1);
  };

  const saveForLater = async () => {
    const ok = await trigger(STEP_FIELDS[step]);
    if (!ok) return;
    await persist(interests.data?.status === 'completed' ? 'completed' : 'in_progress', step).catch(() => undefined);
  };

  const finish = async () => {
    const ok = await trigger();
    if (!ok) {
      const firstBad = STEP_FIELDS.findIndex((f) => f.some((k) => form.getFieldState(k).invalid));
      if (firstBad >= 0) goTo(firstBad);
      return;
    }
    try {
      await persist('completed', 6);
      setDone(true);
      topRef.current?.scrollIntoView({ behavior: 'smooth' });
    } catch {
      /* error shown below */
    }
  };

  if (student.isError) return <Card><ErrorState error={student.error} onRetry={() => student.refetch()} /></Card>;
  if (interests.isError && !interestsMissing) return <Card><ErrorState error={interests.error} onRetry={() => interests.refetch()} /></Card>;
  if (!ready) return <Card><LoadingBlock rows={6} /></Card>;

  if (done) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardBody className="flex flex-col items-center px-6 py-12 text-center">
          <div className="grid size-14 place-items-center rounded-full bg-ok-soft text-ok-ink">
            <CheckCircle2 className="size-7" />
          </div>
          <h1 className="mt-5 text-2xl font-semibold">Thanks, {student.data?.name.split(' ')[0]}!</h1>
          <p className="mt-2 max-w-md text-ink-muted">
            Your answers are saved. CareerSaathi will use them to make your conversations about you. You can change
            them any time — interests often change, and that's perfectly fine.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/student/request-call" className={buttonClasses('primary', 'lg')}><Phone /> Talk to CareerSaathi</Link>
            <Link to="/student" className={buttonClasses('outline', 'lg')}>Go to my dashboard</Link>
          </div>
        </CardBody>
      </Card>
    );
  }

  const v = form.watch();
  const s = student.data;
  const ReviewSection = ({ i, title, children }: { i: number; title: string; children: ReactNode }) => (
    <section className="rounded-xl border border-line p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={() => goTo(i)}><Pencil /> Edit</Button>
      </div>
      <div className="space-y-3 text-[15px]">{children}</div>
    </section>
  );
  const chipsOrDash = (items: string[]) =>
    items.length ? <div className="flex flex-wrap gap-1.5">{items.map((x) => <Chip key={x}>{x}</Chip>)}</div> : <span className="text-ink-muted">—</span>;
  const textOrDash = (t?: string) => (t?.trim() ? t : <span className="text-ink-muted">—</span>);
  const L = ({ children }: { children: ReactNode }) => <p className="text-sm font-medium text-ink-muted">{children}</p>;

  return (
    <div ref={topRef} className="mx-auto max-w-4xl scroll-mt-24">
      <PageHeader
        title={interests.data?.status === 'completed' ? 'My Interests' : 'Tell us about you'}
        description="There are no right or wrong answers. Skip anything marked optional."
        actions={
          savedAt ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-ink-muted" aria-live="polite">
              <Cloud className="size-4" /> {save.isPending ? 'Saving…' : `Saved ${formatRelative(savedAt)}`}
            </span>
          ) : undefined
        }
      />
      <Card>
        <CardBody className="border-b border-line">
          <StepIndicator steps={STEPS} current={step} maxReached={maxReached} onJump={goTo} />
        </CardBody>
        <form onSubmit={(e) => e.preventDefault()} noValidate>
          <CardBody className="min-h-[340px] p-5 sm:p-8">
            {step === 0 && (
              <>
                <StepTitle title="About you">Your school has already shared a few details.</StepTitle>
                <dl className="mb-6 grid gap-4 rounded-xl bg-canvas p-4 sm:grid-cols-3">
                  <KeyValue label="Name">{s?.name ?? '—'}</KeyValue>
                  <KeyValue label="Class">{s ? `${s.class}${s.section ? ` – ${s.section}` : ''}` : '—'}</KeyValue>
                  <div className="flex items-end"><SourceBadge source="institution" /></div>
                </dl>
                <p className="mb-6 text-sm text-ink-muted">If your name or class is wrong, ask your school to update it.</p>
                <Field label="Which language would you like to talk in?" htmlFor="q-lang" error={errors.preferredLanguage?.message} className="max-w-sm">
                  <Select id="q-lang" {...register('preferredLanguage')}>
                    {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
                  </Select>
                </Field>
              </>
            )}

            {step === 1 && (
              <>
                <StepTitle title="What do you enjoy doing?">Pick as many as you like, or add your own.</StepTitle>
                <Controller
                  control={control}
                  name="hobbies"
                  render={({ field }) => (
                    <ChipSelect label="Hobbies and interests" options={HOBBY_OPTIONS} value={field.value} onChange={field.onChange} customLabel="Something else you enjoy" />
                  )}
                />
                {errors.hobbies && <p role="alert" className="mt-3 text-sm text-danger-ink">{errors.hobbies.message}</p>}
              </>
            )}

            {step === 2 && (
              <div className="space-y-8">
                <StepTitle title="Your subjects">Marks aren't everything — tell us what you actually enjoy.</StepTitle>
                <Field label="Favourite subjects" error={errors.favoriteSubjects?.message}>
                  <Controller control={control} name="favoriteSubjects" render={({ field }) => (
                    <ChipSelect label="Favourite subjects" options={SUBJECT_OPTIONS} value={field.value} onChange={field.onChange} customLabel="Another subject" />
                  )} />
                </Field>
                <Field label="Subjects you find difficult or less interesting" optional>
                  <Controller control={control} name="difficultSubjects" render={({ field }) => (
                    <ChipSelect label="Difficult subjects" options={SUBJECT_OPTIONS} value={field.value} onChange={field.onChange} allowCustom={false} />
                  )} />
                </Field>
                <Field label="What do you enjoy learning about?" htmlFor="q-learn" optional error={errors.enjoyLearningAbout?.message} hint="For example: how the human body works, how games are made, history of cricket…">
                  <Textarea id="q-learn" rows={3} {...register('enjoyLearningAbout')} />
                </Field>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-6">
                <StepTitle title="Strengths & activities">Everything here is optional. Small things count too.</StepTitle>
                <div className="grid gap-6 md:grid-cols-2">
                  <Field label="Clubs, teams or activities" htmlFor="q-extra" optional error={errors.extracurriculars?.message}>
                    <Textarea id="q-extra" rows={3} placeholder="e.g. school choir, cricket team" {...register('extracurriculars')} />
                  </Field>
                  <Field label="Projects you've made" htmlFor="q-proj" optional error={errors.projects?.message}>
                    <Textarea id="q-proj" rows={3} placeholder="e.g. science-fair model, a small website" {...register('projects')} />
                  </Field>
                  <Field label="Competitions" htmlFor="q-comp" optional error={errors.competitions?.message}>
                    <Textarea id="q-comp" rows={3} placeholder="e.g. district painting competition" {...register('competitions')} />
                  </Field>
                  <Field label="Skills you have" htmlFor="q-skills" optional error={errors.skills?.message}>
                    <Textarea id="q-skills" rows={3} placeholder="e.g. sketching, explaining things to friends" {...register('skills')} />
                  </Field>
                </div>
                <Field label="Something you enjoy practising — and how you practise it" htmlFor="q-prac" optional error={errors.practiceExamples?.message}>
                  <Textarea id="q-prac" rows={3} {...register('practiceExamples')} />
                </Field>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-8">
                <StepTitle title="Looking ahead">You don't need to have a career in mind. Being unsure is completely normal.</StepTitle>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-mint-50 p-4">
                  <input type="checkbox" className="mt-1 size-5 accent-teal-600" {...register('isUncertain')} />
                  <span>
                    <span className="font-medium">I'm not sure yet what I want to do</span>
                    <span className="block text-sm text-ink-muted">That's a great place to start exploring from.</span>
                  </span>
                </label>
                <Field label="Careers you're curious about" optional>
                  <Controller control={control} name="curiousCareers" render={({ field }) => (
                    <ChipSelect label="Careers you're curious about" options={CAREER_IDEAS} value={field.value} onChange={field.onChange} customLabel="Another career idea" />
                  )} />
                </Field>
                <Field label="Anything you'd like to explore?" htmlFor="q-explore" optional error={errors.wantToExplore?.message}>
                  <Textarea id="q-explore" rows={3} placeholder="e.g. careers that mix science and art" {...register('wantToExplore')} />
                </Field>
                <Field label="What matters most to you in a future career?" optional error={errors.careerValues?.message} hint="Pick up to 5.">
                  <Controller control={control} name="careerValues" render={({ field }) => (
                    <ChipSelect label="Career values" options={CAREER_VALUES} value={field.value} onChange={field.onChange} allowCustom={false} max={5} />
                  )} />
                </Field>
              </div>
            )}

            {step === 5 && (
              <div className="space-y-4">
                <StepTitle title="Review your answers">Check everything looks right. You can edit any section.</StepTitle>
                <ReviewSection i={0} title="About you">
                  <L>Preferred language</L>
                  <p>{v.preferredLanguage}</p>
                </ReviewSection>
                <ReviewSection i={1} title="Hobbies & interests">{chipsOrDash(v.hobbies)}</ReviewSection>
                <ReviewSection i={2} title="Academic interests">
                  <L>Favourite subjects</L>{chipsOrDash(v.favoriteSubjects)}
                  <L>Difficult or less interesting</L>{chipsOrDash(v.difficultSubjects)}
                  <L>Enjoys learning about</L><p>{textOrDash(v.enjoyLearningAbout)}</p>
                </ReviewSection>
                <ReviewSection i={3} title="Strengths & activities">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div><L>Activities</L><p>{textOrDash(v.extracurriculars)}</p></div>
                    <div><L>Projects</L><p>{textOrDash(v.projects)}</p></div>
                    <div><L>Competitions</L><p>{textOrDash(v.competitions)}</p></div>
                    <div><L>Skills</L><p>{textOrDash(v.skills)}</p></div>
                  </div>
                  <L>Enjoys practising</L><p>{textOrDash(v.practiceExamples)}</p>
                </ReviewSection>
                <ReviewSection i={4} title="Aspirations">
                  {v.isUncertain && <p className="text-teal-800">Not sure yet — still exploring</p>}
                  <L>Curious about</L>{chipsOrDash(v.curiousCareers)}
                  <L>Wants to explore</L><p>{textOrDash(v.wantToExplore)}</p>
                  <L>What matters most</L>{chipsOrDash(v.careerValues)}
                </ReviewSection>
              </div>
            )}
          </CardBody>

          {save.isError && (
            <p role="alert" className="mx-5 mb-4 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink sm:mx-8">
              Couldn't save: {(save.error as Error).message}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <Button type="button" variant="ghost" onClick={() => goTo(step - 1)} disabled={step === 0}>
              <ArrowLeft /> Back
            </Button>
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              {step < 5 && (
                <Button type="button" variant="outline" onClick={saveForLater} loading={save.isPending}>
                  <Save /> Save and finish later
                </Button>
              )}
              {step < 5 ? (
                <Button type="button" onClick={next}>
                  Next <ArrowRight />
                </Button>
              ) : (
                <Button type="button" onClick={finish} loading={save.isPending}>
                  <Check /> Save my answers
                </Button>
              )}
            </div>
          </div>
        </form>
      </Card>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, CloudUpload, FileSpreadsheet, Plus, RefreshCw, SkipForward, Trash2, X } from 'lucide-react';
import { Logo } from '@/components/layout/Logo';
import { PortalBackdrop } from '@/components/layout/Backdrops';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, ToggleChip } from '@/components/ui/form';
import { Chip } from '@/components/ui/badge';
import { InlineError, SaveIndicator, Stepper } from '@/components/ui/admin';
import { LoadingBlock } from '@/components/shared/States';
import { useToast } from '@/components/ui/toast';
import { useIntegrations, useOnboarding } from '@/hooks/useAdmin';
import { adminService } from '@/services/adminService';
import { ApiError } from '@/services/api';
import { useQueryClient } from '@tanstack/react-query';
import { adminKeys } from '@/hooks/useAdmin';
import { cn } from '@/lib/cn';
import { t } from '@/strings';
import type { OnboardingState } from '@/types/admin';
import type { Role } from '@/types/api';

const ALL_GRADES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
const SUBJECTS_LOWER = ['English', 'Hindi', 'Mathematics', 'Science', 'Social Science', 'Computer Applications', 'Sanskrit', 'Kannada'];
const SUBJECTS_UPPER = ['English', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Computer Science', 'Accountancy', 'Business Studies', 'Economics', 'History', 'Political Science', 'Psychology'];
const presetSubjects = (g: string) => (Number(g) >= 11 ? SUBJECTS_UPPER : SUBJECTS_LOWER.slice(0, Number(g) <= 5 ? 4 : 6));

const EMPTY: OnboardingState = {
  step: 0,
  completed: false,
  school: { name: '', city: '', state: '', principalName: '', phone: '' },
  board: 'CBSE',
  grades: [],
  sections: {},
  subjects: {},
  invites: [],
  integration: { skipped: false },
  studentsUploaded: false,
};

export default function SchoolOnboarding() {
  const q = useOnboarding();
  const integrations = useIntegrations();
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [s, setS] = useState<OnboardingState>(EMPTY);
  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [studentsChoice, setStudentsChoice] = useState<'upload' | 'sync' | 'later'>('upload');

  useEffect(() => {
    if (q.data) {
      setS(q.data);
      // A finished school re-opens the wizard at the start, to review.
      setStep(q.data.completed ? 0 : q.data.step);
      setMaxReached(q.data.completed ? 6 : q.data.step);
    }
  }, [q.data]);

  const patch = <K extends keyof OnboardingState>(k: K, v: OnboardingState[K]) => setS((x) => ({ ...x, [k]: v }));
  const steps = t.onboarding.steps;

  const validate = (): string | null => {
    if (step === 0) {
      if (!s.school.name.trim()) return t.errors.required('School name');
      if (!s.school.city.trim()) return t.errors.required('City');
    }
    if (step === 1 && !s.grades.length) return 'Choose at least one grade your school teaches.';
    if (step === 2) {
      const missing = s.grades.find((g) => !(s.sections[g] ?? []).length);
      if (missing) return `Grade ${missing} needs at least one section.`;
    }
    if (step === 3) {
      const missing = s.grades.find((g) => !(s.subjects[g] ?? []).length);
      if (missing) return `Grade ${missing} needs at least one subject.`;
    }
    if (step === 4) {
      const bad = s.invites.find((i) => !i.name.trim() || !/^\S+@\S+\.\S+$/.test(i.email));
      if (bad) return `Check the name and email for ${bad.name || 'the staff member you added'}.`;
    }
    return null;
  };

  const persist = async (nextStep: number, extra: Partial<OnboardingState> = {}) => {
    setSave('saving');
    try {
      await adminService.saveOnboarding({ ...s, ...extra, step: Math.max(nextStep, s.completed ? 6 : 0) });
      setSave('saved');
    } catch (e) {
      setSave('error');
      throw e;
    }
  };

  const go = async (next: number) => {
    setError(null);
    if (next > step) {
      const v = validate();
      if (v) return setError(v);
    }
    try {
      await persist(next);
      setStep(next);
      setMaxReached((m) => Math.max(m, next));
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.errors.generic);
    }
  };

  const finish = async () => {
    setError(null);
    try {
      await persist(6, { completed: true, studentsUploaded: studentsChoice !== 'later' });
      await Promise.all(s.invites.map((i) => adminService.inviteStaff(i).catch(() => undefined)));
      await qc.invalidateQueries({ queryKey: adminKeys.all });
      toast('Your school is set up', { body: s.invites.length ? `${s.invites.length} invites sent.` : undefined });
      if (s.integration.providerId && !s.integration.skipped && !integrations.data?.connection) navigate(`/institution/integrations/connect/${s.integration.providerId}`);
      else if (studentsChoice === 'upload') navigate('/institution/upload');
      else navigate('/institution');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.errors.generic);
    }
  };

  if (q.isPending) return <div className="p-10"><LoadingBlock rows={8} /></div>;

  return (
    <div className="relative min-h-dvh">
      <PortalBackdrop subtle />
      <header className="mx-auto flex max-w-4xl items-center justify-between px-5 pt-6">
        <Logo brand="raahi" />
        <div className="flex items-center gap-4">
          <SaveIndicator state={save === 'saved' ? 'saved' : save} />
          <Link to="/institution" className="text-sm text-ink-muted hover:text-ink">
            Finish later
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-8">
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">{t.onboarding.title}</h1>
        <p className="mt-2 mb-8 text-ink-muted">{t.onboarding.subtitle}</p>
        <Stepper steps={steps} current={step} maxReached={maxReached} onJump={(i) => void go(i)} />
        <Card className="animate-fade-up" key={step}>
          <CardBody className="space-y-6 sm:p-8">
            <div>
              <h2 className="text-xl font-semibold">{steps[step]}</h2>
            </div>
            <InlineError>{error}</InlineError>
            {step === 0 && <SchoolStep s={s} patch={patch} />}
            {step === 1 && <BoardStep s={s} setS={setS} />}
            {step === 2 && <SectionsStep s={s} setS={setS} />}
            {step === 3 && <SubjectsStep s={s} setS={setS} />}
            {step === 4 && <InviteStep s={s} setS={setS} />}
            {step === 5 && <IntegrationStep s={s} setS={setS} providers={integrations.data?.providers ?? []} connected={integrations.data?.connection?.displayName} />}
            {step === 6 && <StudentsStep value={studentsChoice} onChange={setStudentsChoice} syncing={!!s.integration.providerId && !s.integration.skipped} />}
          </CardBody>
          <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-4 sm:px-8">
            <Button variant="ghost" onClick={() => void go(step - 1)} disabled={step === 0}>
              <ArrowLeft /> {t.common.back}
            </Button>
            <div className="flex gap-2">
              {step === 5 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setS((x) => ({ ...x, integration: { skipped: true } }));
                    void go(6);
                  }}
                >
                  <SkipForward /> {t.onboarding.skip}
                </Button>
              )}
              {step < 6 ? (
                <Button onClick={() => void go(step + 1)} loading={save === 'saving'}>
                  {t.common.continue} <ArrowRight />
                </Button>
              ) : (
                <Button onClick={() => void finish()} loading={save === 'saving'}>
                  <Check /> {t.onboarding.finish}
                </Button>
              )}
            </div>
          </div>
        </Card>
      </main>
    </div>
  );
}

type StepProps = { s: OnboardingState; setS: React.Dispatch<React.SetStateAction<OnboardingState>> };

function SchoolStep({ s, patch }: { s: OnboardingState; patch: <K extends keyof OnboardingState>(k: K, v: OnboardingState[K]) => void }) {
  const set = (k: keyof OnboardingState['school'], v: string) => patch('school', { ...s.school, [k]: v });
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label="School name" htmlFor="ob-name" className="sm:col-span-2">
        <Input id="ob-name" value={s.school.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Nexus International School" />
      </Field>
      <Field label="City" htmlFor="ob-city">
        <Input id="ob-city" value={s.school.city} onChange={(e) => set('city', e.target.value)} />
      </Field>
      <Field label="State" htmlFor="ob-state" optional>
        <Input id="ob-state" value={s.school.state} onChange={(e) => set('state', e.target.value)} />
      </Field>
      <Field label="Principal's name" htmlFor="ob-principal" optional hint="Printed on report cards.">
        <Input id="ob-principal" value={s.school.principalName} onChange={(e) => set('principalName', e.target.value)} />
      </Field>
      <Field label="Office phone" htmlFor="ob-phone" optional>
        <Input id="ob-phone" inputMode="tel" value={s.school.phone} onChange={(e) => set('phone', e.target.value)} />
      </Field>
    </div>
  );
}

function BoardStep({ s, setS }: StepProps) {
  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Board</legend>
        <div role="radiogroup" className="grid gap-3 sm:grid-cols-3">
          {(['CBSE', 'ICSE', 'State'] as const).map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={s.board === b}
              onClick={() => setS((x) => ({ ...x, board: b }))}
              className={cn('rounded-2xl border p-4 text-left transition-colors', s.board === b ? 'border-teal-600 bg-mint-50 ring-2 ring-teal-600/20' : 'border-line hover:bg-canvas')}
            >
              <span className="block font-medium">{b === 'State' ? 'State board' : b}</span>
              <span className="text-sm text-ink-muted">{b === 'CBSE' ? 'A1–E grading preset' : b === 'ICSE' ? 'A+–E grading preset' : 'Distinction / First class preset'}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Grades your school teaches</legend>
        <p className="mb-3 text-sm text-ink-muted">Raahi is built for Grades 8–12. Add younger grades only if you want them in reports.</p>
        <div className="flex flex-wrap gap-2">
          {ALL_GRADES.map((g) => (
            <ToggleChip
              key={g}
              selected={s.grades.includes(g)}
              onToggle={() =>
                setS((x) => {
                  const grades = x.grades.includes(g) ? x.grades.filter((y) => y !== g) : [...x.grades, g].sort((a, b) => Number(a) - Number(b));
                  return { ...x, grades, sections: { ...x.sections, [g]: x.sections[g] ?? ['A', 'B'] }, subjects: { ...x.subjects, [g]: x.subjects[g] ?? presetSubjects(g) } };
                })
              }
            >
              Grade {g}
            </ToggleChip>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function SectionsStep({ s, setS }: StepProps) {
  const toggle = (g: string, sec: string) =>
    setS((x) => {
      const cur = x.sections[g] ?? [];
      return { ...x, sections: { ...x.sections, [g]: cur.includes(sec) ? cur.filter((y) => y !== sec) : [...cur, sec].sort() } };
    });
  const copyAll = () => setS((x) => ({ ...x, sections: Object.fromEntries(x.grades.map((g) => [g, x.sections[x.grades[0]] ?? []])) }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-muted">Tick the sections in each grade. Total: {s.grades.reduce((a, g) => a + (s.sections[g]?.length ?? 0), 0)} classes.</p>
        {s.grades.length > 1 && <Button variant="outline" size="sm" onClick={copyAll}>Use Grade {s.grades[0]}'s sections for all</Button>}
      </div>
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {s.grades.map((g) => (
          <li key={g} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="w-24 font-medium">Grade {g}</span>
            <div className="flex flex-wrap gap-1.5">
              {['A', 'B', 'C', 'D', 'E', 'F'].map((sec) => {
                const on = s.sections[g]?.includes(sec);
                return (
                  <button
                    key={sec}
                    type="button"
                    role="checkbox"
                    aria-checked={!!on}
                    aria-label={`Grade ${g} section ${sec}`}
                    onClick={() => toggle(g, sec)}
                    className={cn('grid size-10 place-items-center rounded-full border text-sm font-medium', on ? 'border-teal-600 bg-teal-600 text-white' : 'border-line bg-white hover:bg-mint-50')}
                  >
                    {sec}
                  </button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SubjectsStep({ s, setS }: StepProps) {
  const [custom, setCustom] = useState<Record<string, string>>({});
  const toggle = (g: string, sub: string) =>
    setS((x) => {
      const cur = x.subjects[g] ?? [];
      return { ...x, subjects: { ...x.subjects, [g]: cur.includes(sub) ? cur.filter((y) => y !== sub) : [...cur, sub] } };
    });
  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-muted">We filled in the usual {s.board} subjects. Remove what you don't teach and add anything missing.</p>
      {s.grades.map((g) => {
        const options = [...new Set([...presetSubjects(g), ...(Number(g) >= 11 ? SUBJECTS_UPPER : SUBJECTS_LOWER), ...(s.subjects[g] ?? [])])];
        return (
          <fieldset key={g} className="rounded-2xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold">Grade {g}</legend>
            <div className="flex flex-wrap gap-2">
              {options.map((sub) => (
                <ToggleChip key={sub} selected={!!s.subjects[g]?.includes(sub)} onToggle={() => toggle(g, sub)}>
                  {sub}
                </ToggleChip>
              ))}
            </div>
            <form
              className="mt-3 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const v = custom[g]?.trim();
                if (v) toggle(g, v);
                setCustom((c) => ({ ...c, [g]: '' }));
              }}
            >
              <Input aria-label={`Add a subject to Grade ${g}`} placeholder="Add another subject" value={custom[g] ?? ''} onChange={(e) => setCustom((c) => ({ ...c, [g]: e.target.value }))} className="h-10 max-w-xs" />
              <Button type="submit" variant="secondary" size="md"><Plus /> Add</Button>
            </form>
          </fieldset>
        );
      })}
    </div>
  );
}

function InviteStep({ s, setS }: StepProps) {
  const classes = useMemo(() => s.grades.flatMap((g) => (s.sections[g] ?? []).map((sec) => `${g}-${sec}`)), [s.grades, s.sections]);
  const subjectsFor = (cls: string) => s.subjects[cls.split('-')[0]] ?? [];
  const update = (i: number, p: Partial<OnboardingState['invites'][number]>) => setS((x) => ({ ...x, invites: x.invites.map((v, k) => (k === i ? { ...v, ...p } : v)) }));
  const [pick, setPick] = useState<Record<number, { cls: string; sub: string }>>({});
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">Teachers get an email to join. Each teacher only sees the classes and subjects you assign here. You can change this later in Settings.</p>
      {s.invites.map((inv, i) => (
        <div key={i} className="space-y-3 rounded-2xl border border-line p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_160px_auto]">
            <Input aria-label="Name" placeholder="Name" value={inv.name} onChange={(e) => update(i, { name: e.target.value })} />
            <Input aria-label="Email" type="email" placeholder="name@school.edu" value={inv.email} onChange={(e) => update(i, { email: e.target.value })} />
            <Select aria-label="Role" value={inv.role} onChange={(e) => update(i, { role: e.target.value as Role })}>
              <option value="instructor">Teacher</option>
              <option value="counsellor">Counsellor</option>
              <option value="institution_admin">School admin</option>
            </Select>
            <Button variant="ghost" size="icon" aria-label={`Remove ${inv.name || 'this person'}`} onClick={() => setS((x) => ({ ...x, invites: x.invites.filter((_, k) => k !== i) }))}>
              <Trash2 />
            </Button>
          </div>
          {inv.role === 'instructor' && (
            <div>
              <div className="flex flex-wrap gap-1.5">
                {inv.assignments.map((a) => (
                  <Chip key={a.classId + a.subjectId} className="gap-1.5">
                    {a.classId} · {a.subjectId}
                    <button type="button" aria-label={`Remove ${a.classId} ${a.subjectId}`} onClick={() => update(i, { assignments: inv.assignments.filter((x) => x !== a) })}>
                      <X className="size-3.5" />
                    </button>
                  </Chip>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Select aria-label="Class" className="h-10 w-28" value={pick[i]?.cls ?? ''} onChange={(e) => setPick((p) => ({ ...p, [i]: { cls: e.target.value, sub: '' } }))}>
                  <option value="">Class</option>
                  {classes.map((c) => <option key={c}>{c}</option>)}
                </Select>
                <Select aria-label="Subject" className="h-10 w-44" value={pick[i]?.sub ?? ''} onChange={(e) => setPick((p) => ({ ...p, [i]: { ...p[i], sub: e.target.value } }))} disabled={!pick[i]?.cls}>
                  <option value="">Subject</option>
                  {subjectsFor(pick[i]?.cls ?? '').map((x) => <option key={x}>{x}</option>)}
                </Select>
                <Button
                  variant="secondary"
                  disabled={!pick[i]?.cls || !pick[i]?.sub}
                  onClick={() => {
                    update(i, { assignments: [...inv.assignments, { classId: pick[i].cls, subjectId: pick[i].sub }] });
                    setPick((p) => ({ ...p, [i]: { cls: p[i].cls, sub: '' } }));
                  }}
                >
                  <Plus /> Assign
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}
      <Button variant="outline" onClick={() => setS((x) => ({ ...x, invites: [...x.invites, { name: '', email: '', role: 'instructor', assignments: [] }] }))}>
        <Plus /> Add a staff member
      </Button>
    </div>
  );
}

function IntegrationStep({ s, setS, providers, connected }: StepProps & { providers: { id: string; name: string; description: string }[]; connected?: string }) {
  if (connected)
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-ok-soft p-4 text-ok-ink">
        <Check className="mt-0.5 size-4" aria-hidden />
        <p>{connected} is already connected. Students, classes and marks will keep flowing in.</p>
      </div>
    );
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">If your school already uses a school management system (ERP), connect it so you never type the same data twice. Read-only: Raahi can't change anything in it. You'll finish connecting after setup.</p>
      <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
        {providers.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={s.integration.providerId === p.id}
            onClick={() => setS((x) => ({ ...x, integration: { providerId: p.id, skipped: false } }))}
            className={cn('rounded-2xl border p-4 text-left', s.integration.providerId === p.id ? 'border-teal-600 bg-mint-50 ring-2 ring-teal-600/20' : 'border-line hover:bg-canvas')}
          >
            <span className="flex items-center gap-2 font-medium"><RefreshCw className="size-4 text-teal-700" aria-hidden /> {p.name}</span>
            <span className="mt-1 block text-sm text-ink-muted">{p.description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function StudentsStep({ value, onChange, syncing }: { value: 'upload' | 'sync' | 'later'; onChange: (v: 'upload' | 'sync' | 'later') => void; syncing: boolean }) {
  const opts = [
    { id: 'upload' as const, icon: <CloudUpload />, title: 'Upload my student list now', body: 'Use the Excel or CSV file you already have. We check every row before anything is saved.' },
    { id: 'sync' as const, icon: <RefreshCw />, title: 'Students will come from my school system', body: syncing ? 'You chose a school system in the last step. Students arrive with the first sync.' : 'Choose this after connecting a school system in Integrations.' },
    { id: 'later' as const, icon: <FileSpreadsheet />, title: "I'll add students later", body: 'You can upload or add students any time from the Students page.' },
  ];
  return (
    <div role="radiogroup" className="grid gap-3">
      {opts.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn('flex items-start gap-3 rounded-2xl border p-4 text-left', value === o.id ? 'border-teal-600 bg-mint-50 ring-2 ring-teal-600/20' : 'border-line hover:bg-canvas')}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-teal-700 shadow-card [&_svg]:size-[18px]">{o.icon}</span>
          <span>
            <span className="block font-medium">{o.title}</span>
            <span className="text-sm text-ink-muted">{o.body}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button, buttonClasses } from '@/components/ui/button';
import { Field, Input, Select, Textarea, ToggleChip } from '@/components/ui/form';
import { Notice, Stepper, useUnsavedWarning } from '@/components/ui/admin';
import { KeyValue } from '@/components/ui/misc';
import { ErrorText, FEATURE_LABEL } from '@/components/shared/bits';
import { usePlans, usePlatformMutation } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { ApiError } from '@/services/api';
import { academicYears, BOARDS, INDIAN_STATES, PHONE_RE } from '@/lib/india';
import { date, istDateToIso, number, rupees, todayIst, toPaise } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { CreateSchoolInput, Plan } from '@/types';

const schema = z
  .object({
    name: z.string().trim().min(3, 'Enter the school name.'),
    code: z.string().trim().regex(/^\d{3,6}$/, 'Use 3 to 6 digits.'),
    board: z.enum(BOARDS),
    address: z.string().trim().min(5, 'Enter the street address.'),
    city: z.string().trim().min(2, 'Enter the city.'),
    state: z.string().min(1, 'Choose the state.'),
    academicYear: z.string().min(1),
    grades: z.array(z.number()).min(1, 'Choose at least one grade.'),
    contactName: z.string().trim().min(2, 'Enter a contact person.'),
    contactEmail: z.email('Enter a valid email.'),
    contactPhone: z.string().trim().regex(PHONE_RE, 'Enter a 10-digit Indian mobile number.'),
    planId: z.string().min(1, 'Choose a plan.'),
    seats: z.coerce.number<number>().int('Whole students only.').min(1, 'At least 1 seat.').max(100000, 'That looks too high.'),
    startMode: z.enum(['trial', 'paid']),
    trialDays: z.coerce.number<number>().int().min(1, 'At least 1 day.').max(90, 'Up to 90 days.'),
    startDate: z.string(),
    override: z.boolean(),
    overridePrice: z.string(),
    overrideReason: z.string(),
    adminName: z.string().trim().min(2, "Enter the school admin's name."),
    adminEmail: z.email('Enter a valid email.'),
  })
  .superRefine((v, ctx) => {
    if (v.startMode === 'paid' && !v.startDate) ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Choose a start date.' });
    if (v.override) {
      if (Number.isNaN(toPaise(v.overridePrice))) ctx.addIssue({ code: 'custom', path: ['overridePrice'], message: 'Enter an amount in rupees, like 1,25,000.' });
      if (!v.overrideReason.trim()) ctx.addIssue({ code: 'custom', path: ['overrideReason'], message: 'Say why the price is different. It goes in the audit log.' });
    }
  });
type Form = z.infer<typeof schema>;

const STEPS = ['School details', 'Plan', 'School admin', 'Review'];
const STEP_FIELDS: (keyof Form)[][] = [
  ['name', 'code', 'board', 'address', 'city', 'state', 'academicYear', 'grades', 'contactName', 'contactEmail', 'contactPhone'],
  ['planId', 'seats', 'startMode', 'trialDays', 'startDate', 'override', 'overridePrice', 'overrideReason'],
  ['adminName', 'adminEmail'],
];

export function listPrice(p: Plan | undefined, seats: number) {
  if (!p) return 0;
  return p.pricingModel === 'per_student' ? p.price * (seats || 0) : p.price;
}

export default function CreateSchool() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const plans = usePlans();
  const nextCode = useQuery({ queryKey: ['p', 'next-code'], queryFn: platform.nextCode, staleTime: 0 });
  const activePlans = useMemo(() => (plans.data ?? []).filter((p) => p.status === 'active'), [plans.data]);

  const form = useForm<Form>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: {
      name: '', code: '', board: 'CBSE', address: '', city: '', state: '', academicYear: academicYears()[1], grades: [8, 9, 10, 11, 12],
      contactName: '', contactEmail: '', contactPhone: '', planId: '', seats: 100, startMode: 'trial', trialDays: 30, startDate: todayIst(),
      override: false, overridePrice: '', overrideReason: '', adminName: '', adminEmail: '',
    },
  });
  const { register, control, setValue, getValues, trigger, formState, setError } = form;
  const e = formState.errors;
  const v = useWatch({ control }) as Form;
  useUnsavedWarning(formState.isDirty);

  useEffect(() => {
    if (nextCode.data && !getValues('code')) setValue('code', nextCode.data.code);
  }, [nextCode.data, getValues, setValue]);
  // Pick the trial plan by default, and the plan's included seats.
  useEffect(() => {
    if (!getValues('planId') && activePlans.length) {
      const trial = activePlans.find((p) => p.isTrial) ?? activePlans[0];
      setValue('planId', trial.id);
      setValue('seats', trial.includedSeats);
    }
  }, [activePlans, getValues, setValue]);

  const plan = activePlans.find((p) => p.id === v.planId);
  const price = listPrice(plan, Number(v.seats));
  const create = usePlatformMutation((b: CreateSchoolInput) => platform.createSchool(b), (s) => `${s.name} created. Invite sent to the school admin.`);

  const next = async () => {
    if (!(await trigger(STEP_FIELDS[step], { shouldFocus: true }))) return;
    const n = step + 1;
    setStep(n);
    setMaxStep((m) => Math.max(m, n));
    window.scrollTo({ top: 0 });
  };

  const submit = () => {
    const f = getValues();
    const body: CreateSchoolInput = {
      name: f.name.trim(), code: f.code.trim(), board: f.board, address: f.address.trim(), city: f.city.trim(), state: f.state, academicYear: f.academicYear,
      grades: [...f.grades].sort((a, b) => a - b), contactName: f.contactName.trim(), contactEmail: f.contactEmail.trim(), contactPhone: f.contactPhone.trim(),
      planId: f.planId, seats: Number(f.seats),
      ...(f.startMode === 'trial' ? { trialDays: Number(f.trialDays) } : { startDate: istDateToIso(f.startDate) }),
      ...(f.override ? { priceOverride: toPaise(f.overridePrice), priceOverrideReason: f.overrideReason.trim() } : {}),
      admin: { name: f.adminName.trim(), email: f.adminEmail.trim() },
    };
    create.mutate(body, {
      onSuccess: (s) => {
        form.reset(getValues());
        navigate(`/schools/${s.id}`, { replace: true });
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'DUPLICATE_CODE') {
          setStep(0);
          setError('code', { message: err.message });
        } else if (err instanceof ApiError && err.code === 'DUPLICATE_EMAIL') {
          setStep(2);
          setError('adminEmail', { message: err.message });
        }
      },
    });
  };

  return (
    <>
      <PageHeader title="Create school" back={{ to: '/schools', label: 'Schools' }} description="The school admin gets an invite and finishes setup in the school portal." />
      <div className="max-w-3xl rounded-[24px] border border-line/70 bg-white p-6 sm:p-8">
        <Stepper steps={STEPS} current={step} onJump={(i) => setStep(i)} maxReached={maxStep} />
        <form onSubmit={(ev) => ev.preventDefault()} noValidate>
          {step === 0 && (
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="School name" htmlFor="name" error={e.name?.message} className="sm:col-span-2">
                <Input id="name" {...register('name')} aria-invalid={!!e.name} />
              </Field>
              <Field label="School code" htmlFor="code" error={e.code?.message} hint={nextCode.data ? `Next free code: ${nextCode.data.code}. Every student ID starts with it, so it can't change later.` : 'Every student ID starts with this code, so it can’t change later.'}>
                <Input id="code" inputMode="numeric" {...register('code')} aria-invalid={!!e.code} className="font-mono" />
              </Field>
              <Field label="Board" htmlFor="board">
                <Select id="board" {...register('board')}>
                  {BOARDS.map((b) => <option key={b}>{b}</option>)}
                </Select>
              </Field>
              <Field label="Street address" htmlFor="address" error={e.address?.message} className="sm:col-span-2">
                <Textarea id="address" className="min-h-16" {...register('address')} aria-invalid={!!e.address} />
              </Field>
              <Field label="City" htmlFor="city" error={e.city?.message}>
                <Input id="city" {...register('city')} aria-invalid={!!e.city} />
              </Field>
              <Field label="State" htmlFor="state" error={e.state?.message}>
                <Select id="state" {...register('state')} aria-invalid={!!e.state}>
                  <option value="">Choose…</option>
                  {INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}
                </Select>
              </Field>
              <Field label="Academic year" htmlFor="ay">
                <Select id="ay" {...register('academicYear')}>
                  {academicYears().map((y) => <option key={y}>{y}</option>)}
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <p className="mb-2 text-sm font-medium" id="grades-label">Grades on Raahi</p>
                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="grades-label">
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((gr) => (
                    <ToggleChip
                      key={gr}
                      selected={v.grades?.includes(gr) ?? false}
                      onToggle={() => setValue('grades', v.grades.includes(gr) ? v.grades.filter((x) => x !== gr) : [...v.grades, gr], { shouldDirty: true, shouldValidate: true })}
                    >
                      {gr}
                    </ToggleChip>
                  ))}
                </div>
                {e.grades && <p role="alert" className="mt-1.5 text-sm text-danger-ink">{e.grades.message}</p>}
              </div>
              <p className="pt-2 text-sm font-semibold sm:col-span-2">School contact</p>
              <Field label="Contact person" htmlFor="cn" error={e.contactName?.message}>
                <Input id="cn" {...register('contactName')} placeholder="Principal or trustee" aria-invalid={!!e.contactName} />
              </Field>
              <Field label="Phone" htmlFor="cp" error={e.contactPhone?.message}>
                <Input id="cp" type="tel" {...register('contactPhone')} placeholder="+91 98765 43210" aria-invalid={!!e.contactPhone} />
              </Field>
              <Field label="Email" htmlFor="ce" error={e.contactEmail?.message} className="sm:col-span-2">
                <Input id="ce" type="email" {...register('contactEmail')} aria-invalid={!!e.contactEmail} />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-6">
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Plan</legend>
                {plans.isError && <ErrorText error={plans.error} />}
                <div className="grid gap-3 sm:grid-cols-2">
                  {activePlans.map((p) => (
                    <label key={p.id} className={cn('flex cursor-pointer flex-col rounded-2xl border p-4 transition-colors', v.planId === p.id ? 'border-teal-600 bg-mint-50 ring-2 ring-teal-600/20' : 'border-line hover:border-teal-600/40')}>
                      <span className="flex items-center gap-2">
                        <input type="radio" value={p.id} {...register('planId', { onChange: () => setValue('seats', p.includedSeats) })} className="accent-teal-600" />
                        <span className="font-medium">{p.name}</span>
                        <span className="ml-auto text-sm tabular-nums">{p.price === 0 ? 'Free' : `${rupees(p.price)}${p.pricingModel === 'per_student' ? ' / student' : ''} / ${p.period === 'yearly' ? 'year' : 'month'}`}</span>
                      </span>
                      <span className="mt-1 text-xs text-ink-muted">{p.description}</span>
                      <span className="mt-2 text-xs text-ink-soft">{p.features.map((f) => FEATURE_LABEL[f]).join(' · ')}</span>
                    </label>
                  ))}
                </div>
                {e.planId && <p role="alert" className="mt-1.5 text-sm text-danger-ink">{e.planId.message}</p>}
              </fieldset>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Seats (students)" htmlFor="seats" error={e.seats?.message} hint={plan ? `${plan.name} includes ${number(plan.includedSeats)}.` : undefined}>
                  <Input id="seats" type="number" min={1} {...register('seats')} aria-invalid={!!e.seats} />
                </Field>
                <div>
                  <p className="mb-1.5 text-sm font-medium">Price</p>
                  <p className="text-2xl font-semibold tabular-nums">{rupees(v.override && !Number.isNaN(toPaise(v.overridePrice)) ? toPaise(v.overridePrice) : price)}</p>
                  <p className="text-xs text-ink-muted">per {plan?.period === 'monthly' ? 'month' : 'year'}, before 18% GST{v.override ? ` (list price ${rupees(price)})` : ''}</p>
                </div>
              </div>
              <fieldset className="space-y-3">
                <legend className="mb-1 text-sm font-medium">Start</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" value="trial" {...register('startMode')} className="accent-teal-600" /> Start with a free trial
                </label>
                {v.startMode === 'trial' && (
                  <Field label="Trial length (days)" htmlFor="td" error={e.trialDays?.message} className="ml-6 max-w-48">
                    <Input id="td" type="number" min={1} max={90} {...register('trialDays')} />
                  </Field>
                )}
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" value="paid" {...register('startMode')} className="accent-teal-600" /> Start the paid plan on a date
                </label>
                {v.startMode === 'paid' && (
                  <Field label="Start date" htmlFor="sd" error={e.startDate?.message} className="ml-6 max-w-56">
                    <Input id="sd" type="date" {...register('startDate')} />
                  </Field>
                )}
              </fieldset>
              <div className="rounded-2xl border border-line p-4">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" {...register('override')} className="size-4 accent-teal-600" /> Use a different price for this school
                </label>
                {v.override && (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <Field label="Price per period (₹, before GST)" htmlFor="op" error={e.overridePrice?.message}>
                      <Input id="op" inputMode="decimal" {...register('overridePrice')} placeholder="1,25,000" />
                    </Field>
                    <Field label="Reason" htmlFor="or" error={e.overrideReason?.message}>
                      <Input id="or" {...register('overrideReason')} placeholder="e.g. Launch discount agreed by Anika" />
                    </Field>
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <p className="text-sm text-ink-soft">This person sets up the school in the school portal: classes, staff, students and the school-system connection. You can add more school admins later.</p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Full name" htmlFor="an" error={e.adminName?.message}>
                  <Input id="an" {...register('adminName')} aria-invalid={!!e.adminName} />
                </Field>
                <Field label="Email" htmlFor="ae" error={e.adminEmail?.message} hint="The invite goes here.">
                  <Input id="ae" type="email" {...register('adminEmail')} aria-invalid={!!e.adminEmail} />
                </Field>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6">
              <dl className="grid gap-4 sm:grid-cols-3">
                <KeyValue label="School">{v.name}</KeyValue>
                <KeyValue label="Code">{v.code}</KeyValue>
                <KeyValue label="Board">{v.board}</KeyValue>
                <KeyValue label="City">{v.city}, {v.state}</KeyValue>
                <KeyValue label="Academic year">{v.academicYear}</KeyValue>
                <KeyValue label="Grades">{[...v.grades].sort((a, b) => a - b).join(', ')}</KeyValue>
                <KeyValue label="Contact">{v.contactName}</KeyValue>
                <KeyValue label="Contact email">{v.contactEmail}</KeyValue>
                <KeyValue label="Contact phone">{v.contactPhone}</KeyValue>
                <KeyValue label="Plan">{plan?.name}, {number(Number(v.seats))} seats</KeyValue>
                <KeyValue label="Price">{rupees(v.override ? toPaise(v.overridePrice) : price)} / {plan?.period === 'monthly' ? 'month' : 'year'}</KeyValue>
                <KeyValue label="Start">{v.startMode === 'trial' ? `${v.trialDays}-day free trial` : date(istDateToIso(v.startDate))}</KeyValue>
                <KeyValue label="School admin">{v.adminName}</KeyValue>
                <KeyValue label="Admin email">{v.adminEmail}</KeyValue>
                {v.override && <KeyValue label="Price reason">{v.overrideReason}</KeyValue>}
              </dl>
              <Notice tone="mint" icon={<Mail />}>
                <strong>{v.adminName}</strong> will get an invite email at <strong>{v.adminEmail}</strong>. The school starts as <strong>Waiting for approval</strong>; activate it from the school's page when you're ready.
              </Notice>
              <ErrorText error={create.error} />
            </div>
          )}

          <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
            {step === 0 ? (
              <Link to="/schools" className={buttonClasses('ghost')}>Cancel</Link>
            ) : (
              <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button>
            )}
            {step < 3 ? (
              <Button onClick={next}>Continue</Button>
            ) : (
              <Button onClick={submit} loading={create.isPending}>
                Create school and send invite
              </Button>
            )}
          </div>
        </form>
      </div>
    </>
  );
}

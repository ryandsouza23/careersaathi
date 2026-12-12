import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Pencil, Plus, Power, PowerOff, Tags } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Notice } from '@/components/ui/admin';
import { Badge } from '@/components/ui/badge';
import { EmptyState, QueryState } from '@/components/shared/States';
import { ErrorText, FEATURE_LABEL } from '@/components/shared/bits';
import { usePlans, usePlatformMutation } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { number, rupees, toPaise, toRupeeInput } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { FeatureKey, Plan, PlanInput } from '@/types';

const FEATURES = Object.keys(FEATURE_LABEL) as FeatureKey[];

export function priceLabel(p: Pick<Plan, 'price' | 'pricingModel' | 'period'>) {
  if (p.price === 0) return 'Free';
  return `${rupees(p.price)}${p.pricingModel === 'per_student' ? ' per student' : ''} / ${p.period === 'yearly' ? 'year' : 'month'}`;
}

export default function Plans() {
  const { user } = useAuth();
  const q = usePlans();
  const manage = can(user?.role, 'plans.manage');
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const [toggle, setToggle] = useState<Plan | null>(null);
  const status = usePlatformMutation((p: Plan) => platform.planStatus(p.id, p.status === 'active' ? 'deactivate' : 'activate'), (p) => `${p.name} is now ${p.status === 'active' ? 'offered' : 'not offered'}`);
  return (
    <>
      <PageHeader
        title="Plans"
        description="What schools can buy. Prices are before 18% GST."
        actions={
          manage && (
            <Button onClick={() => setEditing('new')}>
              <Plus /> Create plan
            </Button>
          )
        }
      />
      <QueryState query={q} isEmpty={(l) => l.length === 0} empty={<EmptyState icon={<Tags />} title="No plans yet" />}>
        {(list) => (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {list.map((p) => (
              <article key={p.id} className={cn('flex flex-col rounded-[24px] border bg-white p-6', p.status === 'inactive' ? 'border-dashed border-line' : 'border-line/70')}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-semibold">
                      {p.name}
                      {p.isTrial && <Badge tone="info">Trial</Badge>}
                    </h2>
                    <p className="font-mono text-xs text-ink-muted">{p.code}</p>
                  </div>
                  <Badge tone={p.status === 'active' ? 'ok' : 'neutral'}>{p.status === 'active' ? 'Active' : 'Inactive'}</Badge>
                </div>
                <p className="mt-3 text-xl font-semibold tabular-nums">{priceLabel(p)}</p>
                <p className="mt-2 text-sm text-ink-muted">{p.description}</p>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-xs text-ink-muted">Included seats</dt><dd>{number(p.includedSeats)}</dd></div>
                  <div><dt className="text-xs text-ink-muted">Voice minutes / month</dt><dd>{number(p.limits.voiceMinutes)}</dd></div>
                  <div><dt className="text-xs text-ink-muted">Staff accounts</dt><dd>{number(p.limits.staffAccounts)}</dd></div>
                  <div><dt className="text-xs text-ink-muted">Storage</dt><dd>{number(p.limits.storageGb)} GB</dd></div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {p.features.map((f) => <Badge key={f} tone="teal">{FEATURE_LABEL[f]}</Badge>)}
                </div>
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-4 mt-5">
                  <span className="text-sm text-ink-muted">{p.schoolCount === 1 ? '1 school' : `${p.schoolCount} schools`}</span>
                  {manage && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                        <Pencil /> Edit
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setToggle(p)}>
                        {p.status === 'active' ? <PowerOff /> : <Power />} {p.status === 'active' ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </QueryState>
      <p className="mt-6 text-sm text-ink-muted">Plans can't be deleted once a school has used them. Deactivate a plan to stop offering it.</p>
      <PlanDialog plan={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={!!toggle}
        onClose={() => (setToggle(null), status.reset())}
        onConfirm={() => toggle && status.mutate(toggle, { onSuccess: () => setToggle(null) })}
        loading={status.isPending}
        title={toggle?.status === 'active' ? `Stop offering ${toggle.name}?` : `Offer ${toggle?.name} again?`}
        description={
          toggle?.status === 'active'
            ? `New schools can't choose it. The ${toggle.schoolCount === 1 ? 'school' : `${toggle.schoolCount} schools`} on it keep it until their renewal, then need another plan.`
            : 'It becomes available for new subscriptions.'
        }
        confirmLabel={toggle?.status === 'active' ? 'Deactivate' : 'Activate'}
      >
        <ErrorText error={status.error} />
      </ConfirmDialog>
    </>
  );
}

const schema = z.object({
  name: z.string().trim().min(2, 'Enter a name.'),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,20}$/, 'Capital letters, digits and _ only (2 to 20).'),
  description: z.string().trim().max(300, 'Keep it under 300 characters.'),
  price: z.string().refine((v) => !Number.isNaN(toPaise(v)), 'Enter an amount in rupees, like 900 or 1,25,000.'),
  period: z.enum(['yearly', 'monthly']),
  pricingModel: z.enum(['per_student', 'flat']),
  includedSeats: z.coerce.number<number>().int().min(1, 'At least 1.'),
  voiceMinutes: z.coerce.number<number>().int().min(0, '0 or more.'),
  staffAccounts: z.coerce.number<number>().int().min(1, 'At least 1.'),
  storageGb: z.coerce.number<number>().int().min(1, 'At least 1.'),
  features: z.array(z.string()),
  isTrial: z.boolean(),
});
type Form = z.infer<typeof schema>;

function PlanDialog({ plan, onClose }: { plan: Plan | 'new' | null; onClose: () => void }) {
  const isNew = plan === 'new';
  const { register, handleSubmit, reset, control, formState } = useForm<Form>({ resolver: zodResolver(schema) });
  const e = formState.errors;
  const v = useWatch({ control });
  const m = usePlatformMutation((b: PlanInput) => (isNew ? platform.createPlan(b) : platform.updatePlan((plan as Plan).id, b)), isNew ? 'Plan created' : 'Plan saved');
  useEffect(() => {
    if (!plan) return;
    m.reset();
    const p = plan === 'new' ? null : plan;
    reset({
      name: p?.name ?? '', code: p?.code ?? '', description: p?.description ?? '', price: toRupeeInput(p?.price ?? 0), period: p?.period ?? 'yearly',
      pricingModel: p?.pricingModel ?? 'per_student', includedSeats: p?.includedSeats ?? 250, voiceMinutes: p?.limits.voiceMinutes ?? 2000,
      staffAccounts: p?.limits.staffAccounts ?? 25, storageGb: p?.limits.storageGb ?? 25, features: p?.features ?? ['voice_calls', 'assessments'], isTrial: p?.isTrial ?? false,
    });
  }, [plan]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = (f: Form) =>
    m.mutate(
      {
        name: f.name.trim(), code: f.code, description: f.description.trim(), price: toPaise(f.price), period: f.period, pricingModel: f.pricingModel,
        includedSeats: f.includedSeats, limits: { voiceMinutes: f.voiceMinutes, staffAccounts: f.staffAccounts, storageGb: f.storageGb },
        features: f.features as FeatureKey[], isTrial: f.isTrial,
      },
      { onSuccess: onClose },
    );
  const inUse = plan && plan !== 'new' && plan.schoolCount > 0;
  return (
    <Dialog open={!!plan} onClose={onClose} title={isNew ? 'Create plan' : `Edit ${(plan as Plan | null)?.name ?? ''}`} size="lg">
      <form onSubmit={handleSubmit(submit)} className="grid gap-4 sm:grid-cols-2" noValidate>
        {inUse && (
          <Notice tone="info" className="sm:col-span-2">
            {(plan as Plan).schoolCount} schools use this plan. Price changes apply to them at their next renewal; feature and limit changes apply straight away.
          </Notice>
        )}
        <Field label="Name" htmlFor="pl-name" error={e.name?.message}>
          <Input id="pl-name" {...register('name')} />
        </Field>
        <Field label="Code" htmlFor="pl-code" error={e.code?.message} hint="Used on invoices and in reports.">
          <Input id="pl-code" {...register('code')} className="font-mono uppercase" />
        </Field>
        <Field label="Description" htmlFor="pl-desc" error={e.description?.message} className="sm:col-span-2">
          <Textarea id="pl-desc" className="min-h-16" {...register('description')} />
        </Field>
        <Field label="Price (₹, before GST)" htmlFor="pl-price" error={e.price?.message} hint={!e.price && v.price ? `${rupees(toPaise(v.price))}${v.pricingModel === 'per_student' ? ' per student' : ''} / ${v.period === 'yearly' ? 'year' : 'month'}` : undefined}>
          <Input id="pl-price" inputMode="decimal" {...register('price')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Billed" htmlFor="pl-period">
            <Select id="pl-period" {...register('period')}>
              <option value="yearly">Yearly</option>
              <option value="monthly">Monthly</option>
            </Select>
          </Field>
          <Field label="Pricing" htmlFor="pl-model">
            <Select id="pl-model" {...register('pricingModel')}>
              <option value="per_student">Per student</option>
              <option value="flat">Flat</option>
            </Select>
          </Field>
        </div>
        <Field label="Included seats (students)" htmlFor="pl-seats" error={e.includedSeats?.message}>
          <Input id="pl-seats" type="number" min={1} {...register('includedSeats')} />
        </Field>
        <Field label="Voice minutes per month" htmlFor="pl-voice" error={e.voiceMinutes?.message}>
          <Input id="pl-voice" type="number" min={0} {...register('voiceMinutes')} />
        </Field>
        <Field label="Staff accounts" htmlFor="pl-staff" error={e.staffAccounts?.message}>
          <Input id="pl-staff" type="number" min={1} {...register('staffAccounts')} />
        </Field>
        <Field label="Storage (GB)" htmlFor="pl-storage" error={e.storageGb?.message}>
          <Input id="pl-storage" type="number" min={1} {...register('storageGb')} />
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-sm font-medium">Features</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <label key={f} className="flex items-center gap-2 text-sm">
                <input type="checkbox" value={f} {...register('features')} className="size-4 accent-teal-600" /> {FEATURE_LABEL[f]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" {...register('isTrial')} className="size-4 accent-teal-600" /> This is a trial plan (free, time-limited)
        </label>
        <div className="sm:col-span-2">
          <ErrorText error={m.error} />
        </div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={m.isPending}>{isNew ? 'Create plan' : 'Save'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

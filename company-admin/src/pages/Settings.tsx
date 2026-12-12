import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { useUnsavedWarning } from '@/components/ui/admin';
import { Badge } from '@/components/ui/badge';
import { QueryState } from '@/components/shared/States';
import { ErrorText, Section } from '@/components/shared/bits';
import { usePlatformMutation, useSettings } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { INDIAN_STATES, PHONE_RE } from '@/lib/india';
import { date } from '@/lib/format';
import type { CompanySettings } from '@/types';

const schema = z.object({
  legalName: z.string().trim().min(3, 'Enter the legal name.'),
  address: z.string().trim().min(10, 'Enter the registered address.'),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'GSTIN is 15 characters, like 29ABCDE1234F1Z5.'),
  state: z.string().min(1, 'Choose the state.'),
  sacCode: z.string().trim().regex(/^\d{6}$/, 'SAC is 6 digits.'),
  invoicePrefix: z.string().trim().toUpperCase().regex(/^[A-Z]{1,6}$/, '1 to 6 capital letters.'),
  paymentTermsDays: z.coerce.number<number>().int().min(0, '0 or more.').max(120, 'Up to 120 days.'),
  defaultTrialDays: z.coerce.number<number>().int().min(1, 'At least 1.').max(90, 'Up to 90 days.'),
  supportEmail: z.email('Enter a valid email.'),
  supportPhone: z.string().trim().refine((v) => PHONE_RE.test(v) || /^\+91[\s\d]{10,14}$/.test(v), 'Enter an Indian phone number.'),
});
type Form = z.infer<typeof schema>;

export default function Settings() {
  const q = useSettings();
  return (
    <>
      <PageHeader title="Settings" description="Company details used on invoices and shown to schools. Owners only." />
      <QueryState query={q}>{(s) => <SettingsForm s={s} />}</QueryState>
    </>
  );
}

function SettingsForm({ s }: { s: CompanySettings }) {
  const { register, handleSubmit, reset, formState, watch } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: s });
  const e = formState.errors;
  const m = usePlatformMutation((b: Form) => platform.saveSettings(b), 'Settings saved');
  useUnsavedWarning(formState.isDirty);
  useEffect(() => reset(s), [s, reset]);
  const prefix = watch('invoicePrefix');
  return (
    <form onSubmit={handleSubmit((b) => m.mutate(b, { onSuccess: (d) => reset(d) }))} className="space-y-6" noValidate>
      <Section title="Company">
        <div className="grid gap-4 px-6 pb-6 sm:grid-cols-2">
          <Field label="Legal name" htmlFor="s-ln" error={e.legalName?.message} className="sm:col-span-2">
            <Input id="s-ln" {...register('legalName')} />
          </Field>
          <Field label="Registered address" htmlFor="s-addr" error={e.address?.message} className="sm:col-span-2">
            <Textarea id="s-addr" className="min-h-16" {...register('address')} />
          </Field>
          <Field label="GSTIN" htmlFor="s-gst" error={e.gstin?.message}>
            <Input id="s-gst" {...register('gstin')} className="font-mono uppercase" />
          </Field>
          <Field label="State" htmlFor="s-state" error={e.state?.message} hint="Schools in this state get CGST + SGST; others get IGST.">
            <Select id="s-state" {...register('state')}>{INDIAN_STATES.map((x) => <option key={x}>{x}</option>)}</Select>
          </Field>
        </div>
      </Section>
      <Section title="Invoices and trials">
        <div className="grid gap-4 px-6 pb-6 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="SAC code" htmlFor="s-sac" error={e.sacCode?.message}>
            <Input id="s-sac" inputMode="numeric" {...register('sacCode')} />
          </Field>
          <Field label="Invoice prefix" htmlFor="s-prefix" error={e.invoicePrefix?.message} hint={`Numbers look like ${(prefix || 'RH').toUpperCase()}/2026-27/0001`}>
            <Input id="s-prefix" {...register('invoicePrefix')} className="uppercase" />
          </Field>
          <Field label="Payment terms (days)" htmlFor="s-terms" error={e.paymentTermsDays?.message}>
            <Input id="s-terms" type="number" {...register('paymentTermsDays')} />
          </Field>
          <Field label="Default trial (days)" htmlFor="s-trial" error={e.defaultTrialDays?.message}>
            <Input id="s-trial" type="number" {...register('defaultTrialDays')} />
          </Field>
        </div>
      </Section>
      <Section title="Support contact" description="Shown to schools in their portal.">
        <div className="grid gap-4 px-6 pb-6 sm:grid-cols-2">
          <Field label="Support email" htmlFor="s-se" error={e.supportEmail?.message}>
            <Input id="s-se" type="email" {...register('supportEmail')} />
          </Field>
          <Field label="Support phone" htmlFor="s-sp" error={e.supportPhone?.message}>
            <Input id="s-sp" type="tel" {...register('supportPhone')} />
          </Field>
        </div>
      </Section>
      <Section title="Consent text versions" description="The guardian consent wording schools can use. New versions are published by the backend team.">
        <ul className="divide-y divide-line border-t border-line">
          {s.consentVersions.map((c) => (
            <li key={c.version} className="flex items-center gap-3 px-6 py-3 text-sm">
              <span className="font-medium">Version {c.version}</span>
              <span className="text-ink-muted">published {date(c.publishedAt)}</span>
              {c.current && <Badge tone="ok">Current</Badge>}
            </li>
          ))}
        </ul>
      </Section>
      <ErrorText error={m.error} />
      <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-line bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <Button variant="outline" disabled={!formState.isDirty} onClick={() => reset(s)}>Discard changes</Button>
        <Button type="submit" loading={m.isPending} disabled={!formState.isDirty}>Save settings</Button>
      </div>
    </form>
  );
}

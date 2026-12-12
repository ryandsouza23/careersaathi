import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertTriangle, ExternalLink, Headset } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Notice } from '@/components/ui/admin';
import { ErrorText } from '@/components/shared/bits';
import { usePlatformMutation } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { BOARDS, INDIAN_STATES, PHONE_RE, academicYears } from '@/lib/india';
import { date, time } from '@/lib/format';
import type { SchoolDetail, SchoolStatusAction, SupportSession } from '@/types';

const COPY: Record<Exclude<SchoolStatusAction, 'offboard'>, { title: string; description: string; label: string; danger?: boolean; done: string }> = {
  activate: { title: 'Activate this school?', description: 'Staff can sign in and students can start using Raahi. The school admins get an email.', label: 'Activate', done: 'School activated' },
  suspend: {
    title: 'Suspend this school?',
    description: "School staff won't be able to sign in, anyone signed in is stopped on their next action, and students can't start calls. Nothing is deleted. You can reactivate it any time.",
    label: 'Suspend school',
    danger: true,
    done: 'School suspended',
  },
  reactivate: { title: 'Reactivate this school?', description: 'Staff can sign in again and students can call. The school admins get an email.', label: 'Reactivate', done: 'School reactivated' },
  'cancel-offboard': { title: 'Cancel offboarding?', description: 'The school goes back to active and nothing is deleted. Its subscription restarts.', label: 'Cancel offboarding', done: 'Offboarding cancelled' },
};

/** Activate / suspend / reactivate / cancel offboarding: each needs a reason. */
export function StatusDialog({ school, action, onClose }: { school: SchoolDetail; action: Exclude<SchoolStatusAction, 'offboard'> | null; onClose: () => void }) {
  const m = usePlatformMutation((reason: string) => platform.schoolAction(school.id, action!, action === 'suspend' ? { reason, confirmName: school.name } : { reason }), action ? COPY[action].done : undefined);
  useEffect(() => m.reset(), [action]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = action ? COPY[action] : null;
  return (
    <ConfirmDialog
      open={!!action}
      onClose={onClose}
      onConfirm={(reason) => m.mutate(reason ?? '', { onSuccess: onClose })}
      loading={m.isPending}
      title={c?.title ?? ''}
      description={c ? `${school.name}. ${c.description}` : undefined}
      confirmLabel={c?.label}
      tone={c?.danger ? 'danger' : 'primary'}
      requireReason="Reason (the school admins see this)"
      requireText={action === 'suspend' ? school.name : undefined}
      exactText
    >
      {action === 'suspend' && (
        <Notice tone="amber" icon={<AlertTriangle />}>
          {school.students} students and {school.staffCount} staff are affected straight away.
        </Notice>
      )}
      <ErrorText error={m.error} />
    </ConfirmDialog>
  );
}

/** Offboarding: type the school name, optional export, 30-day grace period. */
export function OffboardDialog({ school, open, onClose }: { school: SchoolDetail; open: boolean; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [exportFirst, setExportFirst] = useState(true);
  const m = usePlatformMutation(() => platform.schoolAction(school.id, 'offboard', { reason: reason.trim(), confirmName: typed.trim(), exportFirst }), 'Offboarding started. Data is deleted in 30 days.');
  useEffect(() => {
    if (open) {
      setTyped('');
      setReason('');
      setExportFirst(true);
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ok = typed.trim() === school.name && reason.trim().length > 0;
  return (
    <Dialog open={open} onClose={onClose} title={`Offboard ${school.name}?`} description="Use this when a school leaves Raahi.">
      <ul className="mb-5 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
        <li>The school is closed straight away: staff can't sign in and students can't call.</li>
        <li>The subscription is cancelled. Invoices are kept, as the law requires.</li>
        <li>
          All the school's personal data (students, marks, documents, sessions, consent) is <strong>deleted after 30 days</strong>, on {date(new Date(Date.now() + 30 * 86400000).toISOString())}. Until then you can cancel.
        </li>
      </ul>
      <div className="space-y-4">
        <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-teal-600" checked={exportFirst} onChange={(e) => setExportFirst(e.target.checked)} />
          <span>
            <span className="font-medium">Export the school's data first</span>
            <span className="block text-ink-muted">A ZIP of students, marks, documents, consent and activity, emailed to the school admin with a 7-day link.</span>
          </span>
        </label>
        <Field label="Reason" htmlFor="ob-reason">
          <Textarea id="ob-reason" className="min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label={<>Type <strong>{school.name}</strong> to confirm</>} htmlFor="ob-name">
          <Input id="ob-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </Field>
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={!ok} loading={m.isPending} onClick={() => m.mutate(undefined, { onSuccess: onClose })}>
          Offboard school
        </Button>
      </div>
    </Dialog>
  );
}

/** Open the school portal read-only as Raahi support. */
export function SupportDialog({ school, open, onClose }: { school: SchoolDetail; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [session, setSession] = useState<SupportSession | null>(null);
  const m = usePlatformMutation((b: { reason: string; minutes: number }) => platform.startSupport(school.id, b), 'Support session started');
  useEffect(() => {
    if (open) {
      setReason('');
      setMinutes(30);
      setSession(null);
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={open} onClose={onClose} title="Open as support" description={`See ${school.name}'s school portal as its admins do, read-only.`}>
      {session ? (
        <div className="space-y-4">
          <Notice tone="ok" icon={<Headset />}>
            Session ready until <strong>{time(session.endsAt)} IST</strong>. The school sees a banner while you're in, and the session is in their activity log.
          </Notice>
          <p className="text-sm text-ink-muted">The link works once. Open it now; it opens the school portal in a new tab.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button
              onClick={() => {
                if (session.link) window.open(session.link, '_blank', 'noopener,noreferrer');
                onClose();
              }}
            >
              <ExternalLink /> Open school portal
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">
            <li>You can look but not change anything.</li>
            <li>Counselling transcripts and summaries the student hasn't shared stay hidden.</li>
            <li>The school's activity log records your name, the reason and the times.</li>
          </ul>
          <Field label="Reason" htmlFor="ss-reason" hint="The school admins can see this.">
            <Textarea id="ss-reason" className="min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ticket 1182: marks not showing for 10-B" />
          </Field>
          <Field label="How long" htmlFor="ss-min">
            <Select id="ss-min" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="max-w-48">
              {[15, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}
            </Select>
          </Field>
          <ErrorText error={m.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button disabled={!reason.trim()} loading={m.isPending} onClick={() => m.mutate({ reason: reason.trim(), minutes }, { onSuccess: setSession })}>
              Start session
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const editSchema = z.object({
  name: z.string().trim().min(3, 'Enter the school name.'),
  board: z.enum(BOARDS),
  address: z.string().trim().min(5, 'Enter the street address.'),
  city: z.string().trim().min(2, 'Enter the city.'),
  state: z.string().min(1, 'Choose the state.'),
  academicYear: z.string(),
  contactName: z.string().trim().min(2, 'Enter a contact person.'),
  contactEmail: z.email('Enter a valid email.'),
  contactPhone: z.string().trim().regex(PHONE_RE, 'Enter a 10-digit Indian mobile number.'),
  billingName: z.string().trim().min(2, 'Enter the billing name.'),
  gstin: z.string().trim().toUpperCase().regex(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'GSTIN is 15 characters, like 29ABCDE1234F1Z5.'),
});
type EditForm = z.infer<typeof editSchema>;

export function EditSchoolDialog({ school, open, onClose }: { school: SchoolDetail; open: boolean; onClose: () => void }) {
  const { register, handleSubmit, reset, formState } = useForm<EditForm>({ resolver: zodResolver(editSchema) });
  const e = formState.errors;
  const m = usePlatformMutation((b: EditForm) => platform.updateSchool(school.id, { ...b, gstin: b.gstin || undefined }), 'School details saved');
  useEffect(() => {
    if (open) {
      reset({ name: school.name, board: school.board, address: school.address, city: school.city, state: school.state, academicYear: school.academicYear, contactName: school.contactName, contactEmail: school.contactEmail, contactPhone: school.contactPhone, billingName: school.billingName, gstin: school.gstin ?? '' });
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={open} onClose={onClose} title="Edit school details" size="lg">
      <form onSubmit={handleSubmit((b) => m.mutate(b, { onSuccess: onClose }))} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label="School name" htmlFor="e-name" error={e.name?.message} className="sm:col-span-2">
          <Input id="e-name" {...register('name')} />
        </Field>
        <Field label="School code" htmlFor="e-code" hint="Can't change: every student ID starts with it.">
          <Input id="e-code" value={school.code} disabled readOnly />
        </Field>
        <Field label="Board" htmlFor="e-board">
          <Select id="e-board" {...register('board')}>{BOARDS.map((b) => <option key={b}>{b}</option>)}</Select>
        </Field>
        <Field label="Street address" htmlFor="e-addr" error={e.address?.message} className="sm:col-span-2">
          <Input id="e-addr" {...register('address')} />
        </Field>
        <Field label="City" htmlFor="e-city" error={e.city?.message}>
          <Input id="e-city" {...register('city')} />
        </Field>
        <Field label="State" htmlFor="e-state" error={e.state?.message}>
          <Select id="e-state" {...register('state')}>{INDIAN_STATES.map((s) => <option key={s}>{s}</option>)}</Select>
        </Field>
        <Field label="Academic year" htmlFor="e-ay">
          <Select id="e-ay" {...register('academicYear')}>{academicYears().map((y) => <option key={y}>{y}</option>)}</Select>
        </Field>
        <Field label="Contact person" htmlFor="e-cn" error={e.contactName?.message}>
          <Input id="e-cn" {...register('contactName')} />
        </Field>
        <Field label="Contact email" htmlFor="e-ce" error={e.contactEmail?.message}>
          <Input id="e-ce" type="email" {...register('contactEmail')} />
        </Field>
        <Field label="Contact phone" htmlFor="e-cp" error={e.contactPhone?.message}>
          <Input id="e-cp" type="tel" {...register('contactPhone')} />
        </Field>
        <Field label="Billing name" htmlFor="e-bn" error={e.billingName?.message} hint="Printed on invoices.">
          <Input id="e-bn" {...register('billingName')} />
        </Field>
        <Field label="GSTIN" htmlFor="e-gst" error={e.gstin?.message} optional>
          <Input id="e-gst" {...register('gstin')} className="uppercase" />
        </Field>
        <div className="sm:col-span-2">
          <ErrorText error={m.error} />
        </div>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={m.isPending}>Save</Button>
        </div>
      </form>
    </Dialog>
  );
}

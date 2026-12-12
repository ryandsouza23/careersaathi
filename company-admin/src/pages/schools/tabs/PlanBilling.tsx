import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarPlus, Plus, Repeat, RotateCcw, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Notice, Table, Td, Th, THead, Tr } from '@/components/ui/admin';
import { KeyValue } from '@/components/ui/misc';
import { EmptyState, QueryState } from '@/components/shared/States';
import { ErrorText, INVOICE_STATUS, Section, StatusBadge, SUB_STATUS } from '@/components/shared/bits';
import { useInvoices, usePlans, usePlatformMutation, useSubscription } from '@/hooks/queries';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { date, daysUntil, dateTime, number, rupees, toPaise } from '@/lib/format';
import { listPrice } from '../CreateSchool';
import type { SchoolDetail, Subscription, SubscriptionChange } from '@/types';

export function PlanBillingTab({ school }: { school: SchoolDetail }) {
  const { user } = useAuth();
  const sub = useSubscription(school.id);
  const manage = can(user?.role, 'subscriptions.manage');
  const [dialog, setDialog] = useState<'change' | 'trial' | 'cancel' | 'reactivate' | null>(null);
  return (
    <div className="space-y-6">
      <QueryState query={sub}>
        {(s) =>
          !s ? (
            <EmptyState title="No subscription" description="This school has no plan yet." />
          ) : (
            <>
              <Section
                title="Current subscription"
                action={
                  manage && (
                    <div className="flex flex-wrap gap-2">
                      {s.status !== 'cancelled' && s.status !== 'expired' && (
                        <Button size="sm" variant="outline" onClick={() => setDialog('change')}>
                          <Repeat /> Change plan or seats
                        </Button>
                      )}
                      {s.status === 'trial' && (
                        <Button size="sm" variant="outline" onClick={() => setDialog('trial')}>
                          <CalendarPlus /> Extend trial
                        </Button>
                      )}
                      {(s.status === 'cancelled' || s.status === 'expired' || s.cancelAt) && (
                        <Button size="sm" variant="outline" onClick={() => setDialog('reactivate')}>
                          <RotateCcw /> Reactivate
                        </Button>
                      )}
                      {s.status !== 'cancelled' && s.status !== 'expired' && !s.cancelAt && (
                        <Button size="sm" variant="outline" className="text-danger-ink" onClick={() => setDialog('cancel')}>
                          <XCircle /> Cancel
                        </Button>
                      )}
                    </div>
                  )
                }
              >
                <dl className="grid gap-5 px-6 pb-6 sm:grid-cols-4">
                  <KeyValue label="Plan">{s.planName}</KeyValue>
                  <KeyValue label="Status"><StatusBadge map={SUB_STATUS} value={s.status} /></KeyValue>
                  <KeyValue label="Seats">{number(s.seats)} students</KeyValue>
                  <KeyValue label={`Price per ${s.period === 'yearly' ? 'year' : 'month'}`}>
                    {rupees(s.price)}
                    {s.price !== s.listPrice && <span className="ml-1 text-xs text-ink-muted line-through">{rupees(s.listPrice)}</span>}
                  </KeyValue>
                  <KeyValue label="Started">{date(s.startedAt)}</KeyValue>
                  <KeyValue label="Current period ends">{date(s.currentPeriodEnd)}</KeyValue>
                  {s.trialEndsAt && <KeyValue label="Trial ends">{date(s.trialEndsAt)} ({daysUntil(s.trialEndsAt)} days)</KeyValue>}
                  <KeyValue label="Auto-renew">{s.autoRenew ? 'On' : 'Off'}</KeyValue>
                  {s.discountReason && (
                    <div className="sm:col-span-4">
                      <KeyValue label="Price reason">{s.discountReason}</KeyValue>
                    </div>
                  )}
                </dl>
                {s.pendingChange && (
                  <Notice tone="info" className="mx-6 mb-6">
                    At renewal on {date(s.pendingChange.at)} the plan changes to <strong>{s.pendingChange.planName}, {number(s.pendingChange.seats)} seats</strong>.
                  </Notice>
                )}
                {s.cancelAt && (
                  <Notice tone="amber" className="mx-6 mb-6">
                    Cancels at the end of the period, on <strong>{date(s.cancelAt)}</strong>.
                  </Notice>
                )}
                {s.status === 'past_due' && (
                  <Notice tone="amber" className="mx-6 mb-6">
                    <strong>Past due.</strong> If it isn't paid within the 7-day grace period, the school is suspended automatically. Recording the payment makes it active again.
                  </Notice>
                )}
              </Section>
              <Section title="Subscription history">
                <Table label="Subscription history">
                  <THead>
                    <Th>When</Th>
                    <Th>Change</Th>
                    <Th>By</Th>
                  </THead>
                  <tbody>
                    {[...s.history].sort((a, b) => b.at.localeCompare(a.at)).map((h, i) => (
                      <Tr key={i}>
                        <Td className="whitespace-nowrap text-ink-muted">{dateTime(h.at)}</Td>
                        <Td>
                          <p className="font-medium">{h.action}</p>
                          {h.detail && <p className="text-xs text-ink-muted">{h.detail}</p>}
                        </Td>
                        <Td>{h.by}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Section>
              <ChangePlanDialog school={school} sub={s} open={dialog === 'change'} onClose={() => setDialog(null)} />
              <ExtendTrialDialog school={school} open={dialog === 'trial'} onClose={() => setDialog(null)} />
              <CancelDialog school={school} sub={s} open={dialog === 'cancel'} onClose={() => setDialog(null)} />
              <ReactivateDialog school={school} open={dialog === 'reactivate'} onClose={() => setDialog(null)} />
            </>
          )
        }
      </QueryState>
      {can(user?.role, 'billing.view') && <SchoolInvoices school={school} />}
    </div>
  );
}

function SchoolInvoices({ school }: { school: SchoolDetail }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const q = useInvoices({ schoolId: school.id, pageSize: 50 });
  const create = usePlatformMutation((fromSubscription: boolean) => platform.createInvoice({ schoolId: school.id, fromSubscription }), 'Draft invoice created');
  return (
    <Section
      title="Invoices"
      action={
        can(user?.role, 'billing.manage') && (
          <Button size="sm" variant="outline" loading={create.isPending} onClick={() => create.mutate(true, { onSuccess: (inv) => navigate(`/billing/invoices/${inv.id}`) })}>
            <Plus /> New invoice from subscription
          </Button>
        )
      }
    >
      <ErrorText error={create.error} />
      <QueryState query={q} compact isEmpty={(d) => d.items.length === 0} empty={<EmptyState title="No invoices yet" className="py-6" />}>
        {(d) => (
          <Table label="Invoices">
            <THead>
              <Th>Number</Th>
              <Th>Status</Th>
              <Th>Issued</Th>
              <Th>Due</Th>
              <Th className="text-right">Total</Th>
              <Th className="text-right">Balance</Th>
            </THead>
            <tbody>
              {d.items.map((i) => (
                <Tr key={i.id}>
                  <Td>
                    <Link to={`/billing/invoices/${i.id}`} className="font-medium text-teal-700 hover:underline">{i.number ?? 'Draft'}</Link>
                  </Td>
                  <Td><StatusBadge map={INVOICE_STATUS} value={i.status} /></Td>
                  <Td>{date(i.issueDate)}</Td>
                  <Td>{date(i.dueDate)}</Td>
                  <Td className="text-right tabular-nums">{rupees(i.total, true)}</Td>
                  <Td className="text-right tabular-nums">{rupees(i.balance, true)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </QueryState>
    </Section>
  );
}

function ChangePlanDialog({ school, sub, open, onClose }: { school: SchoolDetail; sub: Subscription; open: boolean; onClose: () => void }) {
  const plans = usePlans();
  const [planId, setPlanId] = useState(sub.planId);
  const [seats, setSeats] = useState(String(sub.seats));
  const [effective, setEffective] = useState<'now' | 'renewal'>('renewal');
  const [override, setOverride] = useState(false);
  const [price, setPrice] = useState('');
  const [reason, setReason] = useState('');
  const m = usePlatformMutation((b: SubscriptionChange) => platform.changeSubscription(school.id, b), (_d, b) => (b.effective === 'now' ? 'Plan changed' : 'Change scheduled for renewal'));
  useEffect(() => {
    if (open) {
      setPlanId(sub.planId);
      setSeats(String(sub.seats));
      setEffective('renewal');
      setOverride(false);
      setPrice('');
      setReason('');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = plans.data?.find((p) => p.id === planId);
  const n = Number(seats);
  const list = listPrice(plan, n);
  const seatErr = !Number.isInteger(n) || n < 1 ? 'Enter a whole number of seats.' : effective === 'now' && n < school.students ? `The school already has ${school.students} students.` : null;
  const priceErr = override && Number.isNaN(toPaise(price)) ? 'Enter an amount in rupees.' : null;
  const changed = planId !== sub.planId || n !== sub.seats || override;
  const ok = !seatErr && !priceErr && changed && (!override || reason.trim());
  return (
    <Dialog open={open} onClose={onClose} title="Change plan or seats" description={`Now: ${sub.planName}, ${number(sub.seats)} seats, ${rupees(sub.price)} per ${sub.period === 'yearly' ? 'year' : 'month'}.`}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Plan" htmlFor="cp-plan">
            <Select id="cp-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {(plans.data ?? []).filter((p) => p.status === 'active' || p.id === sub.planId).map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.status === 'inactive' ? ' (no longer offered)' : ''}</option>
              ))}
            </Select>
          </Field>
          <Field label="Seats" htmlFor="cp-seats" error={seatErr ?? undefined}>
            <Input id="cp-seats" type="number" min={1} value={seats} onChange={(e) => setSeats(e.target.value)} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">When</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" className="mt-1 accent-teal-600" checked={effective === 'renewal'} onChange={() => setEffective('renewal')} />
            <span>At renewal on {date(sub.currentPeriodEnd)}<span className="block text-ink-muted">No invoice now.</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" className="mt-1 accent-teal-600" checked={effective === 'now'} onChange={() => setEffective('now')} />
            <span>Now<span className="block text-ink-muted">If the price goes up, Raahi drafts an adjustment invoice for the days left in this period.</span></span>
          </label>
        </fieldset>
        <p className="text-sm">
          New list price: <strong className="tabular-nums">{rupees(list)}</strong> per {plan?.period === 'monthly' ? 'month' : 'year'}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-teal-600" checked={override} onChange={(e) => setOverride(e.target.checked)} /> Use a different price
        </label>
        {override && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Price (₹, before GST)" htmlFor="cp-price" error={priceErr ?? undefined}>
              <Input id="cp-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
            <Field label="Reason" htmlFor="cp-reason">
              <Input id="cp-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
        )}
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          disabled={!ok}
          loading={m.isPending}
          onClick={() => m.mutate({ planId, seats: n, effective, ...(override ? { priceOverride: toPaise(price), reason: reason.trim() } : {}) }, { onSuccess: onClose })}
        >
          {effective === 'now' ? 'Change now' : 'Schedule change'}
        </Button>
      </div>
    </Dialog>
  );
}

function ExtendTrialDialog({ school, open, onClose }: { school: SchoolDetail; open: boolean; onClose: () => void }) {
  const [days, setDays] = useState('14');
  const [reason, setReason] = useState('');
  const m = usePlatformMutation((b: { days: number; reason: string }) => platform.extendTrial(school.id, b), (_d, b) => `Trial extended by ${b.days} days`);
  useEffect(() => {
    if (open) {
      setDays('14');
      setReason('');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Number(days);
  return (
    <Dialog open={open} onClose={onClose} title="Extend trial" description={`Trial now ends on ${date(school.trialEndsAt)}.`}>
      <div className="space-y-4">
        <Field label="Extra days" htmlFor="et-days" error={!Number.isInteger(n) || n < 1 || n > 90 ? 'Between 1 and 90 days.' : undefined}>
          <Input id="et-days" type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} className="max-w-32" />
        </Field>
        <Field label="Reason" htmlFor="et-reason">
          <Textarea id="et-reason" className="min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!reason.trim() || !(n >= 1 && n <= 90)} loading={m.isPending} onClick={() => m.mutate({ days: n, reason: reason.trim() }, { onSuccess: onClose })}>
          Extend trial
        </Button>
      </div>
    </Dialog>
  );
}

function CancelDialog({ school, sub, open, onClose }: { school: SchoolDetail; sub: Subscription; open: boolean; onClose: () => void }) {
  const [when, setWhen] = useState<'period_end' | 'now'>('period_end');
  const [reason, setReason] = useState('');
  const m = usePlatformMutation((b: { when: 'period_end' | 'now'; reason: string }) => platform.cancelSubscription(school.id, b), 'Subscription cancelled');
  useEffect(() => {
    if (open) {
      setWhen('period_end');
      setReason('');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={open} onClose={onClose} title="Cancel subscription?" description={`${school.name} · ${sub.planName}`}>
      <div className="space-y-4">
        <fieldset className="space-y-2">
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" className="mt-1 accent-teal-600" checked={when === 'period_end'} onChange={() => setWhen('period_end')} />
            <span>At the end of the period, on {date(sub.currentPeriodEnd)}<span className="block text-ink-muted">The school keeps using Raahi until then.</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" className="mt-1 accent-teal-600" checked={when === 'now'} onChange={() => setWhen('now')} />
            <span>Now<span className="block text-ink-muted">No refund is made automatically. To close the school, use Offboard.</span></span>
          </label>
        </fieldset>
        <Field label="Reason" htmlFor="cs-reason">
          <Textarea id="cs-reason" className="min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <ErrorText error={m.error} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Keep subscription</Button>
        <Button variant="danger" disabled={!reason.trim()} loading={m.isPending} onClick={() => m.mutate({ when, reason: reason.trim() }, { onSuccess: onClose })}>
          Cancel subscription
        </Button>
      </div>
    </Dialog>
  );
}

function ReactivateDialog({ school, open, onClose }: { school: SchoolDetail; open: boolean; onClose: () => void }) {
  const m = usePlatformMutation((reason: string) => platform.reactivateSubscription(school.id, { reason }), 'Subscription reactivated');
  useEffect(() => m.reset(), [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      onConfirm={(r) => m.mutate(r ?? '', { onSuccess: onClose })}
      loading={m.isPending}
      title="Reactivate subscription?"
      description="Auto-renew turns back on."
      requireReason="Reason"
      confirmLabel="Reactivate"
    >
      <ErrorText error={m.error} />
    </ConfirmDialog>
  );
}

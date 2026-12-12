import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, Download, IndianRupee, Mail, Plus, Send, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { ConfirmDialog, Notice, SaveIndicator, useUnsavedWarning } from '@/components/ui/admin';
import { QueryState } from '@/components/shared/States';
import { ErrorText, INVOICE_STATUS, Section, StatusBadge } from '@/components/shared/bits';
import { useInvoice, usePlatformMutation } from '@/hooks/queries';
import { fileUrl } from '@/services/api';
import { platform } from '@/services/platform';
import { useAuth } from '@/app/auth';
import { can } from '@/lib/permissions';
import { env } from '@/lib/env';
import { date, dateTime, istDateToIso, isoToIstDate, rupees, todayIst, toPaise, toRupeeInput } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Invoice, PaymentMethod } from '@/types';

const METHOD: Record<PaymentMethod, string> = { bank_transfer: 'Bank transfer', upi: 'UPI', cheque: 'Cheque', card: 'Card', other: 'Other' };

interface DraftLine {
  key: string;
  description: string;
  quantity: string;
  unitPrice: string;
}

/** Same rounding as the backend: 18% GST on the subtotal, split in half within the state. */
function totals(lines: { quantity: number; unitPrice: number }[], intraState: boolean) {
  const subtotal = lines.reduce((a, l) => a + Math.round(l.quantity * l.unitPrice), 0);
  const tax = Math.round(subtotal * 0.18);
  const cgst = intraState ? Math.round(tax / 2) : 0;
  return { subtotal, cgst, sgst: intraState ? tax - cgst : 0, igst: intraState ? 0 : tax, total: subtotal + tax };
}

export default function InvoiceDetail() {
  const { id = '' } = useParams();
  const q = useInvoice(id);
  return <QueryState query={q}>{(inv) => <Loaded inv={inv} />}</QueryState>;
}

function Loaded({ inv }: { inv: Invoice }) {
  const { user } = useAuth();
  const manage = can(user?.role, 'billing.manage');
  const editable = manage && inv.status === 'draft';
  const [dialog, setDialog] = useState<'issue' | 'send' | 'void' | 'pay' | null>(null);

  const fromInvoice = () => inv.lines.map((l) => ({ key: l.id, description: l.description, quantity: String(l.quantity), unitPrice: toRupeeInput(l.unitPrice) }));
  const [lines, setLines] = useState<DraftLine[]>(fromInvoice);
  const [notes, setNotes] = useState(inv.notes ?? '');
  const [due, setDue] = useState(isoToIstDate(inv.dueDate));
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) {
      setLines(fromInvoice());
      setNotes(inv.notes ?? '');
      setDue(isoToIstDate(inv.dueDate));
    }
  }, [inv]); // eslint-disable-line react-hooks/exhaustive-deps
  useUnsavedWarning(dirty);

  const parsed = lines.map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity), unitPrice: l.unitPrice.trim().startsWith('-') ? -toPaise(l.unitPrice.trim().slice(1)) : toPaise(l.unitPrice) }));
  const lineErrors = parsed.map((l) => (!l.description ? 'Add a description.' : !(l.quantity > 0) ? 'Quantity must be above 0.' : Number.isNaN(l.unitPrice) ? 'Enter a price in rupees.' : null));
  const valid = lineErrors.every((e) => !e) && parsed.length > 0;
  const shown = editable ? (valid ? totals(parsed, inv.intraState) : null) : inv;

  const save = usePlatformMutation(
    () => platform.updateInvoice(inv.id, { lines: parsed, notes: notes.trim() || undefined, dueDate: due ? istDateToIso(due) : undefined }),
    'Draft saved',
  );
  const edit = (i: number, k: keyof DraftLine, v: string) => {
    setLines((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
    setDirty(true);
  };

  const pdf = () => {
    if (env.useMock) window.print();
    else window.open(fileUrl(`/invoices/${encodeURIComponent(inv.id)}/pdf`), '_blank', 'noopener');
  };

  return (
    <>
      <PageHeader
        back={{ to: '/billing/invoices', label: 'Invoices' }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {inv.number ?? 'Draft invoice'}
            <span className="text-base font-normal"><StatusBadge map={INVOICE_STATUS} value={inv.status} /></span>
          </span>
        }
        description={<Link to={`/schools/${inv.schoolId}?tab=billing`} className="hover:underline">{inv.schoolName}</Link>}
        actions={
          <>
            {inv.status !== 'draft' && (
              <Button variant="outline" onClick={pdf}>
                <Download /> Download PDF
              </Button>
            )}
            {manage && (inv.status === 'issued' || inv.status === 'overdue') && (
              <>
                <Button variant="outline" onClick={() => setDialog('send')}>
                  <Mail /> Send by email
                </Button>
                <Button onClick={() => setDialog('pay')}>
                  <IndianRupee /> Record payment
                </Button>
              </>
            )}
            {editable && (
              <>
                <Button variant="outline" disabled={!dirty || !valid} loading={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => setDirty(false) })}>
                  Save draft
                </Button>
                <Button disabled={dirty || inv.total <= 0} onClick={() => setDialog('issue')} title={dirty ? 'Save the draft first' : undefined}>
                  <Send /> Issue
                </Button>
              </>
            )}
            {manage && inv.status !== 'paid' && inv.status !== 'void' && (
              <Button variant="outline" className="text-danger-ink" onClick={() => setDialog('void')}>
                <Ban /> Void
              </Button>
            )}
          </>
        }
      />
      {inv.status === 'void' && <Notice tone="amber" className="mb-6"><strong>Void.</strong> {inv.voidReason}</Notice>}
      {editable && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-ink-muted">Draft: you can change everything until you issue it. Issuing gives it a number and locks it.</p>
          <SaveIndicator state={save.isPending ? 'saving' : dirty ? 'idle' : save.isSuccess ? 'saved' : 'idle'} />
        </div>
      )}
      <ErrorText error={save.error} />

      <div className="grid gap-6 2xl:grid-cols-[3fr_1fr]">
        <article className="print-area rounded-[24px] border border-line/70 bg-white p-8" aria-label="Invoice">
          <header className="flex flex-wrap justify-between gap-6 border-b border-line pb-6">
            <div>
              <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Tax invoice</p>
              <p className="mt-1 text-lg font-semibold">{inv.seller.legalName}</p>
              <p className="max-w-xs text-sm text-ink-soft">{inv.seller.address}</p>
              <p className="text-sm text-ink-soft">GSTIN {inv.seller.gstin}</p>
            </div>
            <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1 text-sm">
              <dt className="text-ink-muted">Invoice no.</dt>
              <dd className="font-medium">{inv.number ?? 'Not issued yet'}</dd>
              <dt className="text-ink-muted">Date</dt>
              <dd>{date(inv.issueDate)}</dd>
              <dt className="text-ink-muted">Due</dt>
              <dd>
                {editable ? (
                  <Input type="date" aria-label="Due date" value={due} min={todayIst()} onChange={(e) => (setDue(e.target.value), setDirty(true))} className="h-8 w-auto text-sm" />
                ) : (
                  date(inv.dueDate)
                )}
              </dd>
              <dt className="text-ink-muted">Place of supply</dt>
              <dd>{inv.placeOfSupply}</dd>
              <dt className="text-ink-muted">SAC</dt>
              <dd>{inv.sacCode}</dd>
            </dl>
          </header>
          <div className="border-b border-line py-5">
            <p className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Bill to</p>
            <p className="mt-1 font-medium">{inv.billingName}</p>
            <p className="text-sm text-ink-soft">{inv.billingAddress}</p>
            <p className="text-sm text-ink-soft">{inv.gstin ? `GSTIN ${inv.gstin}` : 'No GSTIN (unregistered)'}</p>
          </div>

          <table className="mt-5 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs tracking-wide text-ink-muted uppercase">
                <th className="py-2 font-medium">Description</th>
                <th className="w-24 py-2 text-right font-medium">Qty</th>
                <th className="w-36 py-2 text-right font-medium">Unit price (₹)</th>
                <th className="w-36 py-2 text-right font-medium">Amount</th>
                {editable && <th className="w-10"><span className="sr-only">Remove</span></th>}
              </tr>
            </thead>
            <tbody>
              {editable
                ? lines.map((l, i) => (
                    <tr key={l.key} className="border-b border-line/70 align-top">
                      <td className="py-2 pr-2">
                        <Input aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => edit(i, 'description', e.target.value)} className="h-9 text-sm" aria-invalid={!!lineErrors[i] && !l.description.trim()} />
                        {lineErrors[i] && <p className="mt-1 text-xs text-danger-ink">{lineErrors[i]}</p>}
                      </td>
                      <td className="py-2 pr-2">
                        <Input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => edit(i, 'quantity', e.target.value)} className="h-9 text-right text-sm" />
                      </td>
                      <td className="py-2 pr-2">
                        <Input aria-label={`Line ${i + 1} unit price in rupees`} inputMode="decimal" value={l.unitPrice} onChange={(e) => edit(i, 'unitPrice', e.target.value)} className="h-9 text-right text-sm" />
                      </td>
                      <td className="py-3 text-right tabular-nums">{Number.isNaN(parsed[i].unitPrice) || !(parsed[i].quantity > 0) ? '—' : rupees(Math.round(parsed[i].quantity * parsed[i].unitPrice), true)}</td>
                      <td className="py-2 text-right">
                        <Button size="icon" variant="ghost" className="size-9" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => (setLines((x) => x.filter((_, j) => j !== i)), setDirty(true))}>
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  ))
                : inv.lines.map((l) => (
                    <tr key={l.id} className="border-b border-line/70">
                      <td className="py-3 pr-2">{l.description}</td>
                      <td className="py-3 text-right tabular-nums">{l.quantity}</td>
                      <td className="py-3 text-right tabular-nums">{rupees(l.unitPrice, true)}</td>
                      <td className="py-3 text-right tabular-nums">{rupees(l.amount, true)}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
          {editable && (
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => (setLines((l) => [...l, { key: `new-${Date.now()}`, description: '', quantity: '1', unitPrice: '' }]), setDirty(true))}>
              <Plus /> Add line
            </Button>
          )}

          <div className="mt-6 flex justify-end">
            {shown ? (
              <dl className="grid w-72 grid-cols-2 gap-y-1.5 text-sm">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd className="text-right tabular-nums">{rupees(shown.subtotal, true)}</dd>
                {inv.intraState ? (
                  <>
                    <dt className="text-ink-muted">CGST 9%</dt>
                    <dd className="text-right tabular-nums">{rupees(shown.cgst, true)}</dd>
                    <dt className="text-ink-muted">SGST 9%</dt>
                    <dd className="text-right tabular-nums">{rupees(shown.sgst, true)}</dd>
                  </>
                ) : (
                  <>
                    <dt className="text-ink-muted">IGST 18%</dt>
                    <dd className="text-right tabular-nums">{rupees(shown.igst, true)}</dd>
                  </>
                )}
                <dt className="border-t border-line pt-2 font-semibold">Total</dt>
                <dd className="border-t border-line pt-2 text-right font-semibold tabular-nums">{rupees(shown.total, true)}</dd>
                {!editable && inv.paid > 0 && (
                  <>
                    <dt className="text-ink-muted">Paid</dt>
                    <dd className="text-right tabular-nums">−{rupees(inv.paid, true)}</dd>
                    <dt className="font-semibold">Balance due</dt>
                    <dd className="text-right font-semibold tabular-nums">{rupees(inv.balance, true)}</dd>
                  </>
                )}
              </dl>
            ) : (
              <p className="text-sm text-ink-muted">Fix the highlighted lines to see the total.</p>
            )}
          </div>
          <p className="mt-6 text-xs text-ink-muted">{inv.intraState ? `Supply within ${inv.seller.state}: CGST + SGST.` : `Supply from ${inv.seller.state} to ${inv.placeOfSupply}: IGST.`}</p>
          {editable ? (
            <Field label="Notes on the invoice" htmlFor="inv-notes" optional className="mt-5">
              <Textarea id="inv-notes" className="min-h-16" value={notes} onChange={(e) => (setNotes(e.target.value), setDirty(true))} />
            </Field>
          ) : (
            inv.notes && <p className="mt-5 text-sm text-ink-soft">{inv.notes}</p>
          )}
        </article>

        <div className="space-y-6">
          <Section title="Payments">
            {inv.payments.length === 0 ? (
              <p className="px-6 pb-6 text-sm text-ink-muted">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {inv.payments.map((p) => (
                  <li key={p.id} className="px-6 py-3 text-sm">
                    <p className="flex justify-between gap-2">
                      <span className="font-medium tabular-nums">{rupees(p.amount, true)}</span>
                      <span className="text-ink-muted">{date(p.date)}</span>
                    </p>
                    <p className="text-xs text-ink-muted">
                      {METHOD[p.method]}
                      {p.reference && ` · ${p.reference}`} · recorded by {p.recordedBy}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {inv.sentAt && (
            <p className="px-2 text-sm text-ink-muted">
              <Mail className="mr-1 inline size-4" aria-hidden /> Emailed on {dateTime(inv.sentAt)}
            </p>
          )}
        </div>
      </div>

      <ActionDialogs inv={inv} dialog={dialog} onClose={() => setDialog(null)} />
    </>
  );
}

function ActionDialogs({ inv, dialog, onClose }: { inv: Invoice; dialog: 'issue' | 'send' | 'void' | 'pay' | null; onClose: () => void }) {
  const issue = usePlatformMutation(() => platform.issueInvoice(inv.id), (d) => `Invoice ${d.number} issued`);
  const send = usePlatformMutation(() => platform.sendInvoice(inv.id), 'Invoice emailed to the school');
  const voidM = usePlatformMutation((reason: string) => platform.voidInvoice(inv.id, reason), 'Invoice voided');
  useEffect(() => {
    issue.reset();
    send.reset();
    voidM.reset();
  }, [dialog]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <ConfirmDialog
        open={dialog === 'issue'}
        onClose={onClose}
        onConfirm={() => issue.mutate(undefined, { onSuccess: onClose })}
        loading={issue.isPending}
        title="Issue this invoice?"
        description={`It gets the next invoice number for this financial year and can't be edited afterwards. Total ${rupees(inv.total, true)}.`}
        confirmLabel="Issue invoice"
      >
        <ErrorText error={issue.error} />
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'send'}
        onClose={onClose}
        onConfirm={() => send.mutate(undefined, { onSuccess: onClose })}
        loading={send.isPending}
        title="Email this invoice?"
        description={`The PDF goes to ${inv.billingName}'s billing contact.${inv.sentAt ? ` It was last sent on ${dateTime(inv.sentAt)}.` : ''}`}
        confirmLabel="Send"
      >
        <ErrorText error={send.error} />
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === 'void'}
        onClose={onClose}
        onConfirm={(r) => voidM.mutate(r ?? '', { onSuccess: onClose })}
        loading={voidM.isPending}
        title="Void this invoice?"
        description={inv.number ? `${inv.number} stays on record as void and its number isn't reused. Create a new invoice if the school still owes money.` : 'The draft is kept on record as void.'}
        confirmLabel="Void invoice"
        tone="danger"
        requireReason="Reason"
      >
        {inv.paid > 0 && <Notice tone="amber">{rupees(inv.paid, true)} has already been paid on this invoice. Sort out the refund separately.</Notice>}
        <ErrorText error={voidM.error} />
      </ConfirmDialog>
      <PaymentDialog inv={inv} open={dialog === 'pay'} onClose={onClose} />
    </>
  );
}

function PaymentDialog({ inv, open, onClose }: { inv: Invoice; open: boolean; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(todayIst());
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [reference, setReference] = useState('');
  const m = usePlatformMutation(
    (b: { amount: number; date: string; method: PaymentMethod; reference?: string }) => platform.recordPayment(inv.id, b),
    (d) => (d.status === 'paid' ? 'Payment recorded. Invoice paid in full.' : `Payment recorded. ${rupees(d.balance, true)} still due.`),
  );
  useEffect(() => {
    if (open) {
      setAmount(toRupeeInput(inv.balance));
      setDay(todayIst());
      setMethod('bank_transfer');
      setReference('');
      m.reset();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const paise = toPaise(amount);
  const err = useMemo(() => (Number.isNaN(paise) || paise <= 0 ? 'Enter an amount above ₹0.' : paise > inv.balance ? `That's more than the balance due (${rupees(inv.balance, true)}).` : null), [paise, inv.balance]);
  return (
    <Dialog open={open} onClose={onClose} title="Record payment" description={`${inv.number} · balance due ${rupees(inv.balance, true)}`}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (₹)" htmlFor="pay-amt" error={amount ? (err ?? undefined) : undefined} hint={!err && paise < inv.balance ? `Part payment. ${rupees(inv.balance - paise, true)} will still be due.` : undefined}>
          <Input id="pay-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Date received" htmlFor="pay-date">
          <Input id="pay-date" type="date" max={todayIst()} value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
        <Field label="Method" htmlFor="pay-method">
          <Select id="pay-method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {Object.entries(METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Reference" htmlFor="pay-ref" optional hint="UTR, cheque number or UPI ID">
          <Input id="pay-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <div className={cn('sm:col-span-2', !m.error && 'hidden')}>
          <ErrorText error={m.error} />
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button disabled={!!err || !day} loading={m.isPending} onClick={() => m.mutate({ amount: paise, date: istDateToIso(day), method, reference: reference.trim() || undefined }, { onSuccess: onClose })}>
          Record payment
        </Button>
      </div>
    </Dialog>
  );
}


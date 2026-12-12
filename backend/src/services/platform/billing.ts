/** Raahi Ops: plans, subscriptions, feature switches, GST invoices, payments and billing figures. */
import { Types } from 'mongoose';
import {
  FEATURE_KEYS,
  InstitutionModel,
  PlanModel,
  PlatformInvoiceModel,
  StudentModel,
  SubscriptionModel,
  type FeatureKey,
  type PlatformInvoiceDoc,
} from '../../models';
import { AppError } from '../../utils/apiResponse';
import { nextCounter } from '../../utils/idGenerator';
import { renderPdf, type PdfLine } from '../../utils/pdf';
import { sendMessage } from '../messagingService';
import { notify } from '../notificationService';
import { featureStates, forgetSchoolStatus, type FeatureOverride } from '../planService';
import { addDays, companySettings, financialYear, invalidState, iso, loadSchoolDoc, notFound, oid, pageOf, periodDays, planOf, requireReason, syncInstitutionPlan, within, type PageQuery } from './common';
import type { PlatformAuth } from './platformAuth';
import { platformAudit } from './platformAudit';

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------- Plans

async function schoolCounts() {
  const rows = await SubscriptionModel.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { status: { $nin: ['cancelled', 'expired'] } } },
    { $group: { _id: '$planId', n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

function serializePlan(p: Record<string, any>, count: number) {
  return {
    id: String(p._id),
    name: p.name,
    code: p.code,
    description: p.description ?? '',
    price: p.price,
    period: p.period,
    pricingModel: p.pricingModel,
    includedSeats: p.includedSeats ?? 0,
    limits: { voiceMinutes: p.limits?.voiceMinutes ?? 0, staffAccounts: p.limits?.staffAccounts ?? 0, storageGb: p.limits?.storageGb ?? 0 },
    features: p.features ?? [],
    status: p.status,
    isTrial: !!p.isTrial,
    schoolCount: count,
  };
}

export async function listPlans() {
  const [plans, counts] = await Promise.all([PlanModel.find().sort({ status: 1, price: 1 }).lean(), schoolCounts()]);
  return plans.map((p) => serializePlan(p, counts.get(String(p._id)) ?? 0));
}

const PLAN_FIELDS = ['name', 'code', 'description', 'price', 'period', 'pricingModel', 'includedSeats', 'limits', 'features', 'isTrial'] as const;

export async function createPlan(auth: PlatformAuth, body: Record<string, any>) {
  if (await PlanModel.exists({ code: String(body.code).toUpperCase() })) throw new AppError(409, 'DUPLICATE_CODE', 'Another plan already uses this code.');
  const p = await PlanModel.create({ ...Object.fromEntries(PLAN_FIELDS.map((k) => [k, body[k]])), status: 'active' });
  await platformAudit(auth, { action: `Created plan ${p.name}`, after: { price: p.price, period: p.period } });
  return serializePlan(p.toObject(), 0);
}

export async function updatePlan(auth: PlatformAuth, id: string, patch: Record<string, any>) {
  const p = await planOf(id);
  if (patch.code && String(patch.code).toUpperCase() !== p.code && (await PlanModel.exists({ code: String(patch.code).toUpperCase() }))) {
    throw new AppError(409, 'DUPLICATE_CODE', 'Another plan already uses this code.');
  }
  const before = { price: p.price, features: [...(p.features ?? [])] };
  for (const k of PLAN_FIELDS) if (patch[k] !== undefined) p.set(k, patch[k]);
  await p.save();
  await platformAudit(auth, { action: `Edited plan ${p.name}`, before, after: { price: p.price, features: p.features } });
  return serializePlan(p.toObject(), (await schoolCounts()).get(String(p._id)) ?? 0);
}

/** Existing schools keep a deactivated plan until renewal; new schools can't get it. */
export async function setPlanStatus(auth: PlatformAuth, id: string, action: 'activate' | 'deactivate') {
  const p = await planOf(id);
  p.status = action === 'activate' ? 'active' : 'inactive';
  await p.save();
  await platformAudit(auth, { action: `${action === 'activate' ? 'Activated' : 'Deactivated'} plan ${p.name}` });
  return serializePlan(p.toObject(), (await schoolCounts()).get(String(p._id)) ?? 0);
}

// ---------------------------------------------------------------- Subscriptions

export function serializeSubscription(s: Record<string, any>) {
  return {
    id: String(s._id),
    schoolId: String(s.institutionId),
    planId: String(s.planId),
    planName: s.planName,
    seats: s.seats,
    price: s.price,
    listPrice: s.listPrice,
    discountReason: s.discountReason ?? undefined,
    period: s.period,
    startedAt: iso(s.startedAt)!,
    currentPeriodEnd: iso(s.currentPeriodEnd)!,
    trialEndsAt: iso(s.trialEndsAt),
    status: s.status,
    autoRenew: !!s.autoRenew,
    cancelAt: iso(s.cancelAt),
    pendingChange: s.pendingChange?.planName
      ? { planName: s.pendingChange.planName, seats: s.pendingChange.seats, effective: 'renewal' as const, at: iso(s.pendingChange.at)! }
      : undefined,
    history: (s.history ?? []).map((h: any) => ({ at: iso(h.at)!, by: h.by, action: h.action, detail: h.detail ?? undefined })),
  };
}

export async function getSubscription(id: string) {
  const school = await loadSchoolDoc(id);
  const s = await SubscriptionModel.findOne({ institutionId: school._id }).lean();
  return s ? serializeSubscription(s) : null;
}

async function subOf(id: string) {
  const school = await loadSchoolDoc(id);
  const s = await SubscriptionModel.findOne({ institutionId: school._id });
  if (!s) throw notFound('Subscription');
  return { school, s };
}

export async function changeSubscription(auth: PlatformAuth, id: string, body: { planId: string; seats: number; effective: 'now' | 'renewal'; priceOverride?: number; reason?: string }) {
  const { school, s } = await subOf(id);
  const plan = await planOf(body.planId);
  if (plan.status !== 'active' && String(plan._id) !== String(s.planId)) throw new AppError(409, 'PLAN_INACTIVE', 'This plan is not offered any more. Choose another.');
  if (body.priceOverride != null && !body.reason?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Give a reason for the special price.');
  const students = await StudentModel.countDocuments({ institutionId: school._id, status: 'active' });
  if (body.effective === 'now' && body.seats < students) {
    throw new AppError(409, 'SEAT_LIMIT', `The school already has ${students} students. Seats can't go below that.`);
  }
  const listPrice = plan.pricingModel === 'per_student' ? plan.price * body.seats : plan.price;
  const newPrice = body.priceOverride ?? listPrice;
  const label = `${s.planName}, ${s.seats} seats → ${plan.name}, ${body.seats} seats`;
  if (body.effective === 'renewal') {
    s.pendingChange = { planId: plan._id, planName: plan.name, seats: body.seats, price: newPrice, listPrice, discountReason: body.priceOverride != null ? body.reason : undefined, at: s.currentPeriodEnd };
    s.history.unshift({ at: new Date(), by: auth.name, action: 'Change scheduled for renewal', detail: label });
  } else {
    // No pro-rating in v1: the price difference for the days left goes on an adjustment invoice.
    const daysLeft = Math.max(0, Math.ceil((+s.currentPeriodEnd - Date.now()) / 86_400_000));
    const diff = Math.round(((newPrice - s.price) * daysLeft) / periodDays(s.period));
    Object.assign(s, { planId: plan._id, planName: plan.name, seats: body.seats, price: newPrice, listPrice, discountReason: body.priceOverride != null ? body.reason : undefined, period: plan.period });
    s.set('pendingChange', undefined);
    let detail = label;
    if (diff > 0 && s.status !== 'trial') {
      await newDraftInvoice(school._id, [{ description: `Adjustment: ${label}, ${daysLeft} days remaining`, quantity: 1, unitPrice: diff }], 'adjustment', s._id);
      detail += '. Adjustment invoice drafted.';
    }
    s.history.unshift({ at: new Date(), by: auth.name, action: 'Plan changed now', detail });
  }
  await s.save();
  await syncInstitutionPlan(school._id);
  await platformAudit(auth, { action: `Changed subscription: ${label} (${body.effective === 'now' ? 'now' : 'at renewal'})`, schoolId: school._id, reason: body.reason });
  return serializeSubscription(s.toObject());
}

export async function subscriptionAction(auth: PlatformAuth, id: string, action: string, body: { reason?: string; days?: number; when?: 'period_end' | 'now' }) {
  const { school, s } = await subOf(id);
  const reason = requireReason(body.reason);
  const stamp = (a: string, detail?: string) => s.history.unshift({ at: new Date(), by: auth.name, action: a, detail: detail ? `${detail}. ${reason}` : reason });
  if (action === 'extend-trial') {
    if (s.status !== 'trial') throw invalidState('Only trials can be extended.');
    const days = Math.floor(Number(body.days));
    if (!(days >= 1 && days <= 90)) throw new AppError(400, 'VALIDATION_ERROR', 'Extend by 1 to 90 days.');
    s.trialEndsAt = addDays(s.trialEndsAt ?? new Date(), days);
    s.currentPeriodEnd = s.trialEndsAt;
    s.trialReminderSentAt = undefined;
    stamp('Trial extended', `${days} days`);
    await platformAudit(auth, { action: `Extended trial by ${days} days`, schoolId: school._id, reason });
  } else if (action === 'cancel') {
    if (s.status === 'cancelled') throw invalidState('This subscription is already cancelled.');
    if (body.when === 'now') {
      s.status = 'cancelled';
      s.autoRenew = false;
      stamp('Cancelled now');
    } else {
      s.autoRenew = false;
      s.cancelAt = s.currentPeriodEnd;
      stamp('Cancels at period end');
    }
    await platformAudit(auth, { action: `Cancelled subscription (${body.when === 'now' ? 'now' : 'at period end'})`, schoolId: school._id, reason });
  } else if (action === 'reactivate') {
    if (s.status === 'cancelled' || s.status === 'expired') {
      s.status = 'active';
      if (+s.currentPeriodEnd < Date.now()) {
        s.startedAt = new Date();
        s.currentPeriodEnd = addDays(new Date(), periodDays(s.period));
      }
    }
    s.autoRenew = true;
    s.cancelAt = undefined;
    stamp('Reactivated');
    await platformAudit(auth, { action: 'Reactivated subscription', schoolId: school._id, reason });
  } else {
    throw notFound('Action');
  }
  await s.save();
  await syncInstitutionPlan(school._id);
  return serializeSubscription(s.toObject());
}

// ---------------------------------------------------------------- Feature switches

export async function getFeatures(id: string) {
  const school = await loadSchoolDoc(id);
  return featureStates(school._id);
}

export async function setFeatures(auth: PlatformAuth, id: string, overrides: { key: FeatureKey; enabled: boolean | null; reason?: string; expiresAt?: string }[]) {
  const school = await loadSchoolDoc(id);
  const map = { ...((school.featureOverrides ?? {}) as Record<string, FeatureOverride>) };
  for (const o of overrides) {
    if (!(FEATURE_KEYS as readonly string[]).includes(o.key)) throw new AppError(400, 'VALIDATION_ERROR', `Unknown feature ${o.key}.`);
    if (o.enabled === null) {
      delete map[o.key];
      await platformAudit(auth, { action: `Removed override for ${o.key}`, schoolId: school._id });
    } else {
      const reason = requireReason(o.reason, 'a reason for the override');
      map[o.key] = { enabled: o.enabled, reason, expiresAt: o.expiresAt, by: auth.name, at: new Date().toISOString() };
      await platformAudit(auth, { action: `Turned ${o.enabled ? 'on' : 'off'} ${o.key} (override)`, schoolId: school._id, reason });
    }
  }
  school.featureOverrides = map;
  school.markModified('featureOverrides');
  await school.save();
  return featureStates(school._id);
}

// ---------------------------------------------------------------- Invoices

/** Line amounts, subtotal, GST (CGST+SGST inside the company's state, IGST outside), totals. */
export function computeInvoice(inv: PlatformInvoiceDoc) {
  for (const l of inv.lines) l.amount = Math.round(l.quantity * l.unitPrice);
  inv.subtotal = inv.lines.reduce((a, l) => a + (l.amount ?? 0), 0);
  if (inv.intraState) {
    inv.cgst = Math.round(inv.subtotal * 0.09);
    inv.sgst = Math.round(inv.subtotal * 0.09);
    inv.igst = 0;
  } else {
    inv.cgst = 0;
    inv.sgst = 0;
    inv.igst = Math.round(inv.subtotal * 0.18);
  }
  inv.total = inv.subtotal + inv.cgst + inv.sgst + inv.igst;
  inv.paid = inv.payments.reduce((a, p) => a + (p.amount ?? 0), 0);
  inv.balance = Math.max(0, inv.total - inv.paid);
  return inv;
}

async function billingFields(institutionId: unknown) {
  const [school, settings] = await Promise.all([InstitutionModel.findById(institutionId).lean(), companySettings()]);
  if (!school) throw notFound('School');
  return {
    billingName: school.billingName ?? school.name,
    billingAddress: [school.address, school.city, school.state].filter(Boolean).join(', '),
    gstin: school.gstin ?? undefined,
    placeOfSupply: school.state ?? '',
    sacCode: settings.sacCode,
    intraState: (school.state ?? '').trim().toLowerCase() === (settings.state ?? '').trim().toLowerCase(),
  };
}

export async function newDraftInvoice(institutionId: unknown, lines: { description: string; quantity: number; unitPrice: number }[], kind: 'subscription' | 'adjustment' | 'renewal' | 'manual', subscriptionId?: unknown) {
  const inv = new PlatformInvoiceModel({ institutionId, subscriptionId, kind, status: 'draft', lines, ...(await billingFields(institutionId)) });
  computeInvoice(inv);
  await inv.save();
  return inv;
}

/** Lines for one period of a subscription. */
export async function subscriptionLines(sub: { planId: unknown; planName: string; seats: number; price: number }) {
  const plan = await PlanModel.findById(sub.planId).lean();
  return plan?.pricingModel === 'per_student' && sub.seats > 0
    ? [{ description: `${sub.planName} plan, ${sub.seats} students`, quantity: sub.seats, unitPrice: Math.round(sub.price / sub.seats) }]
    : [{ description: `${sub.planName} plan (flat)`, quantity: 1, unitPrice: sub.price }];
}

async function schoolNames(ids: unknown[]) {
  return new Map((await InstitutionModel.find({ _id: { $in: ids } }).select('name').lean()).map((s) => [String(s._id), s.name]));
}

function invoiceRow(i: Record<string, any>, schoolName: string) {
  return {
    id: String(i._id),
    number: i.number ?? undefined,
    schoolId: String(i.institutionId),
    schoolName,
    status: i.status,
    issueDate: iso(i.issueDate),
    dueDate: iso(i.dueDate),
    total: i.total,
    balance: i.balance,
  };
}

function serializeInvoice(i: Record<string, any>, schoolName: string) {
  return {
    ...invoiceRow(i, schoolName),
    seller: { legalName: i.seller?.legalName ?? '', address: i.seller?.address ?? '', gstin: i.seller?.gstin ?? '', state: i.seller?.state ?? '' },
    billingName: i.billingName ?? '',
    billingAddress: i.billingAddress ?? '',
    gstin: i.gstin ?? undefined,
    placeOfSupply: i.placeOfSupply ?? '',
    sacCode: i.sacCode ?? '',
    intraState: !!i.intraState,
    lines: (i.lines ?? []).map((l: any) => ({ id: String(l._id), description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, amount: l.amount })),
    subtotal: i.subtotal,
    cgst: i.cgst,
    sgst: i.sgst,
    igst: i.igst,
    paid: i.paid,
    payments: (i.payments ?? []).map((p: any) => ({ id: String(p._id), amount: p.amount, date: iso(p.date)!, method: p.method, reference: p.reference ?? undefined, recordedBy: p.recordedBy ?? '' })),
    voidReason: i.voidReason ?? undefined,
    sentAt: iso(i.sentAt),
    notes: i.notes ?? undefined,
  };
}

async function invoiceOut(inv: PlatformInvoiceDoc) {
  const names = await schoolNames([inv.institutionId]);
  // Drafts show the seller details they will get when issued.
  const obj = inv.toObject();
  if (!obj.seller?.legalName) {
    const s = await companySettings();
    obj.seller = { legalName: s.legalName, address: s.address, gstin: s.gstin, state: s.state };
  }
  return serializeInvoice(obj, names.get(String(inv.institutionId)) ?? '');
}

async function invoiceOf(id: string) {
  const inv = await PlatformInvoiceModel.findById(oid(id));
  if (!inv) throw notFound('Invoice');
  return inv;
}

export async function listInvoices(q: PageQuery & { status?: string; schoolId?: string; from?: string; to?: string }) {
  const base: Record<string, unknown> = {};
  if (q.schoolId) base.institutionId = oid(q.schoolId);
  if (q.from || q.to) {
    base.issueDate = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(`${q.to.slice(0, 10)}T23:59:59.999+05:30`) } : {}) };
  }
  const filter = { ...base, ...(q.status ? { status: q.status } : {}) };
  const { page, pageSize, skip } = pageOf(q);
  const [items, total, totals] = await Promise.all([
    PlatformInvoiceModel.find(filter).sort({ issueDate: -1, createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    PlatformInvoiceModel.countDocuments(filter),
    PlatformInvoiceModel.aggregate<{ _id: string; b: number }>([{ $match: { ...base, status: { $in: ['issued', 'overdue'] } } }, { $group: { _id: '$status', b: { $sum: '$balance' } } }]),
  ]);
  const names = await schoolNames(items.map((i) => i.institutionId));
  const by = Object.fromEntries(totals.map((t) => [t._id, t.b]));
  return {
    items: items.map((i) => invoiceRow(i, names.get(String(i.institutionId)) ?? '')),
    total,
    page,
    pageSize,
    totals: { outstanding: (by.issued ?? 0) + (by.overdue ?? 0), overdue: by.overdue ?? 0 },
  };
}

export async function createInvoice(auth: PlatformAuth, body: { schoolId: string; fromSubscription?: boolean }) {
  const school = await loadSchoolDoc(body.schoolId);
  const sub = await SubscriptionModel.findOne({ institutionId: school._id }).lean();
  const lines = body.fromSubscription && sub ? await subscriptionLines(sub) : [{ description: 'New item', quantity: 1, unitPrice: 0 }];
  const inv = await newDraftInvoice(school._id, lines, body.fromSubscription ? 'subscription' : 'manual', sub?._id);
  await platformAudit(auth, { action: 'Created a draft invoice', schoolId: school._id });
  return invoiceOut(inv);
}

export async function getInvoice(id: string) {
  return invoiceOut(await invoiceOf(id));
}

export async function updateInvoice(auth: PlatformAuth, id: string, body: { lines?: { description: string; quantity: number; unitPrice: number }[]; notes?: string; dueDate?: string | null }) {
  const inv = await invoiceOf(id);
  if (inv.status !== 'draft') throw new AppError(409, 'INVOICE_NOT_DRAFT', 'Only draft invoices can be edited.');
  if (body.lines) inv.set('lines', body.lines);
  if (body.notes !== undefined) inv.notes = body.notes;
  if (body.dueDate !== undefined) inv.dueDate = body.dueDate ? new Date(body.dueDate) : undefined;
  computeInvoice(inv);
  await inv.save();
  await platformAudit(auth, { action: 'Edited a draft invoice', schoolId: inv.institutionId });
  return invoiceOut(inv);
}

/** Gives the next number (RH/2026-27/0001), the seller details and the due date. */
export async function issueInvoice(inv: PlatformInvoiceDoc, now = new Date()) {
  if (inv.status !== 'draft') throw new AppError(409, 'INVOICE_NOT_DRAFT', 'Only draft invoices can be issued.');
  Object.assign(inv, await billingFields(inv.institutionId));
  computeInvoice(inv);
  if (inv.total <= 0) throw new AppError(400, 'VALIDATION_ERROR', 'An invoice must be more than ₹0.');
  const settings = await companySettings();
  const fy = financialYear(now);
  const n = await nextCounter(`invoice:${fy}`);
  inv.number = `${settings.invoicePrefix}/${fy}/${String(n).padStart(4, '0')}`;
  inv.status = 'issued';
  inv.issueDate = now;
  inv.dueDate = inv.dueDate ?? addDays(now, settings.paymentTermsDays);
  inv.seller = { legalName: settings.legalName, address: settings.address, gstin: settings.gstin, state: settings.state };
  await inv.save();
  return inv;
}

async function sendInvoiceEmail(inv: PlatformInvoiceDoc) {
  const school = await InstitutionModel.findById(inv.institutionId).lean();
  if (school?.contactEmail) {
    await sendMessage({
      institutionId: String(inv.institutionId),
      channel: 'email',
      to: school.contactEmail,
      template: 'invoice',
      subject: `Raahi invoice ${inv.number}`,
      text: `Invoice ${inv.number} for ${rupees(inv.total)} is due on ${inv.dueDate?.toISOString().slice(0, 10)}. The PDF is attached.`,
    });
  }
  inv.sentAt = new Date();
  await inv.save();
}

/** When a school has nothing overdue any more, lift a payment-related past-due or suspension. */
async function clearPaymentHold(institutionId: unknown, by: string) {
  if (await PlatformInvoiceModel.exists({ institutionId, status: 'overdue', balance: { $gt: 0 } })) return;
  const sub = await SubscriptionModel.findOne({ institutionId });
  if (sub && (sub.status === 'past_due' || sub.status === 'suspended')) {
    sub.status = 'active';
    sub.pastDueSince = undefined;
    sub.history.unshift({ at: new Date(), by, action: 'Payment received', detail: 'Overdue invoices paid' });
    await sub.save();
  }
  const school = await InstitutionModel.findById(institutionId);
  if (school?.status === 'suspended' && school.suspendedForPayment) {
    school.status = 'active';
    school.suspendedForPayment = false;
    school.suspendedReason = undefined;
    await school.save();
    forgetSchoolStatus(String(school._id));
    await notify(String(school._id), { title: 'Your school is active again', body: 'Thank you: your payment has been received.', audience: 'admins' });
  }
}

export async function invoiceAction(auth: PlatformAuth, id: string, action: string, body: Record<string, any>) {
  const inv = await invoiceOf(id);
  if (action === 'issue') {
    await issueInvoice(inv);
    await platformAudit(auth, { action: `Issued invoice ${inv.number}`, schoolId: inv.institutionId });
  } else if (action === 'void') {
    if (inv.status === 'paid' || inv.status === 'void') throw invalidState('Paid or void invoices cannot be voided.');
    if (inv.paid > 0) throw invalidState('This invoice has payments recorded, so it cannot be voided.');
    inv.voidReason = requireReason(body.reason);
    inv.status = 'void';
    await inv.save();
    await platformAudit(auth, { action: `Voided invoice ${inv.number ?? '(draft)'}`, schoolId: inv.institutionId, reason: inv.voidReason });
    await clearPaymentHold(inv.institutionId, auth.name);
  } else if (action === 'send') {
    if (inv.status === 'draft' || inv.status === 'void') throw invalidState('Issue the invoice before sending it.');
    await sendInvoiceEmail(inv);
    await platformAudit(auth, { action: `Emailed invoice ${inv.number}`, schoolId: inv.institutionId });
  } else if (action === 'payments') {
    if (inv.status !== 'issued' && inv.status !== 'overdue') throw invalidState('Payments can only be recorded on issued or overdue invoices.');
    const amount = Math.round(Number(body.amount));
    if (!(amount > 0)) throw new AppError(400, 'VALIDATION_ERROR', 'Enter an amount above ₹0.');
    if (amount > inv.balance) throw new AppError(400, 'VALIDATION_ERROR', `That is more than the balance due (${rupees(inv.balance)}).`);
    inv.payments.push({ amount, date: body.date ? new Date(body.date) : new Date(), method: body.method, reference: body.reference, recordedBy: auth.name });
    computeInvoice(inv);
    if (inv.balance === 0) inv.status = 'paid';
    await inv.save();
    await platformAudit(auth, { action: `Recorded payment ${rupees(amount)} (${String(body.method).replace('_', ' ')}) on ${inv.number}`, schoolId: inv.institutionId });
    if (inv.status === 'paid') await clearPaymentHold(inv.institutionId, auth.name);
  } else {
    throw notFound('Action');
  }
  return invoiceOut(inv);
}

export async function invoicePdf(id: string) {
  const inv = await invoiceOf(id);
  const out = await invoiceOut(inv);
  const L: PdfLine[] = [];
  const rules: { x1: number; y: number; x2: number }[] = [];
  let y = 790;
  const put = (text: string, x: number, opts: Partial<PdfLine> = {}) => L.push({ text, x, y, ...opts });
  put(inv.status === 'draft' ? 'DRAFT TAX INVOICE' : 'TAX INVOICE', 40, { size: 16, bold: true });
  put(out.number ?? 'Not issued yet', 400, { bold: true });
  y -= 30;
  put(out.seller.legalName, 40, { bold: true });
  put(`Invoice date: ${out.issueDate?.slice(0, 10) ?? '-'}`, 400);
  y -= 14;
  put(out.seller.address, 40, { size: 9 });
  put(`Due date: ${out.dueDate?.slice(0, 10) ?? '-'}`, 400);
  y -= 14;
  put(`GSTIN: ${out.seller.gstin || '-'}   State: ${out.seller.state}`, 40, { size: 9 });
  y -= 30;
  put('Bill to', 40, { bold: true });
  y -= 14;
  put(out.billingName, 40);
  y -= 14;
  put(out.billingAddress, 40, { size: 9 });
  y -= 14;
  put(`GSTIN: ${out.gstin ?? '-'}   Place of supply: ${out.placeOfSupply}   SAC: ${out.sacCode}`, 40, { size: 9 });
  y -= 30;
  rules.push({ x1: 40, y: y + 12, x2: 555 });
  put('Description', 40, { bold: true });
  put('Qty', 340, { bold: true });
  put('Rate', 390, { bold: true });
  put('Amount', 480, { bold: true });
  y -= 6;
  rules.push({ x1: 40, y, x2: 555 });
  y -= 14;
  for (const l of out.lines) {
    put(l.description.slice(0, 55), 40, { size: 9 });
    put(String(l.quantity), 340, { size: 9 });
    put(rupees(l.unitPrice), 390, { size: 9 });
    put(rupees(l.amount), 480, { size: 9 });
    y -= 16;
  }
  rules.push({ x1: 330, y: y + 8, x2: 555 });
  y -= 8;
  const total = (label: string, v: number, bold = false) => {
    put(label, 340, { bold });
    put(rupees(v), 480, { bold });
    y -= 16;
  };
  total('Subtotal', out.subtotal);
  if (out.intraState) {
    total('CGST 9%', out.cgst);
    total('SGST 9%', out.sgst);
  } else total('IGST 18%', out.igst);
  total('Total', out.total, true);
  total('Paid', out.paid);
  total('Balance due', out.balance, true);
  if (out.notes) {
    y -= 10;
    put(out.notes.slice(0, 95), 40, { size: 9 });
  }
  if (out.status === 'void') {
    y -= 20;
    put(`VOID: ${out.voidReason ?? ''}`.slice(0, 90), 40, { bold: true });
  }
  return { pdf: renderPdf(L, rules), fileName: `${(out.number ?? 'draft').replace(/\//g, '-')}.pdf` };
}

// ---------------------------------------------------------------- Billing figures

/** Monthly recurring revenue: active and past-due subscriptions (yearly prices ÷ 12). */
export async function mrr() {
  const subs = await SubscriptionModel.find({ status: { $in: ['active', 'past_due'] } }).select('price period').lean();
  return subs.reduce((a, s) => a + (s.period === 'yearly' ? Math.round(s.price / 12) : s.price), 0);
}

export async function revenueByMonth() {
  const months: { month: string; amount: number }[] = [];
  const d = new Date(Date.now() + 5.5 * 3_600_000);
  for (let i = 11; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    months.push({ month: `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`, amount: 0 });
  }
  const rows = await PlatformInvoiceModel.aggregate<{ _id: string; amount: number }>([
    { $unwind: '$payments' },
    { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$payments.date', timezone: 'Asia/Kolkata' } }, amount: { $sum: '$payments.amount' } } },
  ]);
  for (const r of rows) {
    const m = months.find((x) => x.month === r._id);
    if (m) m.amount = r.amount;
  }
  return months;
}

export async function billingSummary() {
  const [m, months, subs, totals] = await Promise.all([
    mrr(),
    revenueByMonth(),
    SubscriptionModel.find({ status: 'active', autoRenew: true }).lean(),
    PlatformInvoiceModel.aggregate<{ _id: string; b: number }>([{ $match: { status: { $in: ['issued', 'overdue'] } } }, { $group: { _id: '$status', b: { $sum: '$balance' } } }]),
  ]);
  const by = Object.fromEntries(totals.map((t) => [t._id, t.b]));
  const names = await schoolNames(subs.map((s) => s.institutionId));
  const renew = (days: 30 | 60 | 90) => {
    const l = subs.filter((s) => within(s.currentPeriodEnd, days));
    return { days, count: l.length, amount: l.reduce((a, s) => a + s.price, 0) };
  };
  return {
    mrr: m,
    arr: m * 12,
    outstanding: (by.issued ?? 0) + (by.overdue ?? 0),
    overdue: by.overdue ?? 0,
    revenueByMonth: months,
    renewals: [renew(30), renew(60), renew(90)],
    upcomingRenewals: subs
      .filter((s) => within(s.currentPeriodEnd, 90))
      .sort((a, b) => +a.currentPeriodEnd - +b.currentPeriodEnd)
      .map((s) => ({ schoolId: String(s.institutionId), schoolName: names.get(String(s.institutionId)) ?? '', renewsOn: s.currentPeriodEnd.toISOString(), amount: s.pendingChange?.price ?? s.price })),
  };
}

/** Raahi Ops: schools, plans, subscriptions, limits in the school portal, invoices, jobs, data requests. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  InstitutionModel,
  PlanModel,
  PlatformInvoiceModel,
  StudentModel,
  SubscriptionModel,
  UserModel,
} from '../src/models';
import { sentMessages } from '../src/services/messagingService';
import { financialYear } from '../src/services/platform/common';
import { withoutStudentIds } from '../src/services/platform/ops';
import { runPlatformJobs } from '../src/services/platform/platformJobs';
import { ADMIN, AISHA, as as school, api, opsAgent, PASSWORD, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

type Agent = Awaited<ReturnType<typeof opsAgent>>;
const agents = new Map<string, Agent>();
const ops = async (email: string) => {
  if (!agents.has(email)) agents.set(email, await opsAgent(email));
  return agents.get(email)!;
};
const OWNER = 'ops@raahi.example';
const ids = async () => {
  const [nexus, green, sunrise] = await Promise.all(['123', '204', '311'].map((c) => InstitutionModel.findOne({ institutionCode: c }).lean()));
  return { nexus: String(nexus!._id), green: String(green!._id), sunrise: String(sunrise!._id) };
};

describe('dashboard and lists', () => {
  it('dashboard, schools list, plans and billing summary', async () => {
    const o = await ops(OWNER);
    const d = (await o.get('/api/platform/dashboard')).body.data;
    expect(d.schoolsByStatus).toMatchObject({ active: 2, pending_approval: 1 });
    expect(d.students).toBeGreaterThan(140);
    // Active and past-due subscriptions: Nexus (School Plus, 250 seats) and Green Valley (past due).
    expect(d.mrr).toBe(Math.round((50000 * 250) / 12) + Math.round(11_520_000 / 12));
    expect(d.overdueAmount).toBeGreaterThan(0);
    expect(d.revenueByMonth).toHaveLength(12);
    expect(d.attention.map((x: any) => x.kind).sort()).toEqual(['overdue', 'pending', 'sync', 'trial']);

    const list = (await o.get('/api/platform/schools?pageSize=2')).body.data;
    expect(list).toMatchObject({ total: 3, page: 1, pageSize: 2 });
    const nexus = (await o.get('/api/platform/schools?search=nexus')).body.data.items[0];
    expect(nexus).toMatchObject({ code: '123', planName: 'School Plus', seatsTotal: 250, status: 'active', hasDemoData: true });
    expect(nexus.seatsUsed).toBe(await StudentModel.countDocuments({ status: 'active' }));
    expect((await o.get('/api/platform/schools?overdue=true')).body.data.items.map((s: any) => s.code)).toEqual(['204']);
    expect((await o.get('/api/platform/schools?trialEnding=true')).body.data.items.map((s: any) => s.code)).toEqual(['311']);

    const plans = (await o.get('/api/platform/plans')).body.data;
    expect(plans.find((p: any) => p.code === 'SCHOOL_PLUS')).toMatchObject({ schoolCount: 1, status: 'active', price: 50000 });
    const summary = (await o.get('/api/platform/billing/summary')).body.data;
    expect(summary.renewals.map((r: any) => r.days)).toEqual([30, 60, 90]);
  });
});

describe('schools', () => {
  it('creates a school with a trial and invites its first admin', async () => {
    const o = await ops('ops-admin@raahi.example');
    const plan = (await PlanModel.findOne({ code: 'SCHOOL' }).lean())!;
    const legacy = (await PlanModel.findOne({ code: 'LEGACY_2025' }).lean())!;
    const body = {
      name: 'Lotus Valley School', code: '312', board: 'CBSE', address: '1 Lake Road', city: 'Chennai', state: 'Tamil Nadu', academicYear: '2026-27',
      grades: [9, 10, 11, 12], contactName: 'Priya Iyer', contactEmail: 'office@lotus.example', contactPhone: '9876500001', planId: String(plan._id), seats: 200, trialDays: 14,
      admin: { name: 'Priya Iyer', email: 'admin@lotus.example' },
    };
    expect((await o.post('/api/platform/schools').send({ ...body, planId: String(legacy._id) })).body.error.code).toBe('PLAN_INACTIVE');
    expect((await o.post('/api/platform/schools').send({ ...body, code: '123' })).body.error.code).toBe('DUPLICATE_CODE');
    expect((await o.post('/api/platform/schools').send({ ...body, admin: { name: 'X Y', email: ADMIN } })).body.error.code).toBe('DUPLICATE_EMAIL');
    const res = await o.post('/api/platform/schools').send(body);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'pending_approval', subscriptionStatus: 'trial', planName: 'School', seatsTotal: 200, grades: [9, 10, 11, 12], staffCount: 1 });
    expect(res.body.data.features).toEqual(['voice_calls', 'sms', 'assessments', 'analytics']);
    const invite = [...sentMessages()].reverse().find((m) => m.to === 'admin@lotus.example');
    expect(invite?.text).toMatch(/invited you to join Lotus Valley School on Raahi as School admin/);
    const sub = (await o.get(`/api/platform/schools/${res.body.data.id}/subscription`)).body.data;
    expect(sub).toMatchObject({ status: 'trial', price: 40000 * 200, listPrice: 40000 * 200 });

    const activated = await o.post(`/api/platform/schools/${res.body.data.id}/activate`).send({ reason: 'Contract signed' });
    expect(activated.body.data.status).toBe('active');
    expect((await o.post(`/api/platform/schools/${res.body.data.id}/activate`).send({ reason: 'again' })).body.error.code).toBe('INVALID_STATE');
    expect((await o.patch(`/api/platform/schools/${res.body.data.id}`).send({ code: '999' })).body.error.code).toBe('VALIDATION_ERROR');
  });

  it('suspending a school signs its staff out; reactivating lets them back in', async () => {
    const o = await ops('ops-admin@raahi.example');
    const { green } = await ids();
    const login = await api().post('/api/auth/login').send({ identifier: 'admin@greenvalley.example', password: PASSWORD });
    const token = login.body.data.token;
    expect((await api().get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    expect((await o.post(`/api/platform/schools/${green}/suspend`).send({ reason: 'Test', confirmName: 'Green Valley' })).body.error.code).toBe('CONFIRMATION_MISMATCH');
    expect((await o.post(`/api/platform/schools/${green}/suspend`).send({ reason: 'Contract dispute', confirmName: 'Green Valley High School' })).body.data.status).toBe('suspended');
    const blocked = await api().get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('SCHOOL_SUSPENDED');
    await o.post(`/api/platform/schools/${green}/reactivate`).send({ reason: 'Resolved' });
    expect((await api().get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  });

  it('school staff, notes and usage', async () => {
    const support = await ops('ops-support@raahi.example');
    const { nexus } = await ids();
    const staff = (await support.get(`/api/platform/schools/${nexus}/staff`)).body.data;
    expect(staff.find((s: any) => s.email === ADMIN)).toMatchObject({ role: 'institution_admin', status: 'active' });
    const pooja = staff.find((s: any) => s.email === 'pooja.bhat@nexus.example');
    expect((await support.post(`/api/platform/schools/${nexus}/staff/${pooja.id}/resend-invite`)).status).toBe(200);
    expect((await support.post(`/api/platform/schools/${nexus}/notes`).send({ text: 'Asked about WhatsApp pricing.' })).status).toBe(201);
    expect((await support.get(`/api/platform/schools/${nexus}/notes`)).body.data[0]).toMatchObject({ text: 'Asked about WhatsApp pricing.', by: 'Sara Thomas' });
    const usage = (await support.get(`/api/platform/schools/${nexus}/usage`)).body.data;
    expect(usage.months).toHaveLength(12);
    expect(usage.limits).toMatchObject({ seats: 250, voiceMinutes: 10000, staffAccounts: 60 });
    expect(usage.months.at(-1).students).toBeGreaterThan(140);
  });
});

describe('plans, subscriptions and limits in the school portal', () => {
  it('plans: create, duplicate code, deactivate keeps existing schools', async () => {
    const o = await ops('ops-admin@raahi.example');
    const body = { name: 'Starter', code: 'STARTER', description: 'Small schools', price: 25000, period: 'yearly', pricingModel: 'per_student', includedSeats: 0, limits: { voiceMinutes: 1000, staffAccounts: 10, storageGb: 10 }, features: ['voice_calls'], isTrial: false };
    const created = await o.post('/api/platform/plans').send(body);
    expect(created.body.data).toMatchObject({ status: 'active', schoolCount: 0 });
    expect((await o.post('/api/platform/plans').send(body)).body.error.code).toBe('DUPLICATE_CODE');
    const plus = (await PlanModel.findOne({ code: 'SCHOOL_PLUS' }).lean())!;
    const off = await o.post(`/api/platform/plans/${plus._id}/deactivate`);
    expect(off.body.data).toMatchObject({ status: 'inactive', schoolCount: 1 });
    expect((await SubscriptionModel.findOne({ planId: plus._id }).lean())!.status).toBe('active');
    await o.post(`/api/platform/plans/${plus._id}/activate`);
  });

  it('seat limit: create and import refuse students beyond the plan', async () => {
    const o = await ops('ops-finance@raahi.example');
    const { nexus } = await ids();
    const plus = (await PlanModel.findOne({ code: 'SCHOOL_PLUS' }).lean())!;
    const used = await StudentModel.countDocuments({ institutionId: nexus, status: 'active' });
    expect((await o.patch(`/api/platform/schools/${nexus}/subscription`).send({ planId: String(plus._id), seats: used - 1, effective: 'now' })).body.error.code).toBe('SEAT_LIMIT');
    const changed = await o.patch(`/api/platform/schools/${nexus}/subscription`).send({ planId: String(plus._id), seats: used, effective: 'now' });
    expect(changed.body.data.seats).toBe(used);

    const admin = await school(ADMIN);
    const add = await admin.post('/api/admin/students', { name: 'Seat Test', studentCode: '0901', class: '9', section: 'A', guardianName: 'G P', guardianMobile: '9845000901' });
    expect(add.status).toBe(409);
    expect(add.body.error.code).toBe('SEAT_LIMIT');
    const imp = await admin.post('/api/admin/students/import', { rows: [{ admissionNo: '0902', name: 'Seat Two', class: '9', section: 'A' }] });
    expect(imp.body.data).toMatchObject({ added: 0, failed: 1 });
    expect((await admin.get('/api/admin/structure')).body.data.profile.limits.seats).toBe(used);

    // Raising seats now costs more: an adjustment invoice is drafted.
    const more = await o.patch(`/api/platform/schools/${nexus}/subscription`).send({ planId: String(plus._id), seats: used + 50, effective: 'now' });
    expect(more.body.data.history[0].detail).toMatch(/Adjustment invoice drafted/);
    expect(await PlatformInvoiceModel.countDocuments({ institutionId: nexus, kind: 'adjustment', status: 'draft' })).toBe(1);
    const later = await o.patch(`/api/platform/schools/${nexus}/subscription`).send({ planId: String(plus._id), seats: 400, effective: 'renewal' });
    expect(later.body.data.pendingChange).toMatchObject({ seats: 400, effective: 'renewal' });
  });

  it('feature switches hide and block features in the school portal', async () => {
    const o = await ops('ops-admin@raahi.example');
    const { nexus } = await ids();
    const admin = await school(ADMIN);
    expect((await admin.get('/api/admin/integrations')).status).toBe(200);
    expect((await o.put(`/api/platform/schools/${nexus}/features`).send({ overrides: [{ key: 'integrations', enabled: false }] })).body.error.code).toBe('VALIDATION_ERROR');
    const states = (await o.put(`/api/platform/schools/${nexus}/features`).send({ overrides: [{ key: 'integrations', enabled: false, reason: 'Unpaid add-on' }, { key: 'voice_calls', enabled: false, reason: 'Test' }] })).body.data;
    expect(states.find((s: any) => s.key === 'integrations')).toMatchObject({ inPlan: true, effective: false, override: { enabled: false, reason: 'Unpaid add-on', by: 'Ananya Rao' } });
    const blocked = await admin.get('/api/admin/integrations');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FEATURE_NOT_IN_PLAN');
    expect((await admin.get('/api/admin/structure')).body.data.profile.features).not.toContain('integrations');
    const call = await (await school(AISHA)).post(`/api/students/${AISHA}/request-call`, { channel: 'web' });
    expect(call.body.error.code).toBe('FEATURE_NOT_IN_PLAN');
    await o.put(`/api/platform/schools/${nexus}/features`).send({ overrides: [{ key: 'integrations', enabled: null }, { key: 'voice_calls', enabled: null }] });
    expect((await admin.get('/api/admin/integrations')).status).toBe(200);
  });

  it('trials: extend, cancel at period end, reactivate', async () => {
    const o = await ops('ops-finance@raahi.example');
    const { sunrise } = await ids();
    const before = (await o.get(`/api/platform/schools/${sunrise}/subscription`)).body.data;
    const ext = await o.post(`/api/platform/schools/${sunrise}/subscription/extend-trial`).send({ days: 10, reason: 'Board meeting delayed' });
    expect(Date.parse(ext.body.data.trialEndsAt) - Date.parse(before.trialEndsAt)).toBe(10 * 86_400_000);
    const cancel = await o.post(`/api/platform/schools/${sunrise}/subscription/cancel`).send({ when: 'period_end', reason: 'Not ready' });
    expect(cancel.body.data).toMatchObject({ autoRenew: false });
    expect(cancel.body.data.cancelAt).toBeTruthy();
    expect((await o.post(`/api/platform/schools/${sunrise}/subscription/reactivate`).send({ reason: 'Changed mind' })).body.data.autoRenew).toBe(true);
  });
});

describe('invoices and payments', () => {
  it('GST: CGST+SGST inside Karnataka, IGST outside; numbering per financial year', async () => {
    const o = await ops('ops-finance@raahi.example');
    const { nexus, sunrise } = await ids();
    const draft = (await o.post('/api/platform/invoices').send({ schoolId: sunrise })).body.data;
    expect(draft).toMatchObject({ status: 'draft', intraState: false, placeOfSupply: 'Maharashtra' });
    const edited = (await o.patch(`/api/platform/invoices/${draft.id}`).send({ lines: [{ description: 'Onboarding workshop', quantity: 2, unitPrice: 1_250_000 }] })).body.data;
    expect(edited).toMatchObject({ subtotal: 2_500_000, igst: 450_000, cgst: 0, total: 2_950_000, balance: 2_950_000 });
    const issued = (await o.post(`/api/platform/invoices/${draft.id}/issue`).send({})).body.data;
    expect(issued.number).toMatch(new RegExp(`^RH/${financialYear()}/\\d{4}$`));
    expect(issued.seller).toMatchObject({ legalName: 'Raahi Education Private Limited', state: 'Karnataka' });
    expect((await o.patch(`/api/platform/invoices/${draft.id}`).send({ notes: 'x' })).body.error.code).toBe('INVOICE_NOT_DRAFT');

    const local = (await o.post('/api/platform/invoices').send({ schoolId: nexus, fromSubscription: true })).body.data;
    expect(local).toMatchObject({ intraState: true });
    expect(local.cgst).toBe(local.sgst);
    expect(local.cgst).toBe(Math.round(local.subtotal * 0.09));

    // Part payments, then paid.
    await o.post(`/api/platform/invoices/${draft.id}/payments`).send({ amount: 1_000_000, date: new Date().toISOString(), method: 'upi', reference: 'UPI-1' });
    expect((await o.post(`/api/platform/invoices/${draft.id}/payments`).send({ amount: 9_999_999, date: new Date().toISOString(), method: 'upi' })).body.error.code).toBe('VALIDATION_ERROR');
    const paid = (await o.post(`/api/platform/invoices/${draft.id}/payments`).send({ amount: 1_950_000, date: new Date().toISOString(), method: 'bank_transfer' })).body.data;
    expect(paid).toMatchObject({ status: 'paid', balance: 0, paid: 2_950_000 });
    expect(paid.payments).toHaveLength(2);
    expect((await o.post(`/api/platform/invoices/${draft.id}/void`).send({ reason: 'oops' })).body.error.code).toBe('INVALID_STATE');

    const pdf = await o.get(`/api/platform/invoices/${draft.id}/pdf`);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(pdf.body).subarray(0, 5).toString()).toBe('%PDF-');

    const list = (await o.get('/api/platform/invoices?status=overdue')).body.data;
    expect(list.items.map((i: any) => i.schoolName)).toEqual(['Green Valley High School']);
    expect(list.totals.overdue).toBe(list.items[0].balance);
    // The school sees its issued invoices.
    const theirs = (await (await school(ADMIN)).get('/api/admin/invoices')).body.data;
    expect(theirs[0]).toMatchObject({ status: expect.stringMatching(/paid|due/) });
  });

  it('overdue → suspended after 7 days → active again once paid', async () => {
    const { green } = await ids();
    await runPlatformJobs(new Date(Date.now() + 5 * 86_400_000));
    const s = (await InstitutionModel.findById(green).lean())!;
    expect(s).toMatchObject({ status: 'suspended', suspendedForPayment: true, suspendedReason: 'Payment overdue' });
    expect((await SubscriptionModel.findOne({ institutionId: green }).lean())!.status).toBe('suspended');

    const o = await ops('ops-finance@raahi.example');
    const overdue = (await PlatformInvoiceModel.findOne({ institutionId: green, status: 'overdue' }).lean())!;
    await o.post(`/api/platform/invoices/${overdue._id}/payments`).send({ amount: overdue.balance, date: new Date().toISOString(), method: 'cheque', reference: 'CHQ 1102' });
    expect((await InstitutionModel.findById(green).lean())!.status).toBe('active');
    expect((await SubscriptionModel.findOne({ institutionId: green }).lean())!.status).toBe('active');
  });
});

describe('data requests', () => {
  it('export: builds a ZIP and emails the school admins a 7-day link', async () => {
    const o = await ops('ops-admin@raahi.example');
    const list = (await o.get('/api/platform/data-requests')).body.data.items;
    const exp = list.find((r: any) => r.type === 'export');
    expect((await o.post(`/api/platform/data-requests/${exp.id}/complete`).send({})).body.error.code).toBe('INVALID_STATE');
    await o.post(`/api/platform/data-requests/${exp.id}/start`).send({});
    const done = (await o.post(`/api/platform/data-requests/${exp.id}/complete`).send({})).body.data;
    expect(done.status).toBe('completed');
    expect(done.downloadExpiresAt).toBeTruthy();
    const zip = await o.get(`/api/platform/data-requests/${exp.id}/download`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect((zip.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    expect((zip.body as Buffer).includes(Buffer.from('students.csv'))).toBe(true);
    expect([...sentMessages()].reverse().find((m) => m.template === 'data_export_ready')?.text).toMatch(/\/api\/files\/[a-f0-9]{24}\?exp=/);
  });

  it('deletion: owner only, asks again when there is an unpaid invoice, deletes after 30 days', async () => {
    const admin = await ops('ops-admin@raahi.example');
    const { green } = await ids();
    const del = (await admin.get('/api/platform/data-requests')).body.data.items.find((r: any) => r.type === 'deletion');
    expect((await admin.post(`/api/platform/data-requests/${del.id}/start`).send({})).status).toBe(403);
    const owner = await ops(OWNER);
    // Issue Green Valley's renewal invoice, so the school has an unpaid one.
    const draft = (await PlatformInvoiceModel.findOne({ institutionId: green, status: 'draft' }).lean())!;
    await owner.post(`/api/platform/invoices/${draft._id}/issue`).send({});
    await owner.post(`/api/platform/data-requests/${del.id}/start`).send({});
    const unpaid = await owner.post(`/api/platform/data-requests/${del.id}/complete`).send({});
    expect(unpaid.body.error.code).toBe('UNPAID_INVOICE');
    const sched = (await owner.post(`/api/platform/data-requests/${del.id}/complete`).send({ confirmUnpaid: true })).body.data;
    expect(sched.status).toBe('scheduled');
    await runPlatformJobs(new Date(Date.now() + 31 * 86_400_000));
    const s = (await InstitutionModel.findById(green).lean())!;
    expect(s).toMatchObject({ status: 'offboarded', name: 'Deleted school 204' });
    expect(await UserModel.countDocuments({ institutionId: green })).toBe(0);
    expect(await PlatformInvoiceModel.countDocuments({ institutionId: green })).toBeGreaterThan(0); // invoices are kept
  });
});

describe('announcements', () => {
  it('banners reach the school portal; notifications go to school admins', async () => {
    const o = await ops('ops-admin@raahi.example');
    const now = Date.now();
    const res = await o.post('/api/platform/announcements').send({
      title: 'New: WhatsApp reminders', message: 'Send assessment reminders on WhatsApp.', audience: { type: 'all', ids: [] },
      channels: ['banner', 'notification'], level: 'info', startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 86_400_000).toISOString(),
    });
    expect(res.body.data).toMatchObject({ status: 'live' });
    const admin = await school(ADMIN);
    const banners = (await admin.get('/api/admin/banners')).body.data;
    expect(banners.map((b: any) => b.title)).toContain('New: WhatsApp reminders');
    expect((await admin.get('/api/admin/notifications')).body.data.some((n: any) => n.title === 'New: WhatsApp reminders')).toBe(true);
    const ended = await o.patch(`/api/platform/announcements/${res.body.data.id}`).send({ end: true });
    expect(ended.body.data.status).toBe('ended');
    expect((await admin.get('/api/admin/banners')).body.data.map((b: any) => b.title)).not.toContain('New: WhatsApp reminders');
  });

  it('health shows counts only', async () => {
    const o = await ops(OWNER);
    const h = (await o.get('/api/platform/health')).body.data;
    expect(h.services.map((s: any) => s.key)).toEqual(['heykoala', 'bedrock', 'database', 'email', 'queue']);
    expect(h.errors.byHour).toHaveLength(24);
    expect(JSON.stringify(h)).not.toMatch(/@|\+91/);
    for (const s of h.syncFailures) expect(s.lastError).not.toMatch(/Student \S*\d/);
    expect(withoutStudentIds('Student NX-0999 exists in the school system but its class "XI-E" is not mapped to a Raahi class.')).toBe('A student exists in the school system but its class "XI-E" is not mapped to a Raahi class.');
    expect(withoutStudentIds('No student with admission number 1234.')).toBe('No student with that admission number.');
    expect(withoutStudentIds("No student seats left on the school's Raahi plan, so 77 was not added.")).toBe("No student seats left on the school's Raahi plan, so a student was not added.");
  });
});

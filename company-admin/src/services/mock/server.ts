/**
 * In-browser stand-in for /api/platform (VITE_USE_MOCK=true). Follows the same rules as the real
 * backend where it matters to the UI: 404 for every route while signed out, role checks (403),
 * error codes, paging, GST maths and money in paise. Data resets when the page reloads, except
 * the signed-in session (kept in sessionStorage to mimic the cookie).
 */
import { ApiError } from '../api';
import { can, type Capability } from '@/lib/permissions';
import type {
  AnnouncementInput, CompanyRole, CreateSchoolInput, Dashboard, FeatureKey, FeatureState, Invoice, InvoiceRow, Paged, PlanInput, PlatformUser,
  SchoolDetail, SchoolRow, SchoolStatus, SubscriptionChange,
} from '@/types';
import * as D from './data';

type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (p: Record<string, string>, body: Body, query: URLSearchParams) => unknown;

const SESSION_KEY = 'ops.mock.session';
const challenges = new Map<string, { memberId: string; step: 'mfa' | 'enrol' }>();

function fail(status: number, message: string, code: string): never {
  throw new ApiError(message, status, code);
}

function sessionUser(): D.MockMember | undefined {
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(SESSION_KEY);
  } catch {
    /* storage blocked */
  }
  const m = D.team.find((x) => x.id === id);
  return m && m.status === 'active' ? m : undefined;
}
function setSession(id: string | null) {
  try {
    if (id) sessionStorage.setItem(SESSION_KEY, id);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

let current: D.MockMember | undefined;
const me = () => current!;
function need(cap: Capability) {
  if (!can(me().role, cap)) fail(403, "Your role can't do this.", 'FORBIDDEN');
}
const toUser = (m: D.MockMember): PlatformUser => ({ id: m.id, name: m.name, email: m.email, role: m.role });

function log(action: string, schoolId?: string, reason?: string) {
  const u = current;
  D.audit.unshift({
    id: `au-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    at: new Date().toISOString(),
    actorName: u?.name ?? 'System',
    actorRole: u?.role ?? 'system',
    action,
    schoolId,
    schoolName: schoolId ? D.schools.find((s) => s.id === schoolId)?.name : undefined,
    reason,
    ip: u ? '10.0.4.18' : undefined,
  });
}

function paged<T>(items: T[], q: URLSearchParams): Paged<T> {
  const page = Math.max(1, Number(q.get('page') ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(q.get('pageSize') ?? 25)));
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
}

const reason = (b: Body, label = 'a reason') => {
  const r = String(b.reason ?? '').trim();
  if (!r) fail(400, `Please give ${label}.`, 'VALIDATION_ERROR');
  return r;
};

// ------------------------------------------------------------------ derived views

const school = (id: string) => D.schools.find((s) => s.id === id) ?? fail(404, 'School not found.', 'NOT_FOUND');
const sub = (id: string) => D.subscriptions.find((s) => s.schoolId === id);
const plan = (id: string) => D.plans.find((p) => p.id === id) ?? fail(404, 'Plan not found.', 'NOT_FOUND');

function featuresFor(id: string): FeatureState[] {
  const s = sub(id);
  const inPlan = new Set(s ? plan(s.planId).features : []);
  const ov = D.overrides.get(id);
  const keys: FeatureKey[] = ['voice_calls', 'phone_calls', 'integrations', 'report_card_reading', 'whatsapp', 'sms', 'assessments', 'analytics'];
  return keys.map((key) => {
    const o = ov?.get(key);
    const live = o && (!o.expiresAt || new Date(o.expiresAt).getTime() > Date.now()) ? o : undefined;
    return { key, inPlan: inPlan.has(key), override: live, effective: live ? live.enabled : inPlan.has(key) };
  });
}

function overdueFor(id: string) {
  return D.invoices.filter((i) => i.schoolId === id && i.status === 'overdue').reduce((a, i) => a + i.balance, 0);
}

function row(s: D.MockSchool): SchoolRow {
  const sb = sub(s.id)!;
  return {
    id: s.id, name: s.name, code: s.code, city: s.city, state: s.state, board: s.board, status: s.status,
    planId: sb.planId, planName: sb.planName, subscriptionStatus: sb.status,
    seatsUsed: s.students, seatsTotal: sb.seats,
    renewsOn: sb.status === 'trial' || sb.status === 'cancelled' ? undefined : sb.currentPeriodEnd,
    trialEndsAt: sb.trialEndsAt, lastActiveAt: s.lastActiveAt, students: s.students, overdueAmount: overdueFor(s.id), hasDemoData: s.hasDemoData,
  };
}

function detail(s: D.MockSchool): SchoolDetail {
  return {
    ...row(s),
    address: s.address, academicYear: s.academicYear, grades: s.grades, contactName: s.contactName, contactEmail: s.contactEmail,
    contactPhone: s.contactPhone, billingName: s.billingName, gstin: s.gstin, staffCount: (D.staff.get(s.id) ?? []).length,
    createdAt: s.createdAt, offboarding: s.offboarding, features: featuresFor(s.id).filter((f) => f.effective).map((f) => f.key),
  };
}

const invoiceRow = (i: Invoice): InvoiceRow => ({ id: i.id, number: i.number, schoolId: i.schoolId, schoolName: i.schoolName, status: i.status, issueDate: i.issueDate, dueDate: i.dueDate, total: i.total, balance: i.balance });
const invoice = (id: string) => D.invoices.find((i) => i.id === id) ?? fail(404, 'Invoice not found.', 'NOT_FOUND');

/** Monthly recurring revenue from active and past-due subscriptions. */
function mrr() {
  return D.subscriptions.filter((s) => s.status === 'active' || s.status === 'past_due').reduce((a, s) => a + (s.period === 'yearly' ? Math.round(s.price / 12) : s.price), 0);
}

function revenueByMonth() {
  const months: { month: string; amount: number }[] = [];
  const d = new Date();
  for (let i = 11; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    months.push({ month: `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`, amount: 0 });
  }
  for (const inv of D.invoices) for (const p of inv.payments) {
    const k = p.date.slice(0, 7);
    const m = months.find((x) => x.month === k);
    if (m) m.amount += p.amount;
  }
  // Older payments in the demo are spread so the chart isn't empty.
  months.forEach((m, i) => (m.amount += [42, 38, 51, 47, 60, 55, 72, 68, 80, 77, 85, 64][i] * 500000));
  return months;
}

const within = (iso: string | undefined, days: number) => !!iso && new Date(iso).getTime() > Date.now() && new Date(iso).getTime() - Date.now() <= days * 86_400_000;

function setInstitutionStatus(s: D.MockSchool, status: SchoolStatus) {
  s.status = status;
}

// ------------------------------------------------------------------ routes

const routes: [string, string, Handler, boolean?][] = [
  // ---------------------------------------------------------------- auth (open)
  ['POST', '/auth/login', (_p, b) => {
    const m = D.team.find((x) => x.email.toLowerCase() === String(b.email ?? '').trim().toLowerCase());
    if (m?.lockedUntil && m.lockedUntil > Date.now()) fail(423, 'Too many attempts. This account is locked for 15 minutes.', 'ACCOUNT_LOCKED');
    // Demo accounts accept any password of 12+ characters; the real backend checks the hash.
    if (!m || m.status !== 'active' || String(b.password ?? '').length < 12) {
      if (m) {
        m.failed += 1;
        if (m.failed >= 5) {
          m.lockedUntil = Date.now() + 15 * 60000;
          m.failed = 0;
        }
      }
      log('Failed sign-in');
      fail(401, 'That email and password do not match.', 'INVALID_CREDENTIALS');
    }
    const challengeId = `ch-${Math.random().toString(36).slice(2)}`;
    const step = m.needsEnrolment || !m.mfaEnabled ? 'enrol' : 'mfa';
    challenges.set(challengeId, { memberId: m.id, step });
    return { step, challengeId };
  }, true],
  ['POST', '/auth/mfa/setup', (_p, b) => {
    const c = challenges.get(b.challengeId) ?? fail(400, 'Your sign-in expired. Start again.', 'INVALID_CODE');
    const m = D.team.find((x) => x.id === c.memberId)!;
    const secret = 'JBSWY3DPEHPK3PXPRAAHIDEMO';
    return { secret: secret.match(/.{1,4}/g)!.join(' '), otpauthUrl: `otpauth://totp/Raahi%20Ops:${encodeURIComponent(m.email)}?secret=${secret}&issuer=Raahi%20Ops&digits=6&period=30` };
  }, true],
  ['POST', '/auth/mfa/verify', (_p, b) => {
    const c = challenges.get(b.challengeId) ?? fail(400, 'Your sign-in expired. Start again.', 'INVALID_CODE');
    const m = D.team.find((x) => x.id === c.memberId)!;
    // Demo: any 6 digits except 000000 (to show the error).
    if (!/^\d{6}$/.test(String(b.code ?? '')) || b.code === '000000') {
      m.failed += 1;
      if (m.failed >= 5) {
        m.lockedUntil = Date.now() + 15 * 60000;
        m.failed = 0;
        challenges.delete(b.challengeId);
        fail(423, 'Too many wrong codes. This account is locked for 15 minutes.', 'ACCOUNT_LOCKED');
      }
      fail(400, "That code didn't work. Check the time on your phone and try the newest code.", 'INVALID_CODE');
    }
    challenges.delete(b.challengeId);
    m.failed = 0;
    m.lastActiveAt = new Date().toISOString();
    setSession(m.id);
    current = m;
    if (c.step === 'enrol') {
      m.needsEnrolment = false;
      m.mfaEnabled = true;
      log('Set up authenticator app');
      log('Signed in');
      return { user: toUser(m), recoveryCodes: Array.from({ length: 10 }, () => `${rnd4()}-${rnd4()}`) };
    }
    log('Signed in');
    return { user: toUser(m) };
  }, true],
  ['POST', '/auth/recovery', (_p, b) => {
    const c = challenges.get(b.challengeId) ?? fail(400, 'Your sign-in expired. Start again.', 'INVALID_CODE');
    if (!/^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(String(b.code ?? '').trim())) fail(400, "That recovery code didn't work.", 'INVALID_CODE');
    const m = D.team.find((x) => x.id === c.memberId)!;
    challenges.delete(b.challengeId);
    setSession(m.id);
    current = m;
    log('Signed in with a recovery code');
    return { user: toUser(m) };
  }, true],
  ['GET', '/auth/me', () => {
    const m = sessionUser() ?? fail(404, 'Not found.', 'NOT_FOUND');
    return { user: toUser(m) };
  }, true],
  ['POST', '/auth/logout', (_p, b) => {
    if (current) log(b.everywhere ? 'Signed out everywhere' : 'Signed out');
    setSession(null);
    return null;
  }, true],
  ['GET', '/invites/:token', (p) => {
    const inv = D.invites.get(p.token);
    if (!inv || new Date(inv.expiresAt).getTime() < Date.now()) fail(404, 'This invite link has expired or was already used. Ask an owner for a new one.', 'NOT_FOUND');
    const m = D.team.find((x) => x.id === inv.memberId)!;
    return { email: m.email, role: m.role, invitedBy: m.invitedBy ?? 'Raahi', expiresAt: inv.expiresAt };
  }, true],
  ['POST', '/invites/:token/accept', (p, b) => {
    const inv = D.invites.get(p.token) ?? fail(404, 'This invite link has expired or was already used.', 'NOT_FOUND');
    if (String(b.password ?? '').length < 12) fail(400, 'Use at least 12 characters for your password.', 'VALIDATION_ERROR');
    const m = D.team.find((x) => x.id === inv.memberId)!;
    m.name = String(b.name ?? m.name).trim() || m.name;
    m.status = 'active';
    m.needsEnrolment = true;
    D.invites.delete(p.token);
    const challengeId = `ch-${Math.random().toString(36).slice(2)}`;
    challenges.set(challengeId, { memberId: m.id, step: 'enrol' });
    return { step: 'enrol', challengeId };
  }, true],

  // ---------------------------------------------------------------- signed in
  ['POST', '/auth/password', (_p, b) => {
    if (String(b.newPassword ?? '').length < 12) fail(400, 'Use at least 12 characters for your new password.', 'VALIDATION_ERROR');
    if (!b.currentPassword) fail(400, 'Your current password is not right.', 'INVALID_CREDENTIALS');
    log('Changed password');
    return null;
  }],

  ['GET', '/dashboard', () => {
    need('dashboard.view');
    const by = { pending_approval: 0, active: 0, suspended: 0, offboarding: 0, offboarded: 0 } as Dashboard['schoolsByStatus'];
    D.schools.forEach((s) => (by[s.status] += 1));
    const usage = D.schools.map((s) => D.usageFor(s.id).at(-1)!);
    const m = mrr();
    const attention: Dashboard['attention'] = [];
    for (const s of D.schools) {
      const r = row(s);
      if (r.overdueAmount) attention.push({ kind: 'overdue', schoolId: s.id, schoolName: s.name, detail: `₹${(r.overdueAmount / 100).toLocaleString('en-IN')} overdue` });
      if (within(r.trialEndsAt, 7)) attention.push({ kind: 'trial', schoolId: s.id, schoolName: s.name, detail: `Trial ends in ${Math.ceil((new Date(r.trialEndsAt!).getTime() - Date.now()) / 86400000)} days` });
      const f = D.usageFor(s.id).at(-1)!.syncFailures;
      if (f) attention.push({ kind: 'sync', schoolId: s.id, schoolName: s.name, detail: `${f} sync failures in 24 h` });
      if (s.status === 'pending_approval') attention.push({ kind: 'pending', schoolId: s.id, schoolName: s.name, detail: 'Waiting for approval' });
    }
    return {
      schoolsByStatus: by,
      students: D.schools.reduce((a, s) => a + s.students, 0),
      staff: [...D.staff.values()].reduce((a, l) => a + l.filter((x) => x.status === 'active').length, 0),
      callsThisMonth: usage.reduce((a, u) => a + u.calls, 0),
      voiceMinutesThisMonth: usage.reduce((a, u) => a + u.voiceMinutes, 0),
      mrr: m,
      arr: m * 12,
      overdueAmount: D.invoices.filter((i) => i.status === 'overdue').reduce((a, i) => a + i.balance, 0),
      trialsEnding7d: D.subscriptions.filter((s) => s.status === 'trial' && within(s.trialEndsAt, 7)).length,
      renewals30d: D.subscriptions.filter((s) => s.status === 'active' && within(s.currentPeriodEnd, 30)).length,
      openDataRequests: D.dataRequests.filter((r) => r.status === 'open' || r.status === 'in_progress').length,
      syncFailures24h: usage.reduce((a, u) => a + u.syncFailures, 0),
      revenueByMonth: revenueByMonth(),
      attention,
      recentActivity: D.audit.filter((a) => a.action !== 'Signed in').slice(0, 8),
    } satisfies Dashboard;
  }],

  // ---------------------------------------------------------------- schools
  ['GET', '/schools/next-code', () => {
    need('schools.manage');
    const used = new Set(D.schools.map((s) => Number(s.code)));
    let n = Math.max(...used) + 1;
    while (used.has(n)) n++;
    return { code: String(n) };
  }],
  ['GET', '/schools', (_p, _b, q) => {
    need('schools.view');
    const search = (q.get('search') ?? '').trim().toLowerCase();
    let list = D.schools.map(row);
    if (search) list = list.filter((s) => s.name.toLowerCase().includes(search) || s.code.includes(search) || s.city.toLowerCase().includes(search));
    if (q.get('status')) list = list.filter((s) => s.status === q.get('status'));
    if (q.get('plan')) list = list.filter((s) => s.planId === q.get('plan'));
    if (q.get('board')) list = list.filter((s) => s.board === q.get('board'));
    if (q.get('city')) list = list.filter((s) => s.city === q.get('city'));
    if (q.get('trialEnding')) list = list.filter((s) => s.subscriptionStatus === 'trial' && within(s.trialEndsAt, 7));
    if (q.get('overdue')) list = list.filter((s) => s.overdueAmount > 0);
    list.sort((a, b) => a.name.localeCompare(b.name));
    return paged(list, q);
  }],
  ['POST', '/schools', (_p, b) => {
    need('schools.manage');
    const body = b as CreateSchoolInput;
    if (!/^\d{3,6}$/.test(body.code)) fail(400, 'The school code must be 3 to 6 digits.', 'VALIDATION_ERROR');
    if (D.schools.some((s) => s.code === body.code)) fail(409, `Code ${body.code} is already used by another school.`, 'DUPLICATE_CODE');
    const all = [...D.staff.values()].flat();
    if (all.some((x) => x.email.toLowerCase() === body.admin.email.toLowerCase())) fail(409, 'Someone already uses this email in Raahi.', 'DUPLICATE_EMAIL');
    const p = plan(body.planId);
    if (p.status !== 'active') fail(409, 'This plan is not offered any more. Choose another.', 'PLAN_INACTIVE');
    const id = `sc-${body.code}`;
    const s: D.MockSchool = {
      id, name: body.name.trim(), code: body.code, board: body.board, address: body.address, city: body.city, state: body.state,
      academicYear: body.academicYear, grades: body.grades, contactName: body.contactName, contactEmail: body.contactEmail, contactPhone: body.contactPhone,
      billingName: body.name.trim(), status: 'pending_approval', students: 0, hasDemoData: false, createdAt: new Date().toISOString(),
    };
    D.schools.push(s);
    const list = p.pricingModel === 'per_student' ? p.price * body.seats : p.price;
    const trial = body.trialDays ? new Date(Date.now() + body.trialDays * 86400000).toISOString() : undefined;
    const start = body.startDate ?? new Date().toISOString();
    D.subscriptions.push({
      id: `sub-${id}`, schoolId: id, planId: p.id, planName: p.name, seats: body.seats, price: body.priceOverride ?? list, listPrice: list,
      discountReason: body.priceOverride != null ? body.priceOverrideReason : undefined, period: p.period, startedAt: start,
      currentPeriodEnd: trial ?? new Date(new Date(start).getTime() + (p.period === 'yearly' ? 365 : 30) * 86400000).toISOString(),
      trialEndsAt: trial, status: trial ? 'trial' : 'active', autoRenew: true,
      history: [{ at: new Date().toISOString(), by: me().name, action: 'Plan assigned', detail: `${p.name}, ${body.seats} seats${trial ? `, ${body.trialDays}-day trial` : ''}` }],
    });
    D.staff.set(id, [{ id: `${id}-st-1`, name: body.admin.name, email: body.admin.email, role: 'institution_admin', status: 'invited' }]);
    log('Created school', id);
    log(`Invited ${body.admin.name} as school admin`, id);
    return detail(s);
  }],
  ['GET', '/schools/:id', (p) => {
    need('schools.view');
    return detail(school(p.id));
  }],
  ['PATCH', '/schools/:id', (p, b) => {
    need('schools.manage');
    const s = school(p.id);
    if (b.code && b.code !== s.code) fail(400, "The school code can't change after the school is created.", 'VALIDATION_ERROR');
    const editable = ['name', 'board', 'address', 'city', 'state', 'academicYear', 'grades', 'contactName', 'contactEmail', 'contactPhone', 'billingName', 'gstin'] as const;
    for (const k of editable) if (b[k] !== undefined) (s as unknown as Record<string, unknown>)[k] = b[k];
    log('Edited school details', s.id);
    return detail(s);
  }],
  ['POST', '/schools/:id/:action', (p, b) => {
    const s = school(p.id);
    const r = reason(b);
    const sb = sub(s.id)!;
    switch (p.action) {
      case 'activate':
        need('schools.manage');
        if (s.status !== 'pending_approval') fail(409, 'Only schools waiting for approval can be activated.', 'INVALID_STATE');
        setInstitutionStatus(s, 'active');
        log('Activated school', s.id, r);
        break;
      case 'suspend':
        need('schools.manage');
        if (s.status !== 'active') fail(409, 'Only active schools can be suspended.', 'INVALID_STATE');
        if (String(b.confirmName ?? '').trim() !== s.name) fail(400, 'The school name you typed does not match.', 'CONFIRMATION_MISMATCH');
        setInstitutionStatus(s, 'suspended');
        log('Suspended school', s.id, r);
        break;
      case 'reactivate':
        need('schools.manage');
        if (s.status !== 'suspended') fail(409, 'Only suspended schools can be reactivated.', 'INVALID_STATE');
        setInstitutionStatus(s, 'active');
        if (sb.status === 'suspended') sb.status = 'active';
        log('Reactivated school', s.id, r);
        break;
      case 'offboard':
        need('schools.offboard');
        if (String(b.confirmName ?? '').trim() !== s.name) fail(400, 'The school name you typed does not match.', 'CONFIRMATION_MISMATCH');
        s.offboarding = { requestedAt: new Date().toISOString(), deleteAfter: new Date(Date.now() + 30 * 86400000).toISOString(), exportFirst: !!b.exportFirst, reason: r };
        setInstitutionStatus(s, 'offboarding');
        sb.status = 'cancelled';
        sb.autoRenew = false;
        if (b.exportFirst) D.dataRequests.unshift({ id: `dr-${Date.now()}`, schoolId: s.id, schoolName: s.name, type: 'export', status: 'in_progress', requestedAt: new Date().toISOString(), requestedBy: me().name, assignee: me().name });
        log('Started offboarding', s.id, r);
        break;
      case 'cancel-offboard':
        need('schools.offboard');
        if (s.status !== 'offboarding') fail(409, 'This school is not being offboarded.', 'INVALID_STATE');
        s.offboarding = undefined;
        setInstitutionStatus(s, 'active');
        sb.status = 'active';
        sb.autoRenew = true;
        log('Cancelled offboarding', s.id, r);
        break;
      default:
        fail(404, 'Not found.', 'NOT_FOUND');
    }
    return detail(s);
  }],
  ['GET', '/schools/:id/staff', (p) => {
    need('schools.view');
    school(p.id);
    return D.staff.get(p.id) ?? [];
  }],
  ['POST', '/schools/:id/staff/invite', (p, b) => {
    need('schools.staff');
    const list = D.staff.get(p.id) ?? [];
    if ([...D.staff.values()].flat().some((x) => x.email.toLowerCase() === String(b.email).toLowerCase())) fail(409, 'Someone already uses this email in Raahi.', 'DUPLICATE_EMAIL');
    const st = { id: `${p.id}-st-${Date.now()}`, name: b.name, email: b.email, role: 'institution_admin' as const, status: 'invited' as const };
    list.push(st);
    D.staff.set(p.id, list);
    log(`Invited ${b.name} as school admin`, p.id);
    return st;
  }],
  ['POST', '/schools/:id/staff/:userId/:action', (p) => {
    need('schools.staff');
    const st = (D.staff.get(p.id) ?? []).find((x) => x.id === p.userId) ?? fail(404, 'Staff member not found.', 'NOT_FOUND');
    if (p.action === 'resend-invite') {
      if (st.status !== 'invited') fail(409, 'This person has already accepted their invite.', 'INVALID_STATE');
      log(`Resent invite to ${st.name}`, p.id);
    } else if (p.action === 'disable') {
      st.status = 'disabled';
      log(`Disabled ${st.name}`, p.id);
    } else if (p.action === 'enable') {
      st.status = 'active';
      log(`Enabled ${st.name}`, p.id);
    }
    return st;
  }],
  ['GET', '/schools/:id/usage', (p) => {
    need('schools.view');
    const sb = sub(p.id)!;
    return { months: D.usageFor(school(p.id).id), limits: { ...plan(sb.planId).limits, seats: sb.seats } };
  }],
  ['GET', '/schools/:id/activity', (p, _b, q) => {
    need('schools.view');
    return paged(D.activityFor(school(p.id).id), q);
  }],
  ['GET', '/schools/:id/notes', (p) => {
    need('schools.view');
    return D.notes.get(p.id) ?? [];
  }],
  ['POST', '/schools/:id/notes', (p, b) => {
    need('schools.notes');
    const text = String(b.text ?? '').trim();
    if (!text) fail(400, 'Write a note first.', 'VALIDATION_ERROR');
    const n = { id: `n-${Date.now()}`, text, by: me().name, at: new Date().toISOString() };
    D.notes.set(p.id, [n, ...(D.notes.get(p.id) ?? [])]);
    log('Added an internal note', p.id);
    return n;
  }],

  // ---------------------------------------------------------------- support sessions
  ['GET', '/support-sessions', () => {
    need('schools.view');
    const t = Date.now();
    return D.supportSessions.filter((s) => new Date(s.endsAt).getTime() > t);
  }],
  ['POST', '/schools/:id/support-sessions', (p, b) => {
    need('support.sessions');
    const s = school(p.id);
    const r = reason(b);
    const minutes = Number(b.minutes);
    if (!(minutes >= 15 && minutes <= 60)) fail(400, 'Choose between 15 and 60 minutes.', 'VALIDATION_ERROR');
    const ss = { id: `ss-${Date.now()}`, schoolId: s.id, schoolName: s.name, staffName: me().name, reason: r, startedAt: new Date().toISOString(), endsAt: new Date(Date.now() + minutes * 60000).toISOString() };
    D.supportSessions.unshift(ss);
    log(`Started a support session (${minutes} min)`, s.id, r);
    return { ...ss, link: `https://school.example/support/one-time-${Math.random().toString(36).slice(2, 10)}` };
  }],
  ['DELETE', '/support-sessions/:id', (p) => {
    need('support.sessions');
    const ss = D.supportSessions.find((x) => x.id === p.id) ?? fail(404, 'Session not found.', 'NOT_FOUND');
    ss.endsAt = new Date().toISOString();
    log('Ended a support session', ss.schoolId);
    return null;
  }],

  // ---------------------------------------------------------------- plans
  ['GET', '/plans', () => {
    need('plans.view');
    return D.plans.map((p) => ({ ...p, schoolCount: D.subscriptions.filter((s) => s.planId === p.id && s.status !== 'cancelled' && s.status !== 'expired').length }));
  }],
  ['POST', '/plans', (_p, b) => {
    need('plans.manage');
    const body = b as PlanInput;
    if (D.plans.some((p) => p.code.toUpperCase() === body.code.toUpperCase())) fail(409, 'Another plan already uses this code.', 'DUPLICATE_CODE');
    const pl = { ...body, id: `pl-${Date.now()}`, status: 'active' as const };
    D.plans.push(pl);
    log(`Created plan ${pl.name}`);
    return { ...pl, schoolCount: 0 };
  }],
  ['PATCH', '/plans/:id', (p, b) => {
    need('plans.manage');
    const pl = plan(p.id);
    Object.assign(pl, b, { id: pl.id, status: pl.status });
    log(`Edited plan ${pl.name}`);
    return { ...pl, schoolCount: D.subscriptions.filter((s) => s.planId === pl.id).length };
  }],
  ['POST', '/plans/:id/:action', (p) => {
    need('plans.manage');
    const pl = plan(p.id);
    pl.status = p.action === 'activate' ? 'active' : 'inactive';
    log(`${p.action === 'activate' ? 'Activated' : 'Deactivated'} plan ${pl.name}`);
    return { ...pl, schoolCount: D.subscriptions.filter((s) => s.planId === pl.id).length };
  }],

  // ---------------------------------------------------------------- subscriptions and features
  ['GET', '/schools/:id/subscription', (p) => {
    need('schools.view');
    return sub(school(p.id).id) ?? null;
  }],
  ['PATCH', '/schools/:id/subscription', (p, b) => {
    need('subscriptions.manage');
    const body = b as SubscriptionChange;
    const sb = sub(school(p.id).id) ?? fail(404, 'No subscription.', 'NOT_FOUND');
    const pl = plan(body.planId);
    if (pl.status !== 'active' && pl.id !== sb.planId) fail(409, 'This plan is not offered any more. Choose another.', 'PLAN_INACTIVE');
    if (body.seats < school(p.id).students && body.effective === 'now') fail(409, `The school already has ${school(p.id).students} students. Seats can't go below that.`, 'SEAT_LIMIT');
    const list = pl.pricingModel === 'per_student' ? pl.price * body.seats : pl.price;
    const label = `${sb.planName}, ${sb.seats} seats → ${pl.name}, ${body.seats} seats`;
    if (body.effective === 'renewal') {
      sb.pendingChange = { planName: pl.name, seats: body.seats, effective: 'renewal', at: sb.currentPeriodEnd };
      sb.history.unshift({ at: new Date().toISOString(), by: me().name, action: 'Change scheduled for renewal', detail: label });
    } else {
      const daysLeft = Math.max(0, Math.ceil((new Date(sb.currentPeriodEnd).getTime() - Date.now()) / 86400000));
      const newPrice = body.priceOverride ?? list;
      const diff = Math.round(((newPrice - sb.price) * daysLeft) / (sb.period === 'yearly' ? 365 : 30));
      Object.assign(sb, { planId: pl.id, planName: pl.name, seats: body.seats, price: newPrice, listPrice: list, discountReason: body.priceOverride != null ? body.reason : undefined, pendingChange: undefined });
      if (diff > 0 && sb.status !== 'trial') {
        D.invoices.push(D.newInvoice(p.id, [{ description: `Adjustment: ${label}, ${daysLeft} days remaining`, quantity: 1, unitPrice: diff }]));
      }
      sb.history.unshift({ at: new Date().toISOString(), by: me().name, action: 'Plan changed now', detail: `${label}${diff > 0 && sb.status !== 'trial' ? `. Adjustment invoice drafted.` : ''}` });
    }
    log(`Changed subscription: ${label} (${body.effective === 'now' ? 'now' : 'at renewal'})`, p.id, body.reason);
    return sb;
  }],
  ['POST', '/schools/:id/subscription/:action', (p, b) => {
    need('subscriptions.manage');
    const sb = sub(school(p.id).id) ?? fail(404, 'No subscription.', 'NOT_FOUND');
    const r = reason(b);
    const stamp = (action: string, detail?: string) => sb.history.unshift({ at: new Date().toISOString(), by: me().name, action, detail: detail ? `${detail}. ${r}` : r });
    if (p.action === 'extend-trial') {
      if (sb.status !== 'trial') fail(409, 'Only trials can be extended.', 'INVALID_STATE');
      const days = Number(b.days);
      sb.trialEndsAt = new Date(new Date(sb.trialEndsAt ?? Date.now()).getTime() + days * 86400000).toISOString();
      sb.currentPeriodEnd = sb.trialEndsAt;
      stamp('Trial extended', `${days} days`);
      log(`Extended trial by ${days} days`, p.id, r);
    } else if (p.action === 'cancel') {
      if (b.when === 'now') {
        sb.status = 'cancelled';
        sb.autoRenew = false;
        stamp('Cancelled now');
      } else {
        sb.autoRenew = false;
        sb.cancelAt = sb.currentPeriodEnd;
        stamp('Cancels at period end');
      }
      log(`Cancelled subscription (${b.when === 'now' ? 'now' : 'at period end'})`, p.id, r);
    } else if (p.action === 'reactivate') {
      sb.status = sb.status === 'cancelled' || sb.status === 'expired' ? 'active' : sb.status;
      sb.autoRenew = true;
      sb.cancelAt = undefined;
      stamp('Reactivated');
      log('Reactivated subscription', p.id, r);
    }
    return sb;
  }],
  ['GET', '/schools/:id/features', (p) => {
    need('schools.view');
    return featuresFor(school(p.id).id);
  }],
  ['PUT', '/schools/:id/features', (p, b) => {
    need('features.manage');
    const map = D.overrides.get(p.id) ?? new Map();
    for (const o of b.overrides as { key: FeatureKey; enabled: boolean | null; reason?: string; expiresAt?: string }[]) {
      if (o.enabled === null) {
        map.delete(o.key);
        log(`Removed override for ${o.key}`, p.id);
      } else {
        if (!o.reason?.trim()) fail(400, 'Give a reason for the override.', 'VALIDATION_ERROR');
        map.set(o.key, { enabled: o.enabled, reason: o.reason, expiresAt: o.expiresAt, by: me().name, at: new Date().toISOString() });
        log(`Turned ${o.enabled ? 'on' : 'off'} ${o.key} (override)`, p.id, o.reason);
      }
    }
    D.overrides.set(p.id, map);
    return featuresFor(p.id);
  }],

  // ---------------------------------------------------------------- billing
  ['GET', '/invoices', (_p, _b, q) => {
    need('billing.view');
    let list = [...D.invoices];
    if (q.get('status')) list = list.filter((i) => i.status === q.get('status'));
    if (q.get('schoolId')) list = list.filter((i) => i.schoolId === q.get('schoolId'));
    if (q.get('from')) list = list.filter((i) => (i.issueDate ?? new Date().toISOString()) >= q.get('from')!);
    if (q.get('to')) list = list.filter((i) => (i.issueDate ?? new Date().toISOString()).slice(0, 10) <= q.get('to')!);
    list.sort((a, b) => (b.issueDate ?? '9999').localeCompare(a.issueDate ?? '9999'));
    const all = D.invoices;
    return {
      ...paged(list.map(invoiceRow), q),
      totals: {
        outstanding: all.filter((i) => i.status === 'issued' || i.status === 'overdue').reduce((a, i) => a + i.balance, 0),
        overdue: all.filter((i) => i.status === 'overdue').reduce((a, i) => a + i.balance, 0),
      },
    };
  }],
  ['POST', '/invoices', (_p, b) => {
    need('billing.manage');
    school(b.schoolId);
    const sb = sub(b.schoolId)!;
    const pl = plan(sb.planId);
    const lines = b.fromSubscription
      ? [pl.pricingModel === 'per_student' ? { description: `${pl.name} plan, ${sb.seats} students`, quantity: sb.seats, unitPrice: Math.round(sb.price / sb.seats) } : { description: `${pl.name} plan (flat)`, quantity: 1, unitPrice: sb.price }]
      : [{ description: 'New item', quantity: 1, unitPrice: 0 }];
    const inv = D.newInvoice(b.schoolId, lines);
    D.invoices.push(inv);
    log('Created a draft invoice', b.schoolId);
    return inv;
  }],
  ['GET', '/invoices/:id', (p) => {
    need('billing.view');
    return invoice(p.id);
  }],
  ['PATCH', '/invoices/:id', (p, b) => {
    need('billing.manage');
    const inv = invoice(p.id);
    if (inv.status !== 'draft') fail(409, 'Only draft invoices can be edited.', 'INVOICE_NOT_DRAFT');
    if (b.lines) inv.lines = (b.lines as { description: string; quantity: number; unitPrice: number }[]).map((l, i) => ({ ...l, id: `ln-${i}-${Date.now()}`, amount: 0 }));
    if (b.notes !== undefined) inv.notes = b.notes;
    if (b.dueDate !== undefined) inv.dueDate = b.dueDate;
    return D.computeInvoice(inv);
  }],
  ['POST', '/invoices/:id/:action', (p, b) => {
    need('billing.manage');
    const inv = invoice(p.id);
    if (p.action === 'issue') {
      if (inv.status !== 'draft') fail(409, 'Only draft invoices can be issued.', 'INVOICE_NOT_DRAFT');
      if (inv.total <= 0) fail(400, 'An invoice must be more than ₹0.', 'VALIDATION_ERROR');
      inv.status = 'issued';
      inv.number = D.nextInvoiceNumber();
      inv.issueDate = new Date().toISOString();
      inv.dueDate = inv.dueDate ?? new Date(Date.now() + D.settings.paymentTermsDays * 86400000).toISOString();
      log(`Issued invoice ${inv.number}`, inv.schoolId);
    } else if (p.action === 'void') {
      if (inv.status === 'paid' || inv.status === 'void') fail(409, 'Paid or void invoices cannot be voided.', 'INVALID_STATE');
      inv.status = 'void';
      inv.voidReason = reason(b);
      log(`Voided invoice ${inv.number ?? '(draft)'}`, inv.schoolId, inv.voidReason);
    } else if (p.action === 'send') {
      if (inv.status === 'draft' || inv.status === 'void') fail(409, 'Issue the invoice before sending it.', 'INVALID_STATE');
      inv.sentAt = new Date().toISOString();
      log(`Emailed invoice ${inv.number}`, inv.schoolId);
    } else if (p.action === 'payments') {
      if (inv.status !== 'issued' && inv.status !== 'overdue') fail(409, 'Payments can only be recorded on issued or overdue invoices.', 'INVALID_STATE');
      const amount = Number(b.amount);
      if (!(amount > 0)) fail(400, 'Enter an amount above ₹0.', 'VALIDATION_ERROR');
      if (amount > inv.balance) fail(400, `That is more than the balance due (₹${(inv.balance / 100).toLocaleString('en-IN')}).`, 'VALIDATION_ERROR');
      inv.payments.push({ id: `pay-${Date.now()}`, amount, date: b.date, method: b.method, reference: b.reference, recordedBy: me().name });
      D.computeInvoice(inv);
      if (inv.balance === 0) {
        inv.status = 'paid';
        const sb = sub(inv.schoolId);
        if (sb && (sb.status === 'past_due' || sb.status === 'suspended')) {
          sb.status = 'active';
          const s = school(inv.schoolId);
          if (s.status === 'suspended') setInstitutionStatus(s, 'active');
        }
      }
      log(`Recorded payment ₹${(amount / 100).toLocaleString('en-IN')} (${String(b.method).replace('_', ' ')})`, inv.schoolId);
    } else fail(404, 'Not found.', 'NOT_FOUND');
    return D.computeInvoice(inv);
  }],
  ['GET', '/billing/summary', () => {
    need('billing.view');
    const m = mrr();
    const renew = (days: 30 | 60 | 90) => {
      const l = D.subscriptions.filter((s) => s.status === 'active' && within(s.currentPeriodEnd, days));
      return { days, count: l.length, amount: l.reduce((a, s) => a + s.price, 0) };
    };
    return {
      mrr: m,
      arr: m * 12,
      outstanding: D.invoices.filter((i) => i.status === 'issued' || i.status === 'overdue').reduce((a, i) => a + i.balance, 0),
      overdue: D.invoices.filter((i) => i.status === 'overdue').reduce((a, i) => a + i.balance, 0),
      revenueByMonth: revenueByMonth(),
      renewals: [renew(30), renew(60), renew(90)],
      upcomingRenewals: D.subscriptions
        .filter((s) => s.status === 'active' && within(s.currentPeriodEnd, 90))
        .sort((a, b) => a.currentPeriodEnd.localeCompare(b.currentPeriodEnd))
        .map((s) => ({ schoolId: s.schoolId, schoolName: school(s.schoolId).name, renewsOn: s.currentPeriodEnd, amount: s.price })),
    };
  }],

  // ---------------------------------------------------------------- data requests
  ['GET', '/data-requests', (_p, _b, q) => {
    need('data.view');
    const st = q.get('status');
    return paged(st ? D.dataRequests.filter((r) => r.status === st) : D.dataRequests, q);
  }],
  ['POST', '/data-requests/:id/:action', (p, b) => {
    need('data.manage');
    const r = D.dataRequests.find((x) => x.id === p.id) ?? fail(404, 'Request not found.', 'NOT_FOUND');
    if (r.type === 'deletion') need('data.delete');
    if (p.action === 'start') {
      if (r.status !== 'open') fail(409, 'Only open requests can be started.', 'INVALID_STATE');
      r.status = 'in_progress';
      r.assignee = me().name;
      log(`Started ${r.type} request`, r.schoolId);
    } else if (p.action === 'complete') {
      if (r.status !== 'in_progress') fail(409, 'Start the request first.', 'INVALID_STATE');
      if (r.type === 'deletion') {
        if (r.hasUnpaidInvoice && !b.confirmUnpaid) fail(409, 'This school has an unpaid invoice. Confirm to schedule the deletion anyway.', 'UNPAID_INVOICE');
        r.status = 'scheduled';
        r.deleteAfter = new Date(Date.now() + 30 * 86400000).toISOString();
      } else {
        r.status = 'completed';
        r.downloadExpiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
      }
      log(r.type === 'deletion' ? 'Scheduled data deletion (30-day grace period)' : 'Completed data export', r.schoolId);
    } else if (p.action === 'reject') {
      r.status = 'rejected';
      r.rejectReason = reason(b);
      log(`Rejected ${r.type} request`, r.schoolId, r.rejectReason);
    }
    return r;
  }],

  // ---------------------------------------------------------------- announcements
  ['GET', '/announcements', () => {
    need('announcements.view');
    return D.announcements;
  }],
  ['POST', '/announcements', (_p, b) => {
    need('announcements.manage');
    const body = b as AnnouncementInput;
    const start = new Date(body.startsAt).getTime();
    const a = { ...body, id: `an-${Date.now()}`, status: start <= Date.now() ? 'live' as const : 'scheduled' as const, createdBy: me().name, reach: body.audience.type === 'all' ? D.schools.filter((s) => s.status === 'active').length : body.audience.type === 'schools' ? body.audience.ids.length : D.subscriptions.filter((s) => body.audience.ids.includes(s.planId)).length };
    D.announcements.unshift(a);
    log(`Created announcement "${a.title}"`);
    return a;
  }],
  ['PATCH', '/announcements/:id', (p, b) => {
    need('announcements.manage');
    const a = D.announcements.find((x) => x.id === p.id) ?? fail(404, 'Announcement not found.', 'NOT_FOUND');
    if (b.end) {
      a.status = 'ended';
      a.endsAt = new Date().toISOString();
      log(`Ended announcement "${a.title}"`);
    } else {
      Object.assign(a, b);
      a.status = new Date(a.endsAt).getTime() < Date.now() ? 'ended' : new Date(a.startsAt).getTime() <= Date.now() ? 'live' : 'scheduled';
      log(`Edited announcement "${a.title}"`);
    }
    return a;
  }],

  // ---------------------------------------------------------------- health
  ['GET', '/health', () => {
    need('health.view');
    const jitter = () => Math.round(Math.random() * 40);
    const fails = D.schools.map((s) => ({ s, f: D.usageFor(s.id).at(-1)!.syncFailures })).filter((x) => x.f > 0);
    return {
      checkedAt: new Date().toISOString(),
      services: [
        { key: 'heykoala', name: 'Hey Koala (voice calls)', status: 'ok', latencyMs: 180 + jitter(), errorRate: 0.4 },
        { key: 'bedrock', name: 'AWS Bedrock (summaries)', status: 'degraded', latencyMs: 2400 + jitter() * 10, errorRate: 3.1, detail: 'Slower than usual in ap-south-1. Summaries are queued and retried.' },
        { key: 'queue', name: 'Job queue', status: 'ok', latencyMs: 4 },
        { key: 'storage', name: 'File storage', status: 'ok', latencyMs: 35 + jitter() },
      ],
      queue: { waiting: 3 + Math.round(Math.random() * 4), running: 2, failed24h: 1 },
      storage: { usedGb: 182.4, totalGb: 1000 },
      errors: { lastHour: 2, last24h: 37, byHour: Array.from({ length: 24 }, (_, i) => ({ hour: `${String((new Date().getUTCHours() + 6 + i) % 24).padStart(2, '0')}:00`, count: [0, 1, 0, 0, 2, 1, 0, 0, 3, 5, 2, 1, 0, 1, 4, 2, 1, 0, 2, 3, 1, 0, 2, 2][i] })) },
      syncFailures: fails.map(({ s, f }) => ({ schoolId: s.id, schoolName: s.name, count: f, lastError: s.id === 'sc-166' ? 'Field "class_section" not found in the school system response' : 'Timed out after 30 s' })),
    };
  }],

  // ---------------------------------------------------------------- team, settings, audit
  ['GET', '/team', () => {
    need('team.manage');
    return D.team.map(({ failed: _f, lockedUntil: _l, needsEnrolment: _n, ...m }) => m);
  }],
  ['POST', '/team', (_p, b) => {
    need('team.manage');
    if (D.team.some((m) => m.email.toLowerCase() === String(b.email).toLowerCase())) fail(409, 'Someone on the team already uses this email.', 'DUPLICATE_EMAIL');
    const m: D.MockMember = { id: `pu-${Date.now()}`, name: b.name, email: b.email, role: b.role, status: 'invited', mfaEnabled: false, invitedBy: me().name, createdAt: new Date().toISOString(), failed: 0 };
    D.team.push(m);
    D.invites.set(`inv-${m.id}`, { memberId: m.id, expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() });
    log(`Invited ${m.name} as ${m.role}`);
    return m;
  }],
  ['PATCH', '/team/:id', (p, b) => {
    need('team.manage');
    const m = D.team.find((x) => x.id === p.id) ?? fail(404, 'Not found.', 'NOT_FOUND');
    const owners = D.team.filter((x) => x.role === 'owner' && x.status === 'active');
    if (m.role === 'owner' && b.role !== 'owner' && owners.length <= 1) fail(409, "You can't remove the last owner. Make someone else an owner first.", 'LAST_OWNER');
    const old = m.role;
    m.role = b.role as CompanyRole;
    log(`Changed ${m.name}'s role: ${old} → ${m.role}`);
    return m;
  }],
  ['POST', '/team/:id/:action', (p) => {
    need('team.manage');
    const m = D.team.find((x) => x.id === p.id) ?? fail(404, 'Not found.', 'NOT_FOUND');
    const owners = D.team.filter((x) => x.role === 'owner' && x.status === 'active');
    if (p.action === 'disable') {
      if (m.role === 'owner' && owners.length <= 1) fail(409, "You can't disable the last owner.", 'LAST_OWNER');
      if (m.id === me().id) fail(409, "You can't disable yourself.", 'INVALID_STATE');
      m.status = 'disabled';
      log(`Disabled ${m.name}`);
    } else if (p.action === 'enable') {
      m.status = 'active';
      log(`Enabled ${m.name}`);
    } else if (p.action === 'reset-mfa') {
      m.mfaEnabled = false;
      m.needsEnrolment = true;
      log(`Reset ${m.name}'s authenticator app`);
    }
    return m;
  }],
  ['GET', '/settings', () => {
    need('settings.manage');
    return D.settings;
  }],
  ['PUT', '/settings', (_p, b) => {
    need('settings.manage');
    Object.assign(D.settings, b, { consentVersions: D.settings.consentVersions });
    log('Changed company settings');
    return D.settings;
  }],
  ['GET', '/audit', (_p, _b, q) => {
    need('audit.view');
    let list = D.audit;
    const actor = q.get('actor');
    const action = (q.get('action') ?? '').toLowerCase();
    if (actor) list = list.filter((a) => a.actorName === actor);
    if (q.get('schoolId')) list = list.filter((a) => a.schoolId === q.get('schoolId'));
    if (action) list = list.filter((a) => a.action.toLowerCase().includes(action));
    if (q.get('from')) list = list.filter((a) => a.at.slice(0, 10) >= q.get('from')!);
    if (q.get('to')) list = list.filter((a) => a.at.slice(0, 10) <= q.get('to')!);
    return paged(list, q);
  }],
];

function rnd4() {
  return Math.random().toString(36).slice(2, 6).padEnd(4, '7');
}

const compiled = routes.map(([method, pattern, handler, open]) => {
  const names: string[] = [];
  const re = new RegExp(`^${pattern.replace(/:[a-zA-Z]+/g, (m) => (names.push(m.slice(1)), '([^/]+)'))}$`);
  return { method, re, names, handler, open: !!open };
})
  // Fixed paths win over parameters: /schools/next-code before /schools/:id, /support-sessions before /:action.
  .sort((a, b) => a.names.length - b.names.length);

export async function mockRequest<T>(method: string, path: string, body: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 180 + Math.random() * 220));
  const [pathname, search = ''] = path.split('?');
  const query = new URLSearchParams(search);
  current = sessionUser();
  for (const r of compiled) {
    if (r.method !== method) continue;
    const m = pathname.match(r.re);
    if (!m) continue;
    // Like the real backend: signed out → 404 for everything except the sign-in routes.
    if (!r.open && !current) fail(404, 'Not found.', 'NOT_FOUND');
    const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    const out = r.handler(params, (body ?? {}) as Body, query);
    return structuredClone(out) as T;
  }
  fail(404, 'Not found.', 'NOT_FOUND');
}

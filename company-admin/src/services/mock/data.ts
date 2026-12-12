/**
 * Fictional demo data for mock mode (VITE_USE_MOCK=true). Every name, email, GSTIN and number here is
 * made up. Times are relative to "now" so trials, renewals and overdue dates always look current.
 */
import type {
  ActivityEntry, Announcement, AuditEntry, Board, CompanyRole, CompanySettings, DataRequest, FeatureKey, Invoice, InvoiceLine, Payment,
  Plan, SchoolNote, SchoolStaff, SchoolStatus, Subscription, SubscriptionStatus, SupportSession, TeamMember, UsageMonth,
} from '@/types';

const DAY = 86_400_000;
export const now = () => Date.now();
export const iso = (offsetDays = 0, hour?: number) => {
  const d = new Date(now() + offsetDays * DAY);
  if (hour != null) d.setUTCHours(hour - 5, 30, 0, 0); // hour in IST
  return d.toISOString();
};

// Small deterministic random so the data looks the same on every load.
let seed = 20261212;
export function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
const between = (lo: number, hi: number) => Math.round(lo + rand() * (hi - lo));

// ------------------------------------------------------------------ company team

export interface MockMember extends TeamMember {
  /** Demo accounts accept any password; this one must enrol an authenticator on first sign-in. */
  needsEnrolment?: boolean;
  failed: number;
  lockedUntil?: number;
}

export const team: MockMember[] = [
  { id: 'pu-1', name: 'Anika Rao', email: 'owner@raahi.example', role: 'owner', status: 'active', mfaEnabled: true, lastActiveAt: iso(0), createdAt: iso(-400), failed: 0 },
  { id: 'pu-2', name: 'Rohan Mehta', email: 'admin@raahi.example', role: 'admin', status: 'active', mfaEnabled: true, lastActiveAt: iso(-0.1), invitedBy: 'Anika Rao', createdAt: iso(-320), failed: 0 },
  { id: 'pu-3', name: 'Priya Iyer', email: 'finance@raahi.example', role: 'finance', status: 'active', mfaEnabled: true, lastActiveAt: iso(-1), invitedBy: 'Anika Rao', createdAt: iso(-300), failed: 0 },
  { id: 'pu-4', name: 'Kabir Singh', email: 'support@raahi.example', role: 'support', status: 'active', mfaEnabled: true, lastActiveAt: iso(-0.05), invitedBy: 'Rohan Mehta', createdAt: iso(-200), failed: 0 },
  { id: 'pu-5', name: 'Neha Joshi', email: 'viewer@raahi.example', role: 'viewer', status: 'active', mfaEnabled: false, needsEnrolment: true, invitedBy: 'Anika Rao', createdAt: iso(-3), failed: 0 },
  { id: 'pu-6', name: 'Arjun Nair', email: 'arjun@raahi.example', role: 'support', status: 'invited', mfaEnabled: false, invitedBy: 'Anika Rao', createdAt: iso(-1), failed: 0 },
];

/** Open invites: token → member id. /invite/demo-invite works in mock mode. */
export const invites = new Map<string, { memberId: string; expiresAt: string }>([['demo-invite', { memberId: 'pu-6', expiresAt: iso(6) }]]);

// ------------------------------------------------------------------ plans

const ALL: FeatureKey[] = ['voice_calls', 'phone_calls', 'integrations', 'report_card_reading', 'whatsapp', 'sms', 'assessments', 'analytics'];

export const plans: Omit<Plan, 'schoolCount'>[] = [
  { id: 'pl-trial', name: 'Trial', code: 'TRIAL', description: 'Free for 30 days. Voice counselling and assessments for up to 100 students.', price: 0, period: 'monthly', pricingModel: 'flat', includedSeats: 100, limits: { voiceMinutes: 300, staffAccounts: 10, storageGb: 5 }, features: ['voice_calls', 'assessments'], status: 'active', isTrial: true },
  { id: 'pl-starter', name: 'Starter', code: 'STARTER', description: 'Voice counselling, assessments and SMS for smaller schools.', price: 60000, period: 'yearly', pricingModel: 'per_student', includedSeats: 250, limits: { voiceMinutes: 2500, staffAccounts: 25, storageGb: 25 }, features: ['voice_calls', 'assessments', 'sms'], status: 'active', isTrial: false },
  { id: 'pl-school', name: 'School', code: 'SCHOOL', description: 'Everything most schools need, including integrations and analytics.', price: 90000, period: 'yearly', pricingModel: 'per_student', includedSeats: 500, limits: { voiceMinutes: 6000, staffAccounts: 60, storageGb: 100 }, features: ['voice_calls', 'phone_calls', 'integrations', 'sms', 'assessments', 'analytics'], status: 'active', isTrial: false },
  { id: 'pl-plus', name: 'School Plus', code: 'PLUS', description: 'All features, report-card reading and WhatsApp, with higher limits.', price: 140000, period: 'yearly', pricingModel: 'per_student', includedSeats: 1000, limits: { voiceMinutes: 15000, staffAccounts: 150, storageGb: 250 }, features: ALL, status: 'active', isTrial: false },
  { id: 'pl-pilot', name: 'Pilot 2025', code: 'PILOT25', description: 'The 2025 pilot price. No longer offered; existing schools keep it until renewal.', price: 4500000, period: 'yearly', pricingModel: 'flat', includedSeats: 300, limits: { voiceMinutes: 3000, staffAccounts: 30, storageGb: 50 }, features: ['voice_calls', 'assessments', 'sms', 'analytics'], status: 'inactive', isTrial: false },
];

// ------------------------------------------------------------------ schools

export interface MockSchool {
  id: string;
  name: string;
  code: string;
  board: Board;
  address: string;
  city: string;
  state: string;
  academicYear: string;
  grades: number[];
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingName: string;
  gstin?: string;
  status: SchoolStatus;
  students: number;
  lastActiveAt?: string;
  hasDemoData: boolean;
  createdAt: string;
  offboarding?: { requestedAt: string; deleteAfter: string; exportFirst: boolean; reason: string };
}

const g = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
type Seed = [id: string, name: string, code: string, board: Board, city: string, state: string, status: SchoolStatus, students: number, plan: string, seats: number, sub: SubscriptionStatus, periodEndDays: number, trialDays?: number];
const SEEDS: Seed[] = [
  ['sc-123', 'Nexus International School', '123', 'CBSE', 'Bengaluru', 'Karnataka', 'active', 418, 'pl-plus', 500, 'active', 142],
  ['sc-204', 'Green Valley High School', '204', 'State', 'Mysuru', 'Karnataka', 'active', 312, 'pl-school', 350, 'past_due', -4],
  ['sc-311', 'Sunrise Public School', '311', 'ICSE', 'Pune', 'Maharashtra', 'pending_approval', 0, 'pl-trial', 100, 'trial', 5, 5],
  ['sc-128', 'Lakeview Academy', '128', 'CBSE', 'Hyderabad', 'Telangana', 'active', 486, 'pl-school', 500, 'active', 21],
  ['sc-142', 'St. Agnes Convent School', '142', 'ICSE', 'Kochi', 'Kerala', 'active', 231, 'pl-starter', 250, 'active', 77],
  ['sc-157', 'Yamuna Heritage School', '157', 'CBSE', 'New Delhi', 'Delhi', 'active', 902, 'pl-plus', 1000, 'active', 49],
  ['sc-166', 'Riverside International', '166', 'IB', 'Chennai', 'Tamil Nadu', 'active', 640, 'pl-plus', 700, 'active', 203],
  ['sc-171', 'Shanti Niketan Vidyalaya', '171', 'State', 'Jaipur', 'Rajasthan', 'active', 288, 'pl-pilot', 300, 'active', 58],
  ['sc-183', 'Bluebells Senior Secondary', '183', 'CBSE', 'Lucknow', 'Uttar Pradesh', 'active', 87, 'pl-trial', 100, 'trial', 3, 3],
  ['sc-192', 'Horizon Global School', '192', 'IGCSE', 'Ahmedabad', 'Gujarat', 'suspended', 344, 'pl-school', 400, 'suspended', -15],
  ['sc-215', 'Cedar Grove School', '215', 'CBSE', 'Mangaluru', 'Karnataka', 'offboarding', 156, 'pl-starter', 200, 'cancelled', -2],
  ['sc-226', 'Pinewood Public School', '226', 'CBSE', 'Bhopal', 'Madhya Pradesh', 'pending_approval', 0, 'pl-trial', 100, 'trial', 29, 29],
];

const FIRST = ['Lakshmi', 'Suresh', 'Fatima', 'Joseph', 'Meenakshi', 'Harpreet', 'Arvind', 'Shalini', 'Imran', 'Deepa', 'Vikram', 'Anjali'];
const LAST = ['Menon', 'Reddy', 'Khan', 'Thomas', 'Pillai', 'Kaur', 'Verma', 'Gupta', 'Shaikh', 'Das', 'Rathore', 'Bose'];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '');

export const schools: MockSchool[] = SEEDS.map(([id, name, code, board, city, state, status, students], i) => ({
  id,
  name,
  code,
  board,
  address: `${between(2, 140)}, ${pick(['MG Road', 'Station Road', 'Lake View Road', 'Ring Road', 'Temple Street', 'College Road'])}`,
  city,
  state,
  academicYear: '2026-27',
  grades: board === 'IB' || board === 'IGCSE' ? g(6, 12) : g(8, 12),
  contactName: `${FIRST[i]} ${LAST[i]}`,
  contactEmail: `principal@${slug(name).slice(0, 14)}.example`,
  contactPhone: `+91 9${String(between(100000000, 999999999))}`,
  billingName: `${name} Trust`,
  gstin: i % 3 === 0 ? `${['29', '27', '36', '32', '07', '33'][i % 6]}AAATS${String(1000 + i)}K1Z${i % 9}` : undefined,
  status,
  students,
  lastActiveAt: status === 'pending_approval' ? undefined : iso(-between(0, 6) - (status === 'suspended' ? 15 : 0)),
  hasDemoData: id === 'sc-123',
  createdAt: iso(-between(30, 500)),
  offboarding: status === 'offboarding' ? { requestedAt: iso(-2), deleteAfter: iso(28), exportFirst: true, reason: 'School moved to another provider at the end of the term.' } : undefined,
}));

// ------------------------------------------------------------------ subscriptions

export const subscriptions: Subscription[] = SEEDS.map(([id, , , , , , , , planId, seats, status, periodEndDays, trialDays], i) => {
  const plan = plans.find((p) => p.id === planId)!;
  const list = plan.pricingModel === 'per_student' ? plan.price * seats : plan.price;
  const discounted = id === 'sc-157' ? Math.round(list * 0.9) : list;
  const startedAt = iso(periodEndDays - (plan.period === 'yearly' ? 365 : 30));
  return {
    id: `sub-${id}`,
    schoolId: id,
    planId,
    planName: plan.name,
    seats,
    price: discounted,
    listPrice: list,
    discountReason: id === 'sc-157' ? '10% multi-year discount agreed with the trust' : undefined,
    period: plan.period,
    startedAt,
    currentPeriodEnd: iso(periodEndDays),
    trialEndsAt: trialDays != null ? iso(trialDays) : undefined,
    status,
    autoRenew: status === 'active' || status === 'trial',
    history: [
      { at: startedAt, by: i % 2 ? 'Anika Rao' : 'Rohan Mehta', action: 'Plan assigned', detail: `${plan.name}, ${seats} seats` },
      ...(id === 'sc-128' ? [{ at: iso(-60), by: 'Priya Iyer', action: 'Seats changed', detail: '450 → 500, effective now' }] : []),
      ...(status === 'past_due' ? [{ at: iso(-4), by: 'System', action: 'Marked past due', detail: 'Period ended without payment. 7-day grace period.' }] : []),
      ...(status === 'suspended' ? [{ at: iso(-8), by: 'System', action: 'Suspended', detail: 'Payment overdue' }] : []),
      ...(status === 'cancelled' ? [{ at: iso(-2), by: 'Rohan Mehta', action: 'Cancelled', detail: 'Ends now. School is offboarding.' }] : []),
    ].sort((a, b) => b.at.localeCompare(a.at)),
  };
});

/** Per-school feature overrides. */
export const overrides = new Map<string, Map<FeatureKey, { enabled: boolean; reason: string; expiresAt?: string; by: string; at: string }>>([
  ['sc-128', new Map([['report_card_reading', { enabled: true, reason: 'Trial of report-card reading before they upgrade', expiresAt: iso(25), by: 'Rohan Mehta', at: iso(-5) }]])],
  ['sc-142', new Map([['whatsapp', { enabled: true, reason: 'Parents prefer WhatsApp; agreed in the renewal call', by: 'Anika Rao', at: iso(-40) }]])],
]);

// ------------------------------------------------------------------ school staff, notes, activity, usage

export const staff = new Map<string, SchoolStaff[]>();
for (const s of schools) {
  const list: SchoolStaff[] = [
    { id: `${s.id}-st-1`, name: s.contactName, email: s.contactEmail.replace('principal@', 'admin@'), role: 'institution_admin', status: s.status === 'pending_approval' ? 'invited' : 'active', lastActiveAt: s.lastActiveAt },
  ];
  if (s.status !== 'pending_approval') {
    const n = Math.max(2, Math.round(s.students / 60));
    for (let i = 0; i < n; i++) {
      const name = `${pick(FIRST)} ${pick(LAST)}`;
      list.push({ id: `${s.id}-st-${i + 2}`, name, email: `${slug(name)}${i}@${slug(s.name).slice(0, 14)}.example`, role: i === 0 ? 'counsellor' : 'instructor', status: i === n - 1 ? 'invited' : i === 2 ? 'disabled' : 'active', lastActiveAt: i === n - 1 ? undefined : iso(-between(0, 20)) });
    }
  }
  staff.set(s.id, list);
}

export const notes = new Map<string, SchoolNote[]>([
  ['sc-204', [{ id: 'n-1', text: 'Accounts team says the cheque is with the trustee for signing. Follow up on Monday.', by: 'Priya Iyer', at: iso(-2) }]],
  ['sc-166', [{ id: 'n-2', text: 'Their SIS changed field names in November, which is causing the sync failures. IT contact: the deputy principal.', by: 'Kabir Singh', at: iso(-1) }]],
  ['sc-123', [{ id: 'n-3', text: 'Reference customer. Happy to take calls from prospective schools in Karnataka.', by: 'Anika Rao', at: iso(-90) }]],
]);

const ACTIONS = ['Signed in', 'Uploaded 42 students', 'Synced with school system', 'Published report cards for 10-A', 'Sent consent reminders', 'Changed class teacher for 9-B', 'Approved marks for Half-Yearly', 'Added a teacher'];
export function activityFor(schoolId: string): ActivityEntry[] {
  const s = schools.find((x) => x.id === schoolId);
  if (!s || s.status === 'pending_approval') return [{ id: `${schoolId}-a0`, at: s?.createdAt ?? iso(-1), actor: 'Raahi', action: 'School created', detail: 'Invite sent to the school admin' }];
  const people = (staff.get(schoolId) ?? []).filter((x) => x.status === 'active').map((x) => x.name);
  return Array.from({ length: 18 }, (_, i) => ({ id: `${schoolId}-a${i}`, at: iso(-i * 0.7 - 0.1), actor: people[i % people.length] ?? 'School admin', action: ACTIONS[(i + Number(s.code)) % ACTIONS.length] }));
}

export function usageFor(schoolId: string): UsageMonth[] {
  const s = schools.find((x) => x.id === schoolId)!;
  const out: UsageMonth[] = [];
  const d = new Date(now());
  for (let i = 5; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    const f = s.students ? 0.6 + (5 - i) * 0.08 : 0;
    const students = Math.round(s.students * Math.min(1, f + 0.1));
    out.push({
      month: `${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, '0')}`,
      students,
      staff: (staff.get(schoolId) ?? []).length,
      voiceMinutes: Math.round(students * (i === 0 ? 4.2 : 6.5) * f),
      calls: Math.round(students * 0.9 * f),
      phoneCalls: Math.round(students * 0.12 * f),
      messages: Math.round(students * 2.4 * f),
      storageGb: Math.round(students * 0.04 * (6 - i) * 10) / 10,
      syncs: s.id === 'sc-142' ? 0 : 30,
      syncFailures: s.id === 'sc-166' ? (i === 0 ? 6 : 1) : s.id === 'sc-128' && i === 0 ? 2 : 0,
    });
  }
  return out;
}

// ------------------------------------------------------------------ invoices

export const COMPANY_STATE = 'Karnataka';
let invoiceSeq = 0;
export function nextInvoiceNumber() {
  invoiceSeq += 1;
  return `RH/2026-27/${String(invoiceSeq).padStart(4, '0')}`;
}

export function computeInvoice(inv: Invoice) {
  inv.lines = inv.lines.map((l) => ({ ...l, amount: Math.round(l.quantity * l.unitPrice) }));
  inv.subtotal = inv.lines.reduce((a, l) => a + l.amount, 0);
  const tax = Math.round(inv.subtotal * 0.18);
  inv.cgst = inv.intraState ? Math.round(tax / 2) : 0;
  inv.sgst = inv.intraState ? tax - Math.round(tax / 2) : 0;
  inv.igst = inv.intraState ? 0 : tax;
  inv.total = inv.subtotal + tax;
  inv.paid = inv.payments.reduce((a, p) => a + p.amount, 0);
  inv.balance = inv.status === 'void' ? 0 : inv.total - inv.paid;
  return inv;
}

export function newInvoice(schoolId: string, lines: Omit<InvoiceLine, 'id' | 'amount'>[], extra: Partial<Invoice> = {}): Invoice {
  const s = schools.find((x) => x.id === schoolId)!;
  const inv: Invoice = {
    id: `inv-${Math.random().toString(36).slice(2, 9)}`,
    schoolId,
    schoolName: s.name,
    status: 'draft',
    seller: { legalName: 'Raahi Learning Private Limited', address: '4th Floor, 12 Residency Road, Bengaluru 560025, Karnataka', gstin: '29AAACR0000A1Z5', state: COMPANY_STATE },
    billingName: s.billingName,
    billingAddress: `${s.address}, ${s.city}, ${s.state}`,
    gstin: s.gstin,
    placeOfSupply: s.state,
    sacCode: '999293',
    intraState: s.state === COMPANY_STATE,
    lines: lines.map((l, i) => ({ ...l, id: `ln-${i}-${Math.random().toString(36).slice(2, 6)}`, amount: 0 })),
    subtotal: 0, cgst: 0, sgst: 0, igst: 0, total: 0, paid: 0, balance: 0,
    payments: [],
    ...extra,
  };
  return computeInvoice(inv);
}

function subLine(schoolId: string) {
  const sub = subscriptions.find((x) => x.schoolId === schoolId)!;
  const plan = plans.find((p) => p.id === sub.planId)!;
  return plan.pricingModel === 'per_student'
    ? { description: `${plan.name} plan, ${sub.seats} students, 2026-27`, quantity: sub.seats, unitPrice: Math.round(sub.price / sub.seats) }
    : { description: `${plan.name} plan, 2026-27 (flat)`, quantity: 1, unitPrice: sub.price };
}

const pay = (amount: number, daysAgo: number, method: Payment['method'], reference: string): Payment => ({ id: `pay-${Math.random().toString(36).slice(2, 8)}`, amount, date: iso(-daysAgo), method, reference, recordedBy: 'Priya Iyer' });

function issued(schoolId: string, issuedDaysAgo: number, status: Invoice['status'], payments: (inv: Invoice) => Payment[] = () => [], extraLines: Omit<InvoiceLine, 'id' | 'amount'>[] = []) {
  const inv = newInvoice(schoolId, [subLine(schoolId), ...extraLines], { status, number: nextInvoiceNumber(), issueDate: iso(-issuedDaysAgo), dueDate: iso(-issuedDaysAgo + 30), sentAt: iso(-issuedDaysAgo) });
  inv.payments = payments(inv);
  return computeInvoice(inv);
}

export const invoices: Invoice[] = [
  issued('sc-123', 220, 'paid', (i) => [pay(i.total, 200, 'bank_transfer', 'NEFT N2641187')]),
  issued('sc-166', 160, 'paid', (i) => [pay(Math.round(i.total / 2), 150, 'bank_transfer', 'RTGS 88213'), pay(i.total - Math.round(i.total / 2), 120, 'bank_transfer', 'RTGS 90142')]),
  issued('sc-157', 310, 'paid', (i) => [pay(i.total, 290, 'cheque', 'Cheque 004512')]),
  issued('sc-142', 290, 'paid', (i) => [pay(i.total, 280, 'upi', 'UPI 6123-0091')]),
  issued('sc-171', 300, 'paid', (i) => [pay(i.total, 299, 'bank_transfer', 'NEFT N1120944')]),
  issued('sc-204', 40, 'overdue', (i) => [pay(Math.round(i.total * 0.3), 20, 'cheque', 'Cheque 118220')]),
  issued('sc-192', 60, 'overdue'),
  issued('sc-128', 12, 'issued', () => [], [{ description: 'Seat adjustment: 50 students, 60 days remaining', quantity: 1, unitPrice: Math.round(90000 * 50 * (60 / 365)) }]),
  issued('sc-215', 100, 'void'),
  issued('sc-215', 99, 'paid', (i) => [pay(i.total, 70, 'bank_transfer', 'NEFT N2210331')]),
];
invoices[8].voidReason = 'Wrong seat count; reissued as the next invoice.';
invoices[8].balance = 0;
invoices.push(newInvoice('sc-157', [subLine('sc-157'), { description: 'Discount: 10% multi-year agreement', quantity: 1, unitPrice: -Math.round(subLine('sc-157').unitPrice * subLine('sc-157').quantity * 0.1) }], { notes: 'Renewal for 2027-28. Check the discount line with the trust before issuing.' }));
invoices.push(newInvoice('sc-128', [{ description: 'Teacher training workshop (on site, 1 day)', quantity: 1, unitPrice: 2500000 }]));

// ------------------------------------------------------------------ support, data requests, announcements

export const supportSessions: SupportSession[] = [
  { id: 'ss-1', schoolId: 'sc-166', schoolName: 'Riverside International', staffName: 'Kabir Singh', reason: 'Checking why marks sync fails for Grade 11', startedAt: iso(-0.01), endsAt: new Date(now() + 35 * 60000).toISOString() },
];

export const dataRequests: DataRequest[] = [
  { id: 'dr-1', schoolId: 'sc-128', schoolName: 'Lakeview Academy', type: 'export', status: 'open', requestedAt: iso(-1), requestedBy: 'Joseph Thomas' },
  { id: 'dr-2', schoolId: 'sc-215', schoolName: 'Cedar Grove School', type: 'export', status: 'completed', requestedAt: iso(-3), requestedBy: 'Shalini Gupta', assignee: 'Rohan Mehta', downloadExpiresAt: iso(5) },
  { id: 'dr-3', schoolId: 'sc-215', schoolName: 'Cedar Grove School', type: 'deletion', status: 'in_progress', requestedAt: iso(-2), requestedBy: 'Shalini Gupta', assignee: 'Anika Rao' },
  { id: 'dr-4', schoolId: 'sc-192', schoolName: 'Horizon Global School', type: 'deletion', status: 'open', requestedAt: iso(-4), requestedBy: 'Imran Shaikh', hasUnpaidInvoice: true },
  { id: 'dr-5', schoolId: 'sc-123', schoolName: 'Nexus International School', type: 'export', status: 'rejected', requestedAt: iso(-30), requestedBy: 'Meera Nair', assignee: 'Rohan Mehta', rejectReason: 'Duplicate of an export completed the same day.' },
];

export const announcements: Announcement[] = [
  { id: 'an-1', title: 'Planned maintenance on Sunday', message: 'Raahi will be unavailable on Sunday from 02:00 to 04:00 IST while we upgrade our servers. Voice calls will not work during this time.', audience: { type: 'all', ids: [] }, channels: ['banner', 'notification'], level: 'maintenance', startsAt: iso(-1), endsAt: iso(3), status: 'live', createdBy: 'Rohan Mehta', reach: 10 },
  { id: 'an-2', title: 'Report-card reading is here', message: 'School Plus schools can now upload scanned report cards and Raahi reads the marks for you. Find it under Report cards → Import.', audience: { type: 'plans', ids: ['pl-plus'] }, channels: ['notification'], level: 'info', startsAt: iso(4), endsAt: iso(18), status: 'scheduled', createdBy: 'Anika Rao', reach: 3 },
  { id: 'an-3', title: 'Board exam season tips', message: 'Counselling minutes do not count towards your limit between 1 and 15 March.', audience: { type: 'all', ids: [] }, channels: ['banner'], level: 'info', startsAt: iso(-40), endsAt: iso(-25), status: 'ended', createdBy: 'Rohan Mehta', reach: 10 },
];

// ------------------------------------------------------------------ settings and audit

export const settings: CompanySettings = {
  legalName: 'Raahi Learning Private Limited',
  address: '4th Floor, 12 Residency Road, Bengaluru 560025, Karnataka',
  gstin: '29AAACR0000A1Z5',
  state: COMPANY_STATE,
  sacCode: '999293',
  invoicePrefix: 'RH',
  paymentTermsDays: 30,
  defaultTrialDays: 30,
  supportEmail: 'support@raahi.example',
  supportPhone: '+91 80 0000 0000',
  consentVersions: [
    { version: '2026.2', publishedAt: iso(-60), current: true },
    { version: '2026.1', publishedAt: iso(-240), current: false },
  ],
};

const AUDIT_SEED: [string, CompanyRole | 'system', string, string?, string?][] = [
  ['Kabir Singh', 'support', 'Started a support session (35 min)', 'sc-166', 'Checking why marks sync fails for Grade 11'],
  ['Anika Rao', 'owner', 'Invited Arjun Nair as Support'],
  ['Rohan Mehta', 'admin', 'Created school', 'sc-226'],
  ['System', 'system', 'Marked invoice overdue', 'sc-204'],
  ['Rohan Mehta', 'admin', 'Started offboarding', 'sc-215', 'School moved to another provider at the end of the term.'],
  ['Priya Iyer', 'finance', 'Recorded payment ₹1,13,400 (cheque)', 'sc-204'],
  ['System', 'system', 'Suspended school: payment overdue', 'sc-192', 'Payment overdue'],
  ['Rohan Mehta', 'admin', 'Turned on report-card reading (override, 30 days)', 'sc-128', 'Trial of report-card reading before they upgrade'],
  ['Anika Rao', 'owner', 'Deactivated plan Pilot 2025'],
  ['Neha Joshi', 'viewer', 'Accepted invite'],
  ['Priya Iyer', 'finance', 'Issued invoice RH/2026-27/0008', 'sc-128'],
  ['Rohan Mehta', 'admin', 'Created school', 'sc-311'],
  ['Kabir Singh', 'support', 'Resent invite to the school admin', 'sc-311'],
  ['Anika Rao', 'owner', 'Changed settings: payment terms 15 → 30 days'],
];
export const audit: AuditEntry[] = AUDIT_SEED.map(([actorName, actorRole, action, schoolId, reason], i) => ({
  id: `au-${i}`,
  at: iso(-i * 0.45 - 0.02),
  actorName,
  actorRole,
  action,
  schoolId,
  schoolName: schoolId ? schools.find((s) => s.id === schoolId)?.name : undefined,
  reason,
  ip: actorRole === 'system' ? undefined : `10.0.${between(0, 9)}.${between(2, 250)}`,
}));
for (let i = 0; i < 40; i++) {
  const m = pick(team.filter((x) => x.status === 'active'));
  audit.push({ id: `au-x${i}`, at: iso(-7 - i * 0.6), actorName: m.name, actorRole: m.role, action: 'Signed in', ip: `10.0.${between(0, 9)}.${between(2, 250)}` });
}

/**
 * Raahi Ops (company admin panel) demo data: plans, company settings, a demo company team (one per
 * role), subscriptions for Nexus and two more fictional schools, and invoices in every status.
 * Development only. Plans and team members are upserted (never duplicated); the demo schools'
 * billing data is replaced on every run.
 */
import type { Types } from 'mongoose';
import { isProduction } from '../src/config/environment';
import {
  CompanySettingsModel,
  DataRequestModel,
  InstitutionModel,
  PlanModel,
  PlatformAnnouncementModel,
  PlatformInvoiceModel,
  PlatformUserModel,
  SubscriptionModel,
  UserModel,
} from '../src/models';
import { computeInvoice, issueInvoice } from '../src/services/platform/billing';
import { syncInstitutionPlan } from '../src/services/platform/common';

const ALL = ['voice_calls', 'phone_calls', 'integrations', 'report_card_reading', 'whatsapp', 'sms', 'assessments', 'analytics'];
const PLANS = [
  { code: 'TRIAL', name: 'Trial', description: 'Everything, free for 30 days.', price: 0, period: 'monthly', pricingModel: 'flat', includedSeats: 100, limits: { voiceMinutes: 500, staffAccounts: 15, storageGb: 5 }, features: ALL, isTrial: true },
  { code: 'SCHOOL', name: 'School', description: 'Career guidance, marks and consent for one school.', price: 40000, period: 'yearly', pricingModel: 'per_student', includedSeats: 0, limits: { voiceMinutes: 3000, staffAccounts: 40, storageGb: 50 }, features: ['voice_calls', 'assessments', 'analytics', 'sms'], isTrial: false },
  { code: 'SCHOOL_PLUS', name: 'School Plus', description: 'Everything, including integrations, phone calls and WhatsApp.', price: 50000, period: 'yearly', pricingModel: 'per_student', includedSeats: 0, limits: { voiceMinutes: 10000, staffAccounts: 60, storageGb: 200 }, features: ALL, isTrial: false },
  { code: 'LEGACY_2025', name: 'Legacy 2025', description: 'Old flat price, no longer offered.', price: 9000000, period: 'yearly', pricingModel: 'flat', includedSeats: 300, limits: { voiceMinutes: 5000, staffAccounts: 40, storageGb: 50 }, features: ['voice_calls', 'assessments'], isTrial: false, status: 'inactive' },
] as const;

const TEAM = [
  { name: 'Dev Kapoor', email: 'ops@raahi.example', role: 'owner' },
  { name: 'Ananya Rao', email: 'ops-admin@raahi.example', role: 'admin' },
  { name: 'Rohit Shah', email: 'ops-finance@raahi.example', role: 'finance' },
  { name: 'Sara Thomas', email: 'ops-support@raahi.example', role: 'support' },
  { name: 'Vikas Nair', email: 'ops-viewer@raahi.example', role: 'viewer' },
] as const;

const day = 86_400_000;

export async function seedPlatform(o: { nexusId: Types.ObjectId; passwordHash: string }) {
  if (isProduction) return { logins: [] };
  await CompanySettingsModel.updateOne(
    { key: 'company' },
    {
      $set: { legalName: 'Raahi Education Private Limited', address: '2nd Floor, 88 Residency Road, Bengaluru 560025', gstin: '29AAKCR0000A1Z5', state: 'Karnataka', sacCode: '999293', invoicePrefix: 'RH', paymentTermsDays: 15, defaultTrialDays: 30, supportEmail: 'support@raahi.example', supportPhone: '+910000000180' },
      $setOnInsert: { consentVersions: [{ version: 'v1-2026-11', publishedAt: new Date('2026-11-01T00:00:00Z'), current: true }] },
    },
    { upsert: true },
  );
  const plans = new Map<string, InstanceType<typeof PlanModel>>();
  for (const p of PLANS) {
    plans.set(p.code, (await PlanModel.findOneAndUpdate({ code: p.code }, { $set: { ...p, status: 'status' in p ? p.status : 'active' } }, { upsert: true, new: true }))!);
  }
  for (const m of TEAM) {
    await PlatformUserModel.updateOne({ email: m.email }, { $setOnInsert: { ...m, status: 'active', passwordHash: o.passwordHash, mfaEnabled: false } }, { upsert: true });
  }

  // Two more fictional schools (no students) so the panel has something to manage.
  for (const code of ['204', '311']) {
    const old = await InstitutionModel.findOne({ institutionCode: code }).select('_id').lean();
    if (old) {
      await Promise.all([UserModel.deleteMany({ institutionId: old._id }), SubscriptionModel.deleteMany({ institutionId: old._id }), PlatformInvoiceModel.deleteMany({ institutionId: old._id }), DataRequestModel.deleteMany({ institutionId: old._id })]);
      await InstitutionModel.deleteOne({ _id: old._id });
    }
  }
  const green = await InstitutionModel.create({ name: 'Green Valley High School', institutionCode: '204', board: 'State', address: '12 Temple Road', city: 'Mysuru', state: 'Karnataka', academicYear: '2026-27', grades: ['6', '7', '8', '9', '10'], contactName: 'Rekha Shetty', contactEmail: 'office@greenvalley.example', billingName: 'Green Valley Education Trust', status: 'active', onboardingComplete: true, lastActiveAt: new Date(Date.now() - 2 * day) });
  const sunrise = await InstitutionModel.create({ name: 'Sunrise Public School', institutionCode: '311', board: 'ICSE', address: '5 Hill View, Kothrud', city: 'Pune', state: 'Maharashtra', academicYear: '2026-27', grades: ['8', '9', '10', '11', '12'], contactName: 'Manoj Kulkarni', contactEmail: 'principal@sunrise.example', billingName: 'Sunrise Public School', status: 'pending_approval' });
  await UserModel.create([
    { institutionId: green._id, name: 'Rekha Shetty', loginId: 'admin@greenvalley.example', email: 'admin@greenvalley.example', passwordHash: o.passwordHash, role: 'institution_admin', status: 'active' },
    { institutionId: sunrise._id, name: 'Manoj Kulkarni', loginId: 'admin@sunrise.example', email: 'admin@sunrise.example', passwordHash: o.passwordHash, role: 'institution_admin', status: 'invited' },
  ]);

  const now = Date.now();
  const plus = plans.get('SCHOOL_PLUS')!;
  const school = plans.get('SCHOOL')!;
  const trial = plans.get('TRIAL')!;
  await SubscriptionModel.deleteMany({ institutionId: o.nexusId });
  await PlatformInvoiceModel.deleteMany({ institutionId: o.nexusId });
  await SubscriptionModel.create([
    { institutionId: o.nexusId, planId: plus._id, planName: plus.name, seats: 250, price: plus.price * 250, listPrice: plus.price * 250, period: 'yearly', startedAt: new Date('2026-06-01T00:00:00Z'), currentPeriodEnd: new Date('2027-05-31T00:00:00Z'), status: 'active', autoRenew: true, history: [{ at: new Date('2026-06-01T00:00:00Z'), by: 'Dev Kapoor', action: 'Plan assigned', detail: 'School Plus, 250 seats' }] },
    { institutionId: green._id, planId: school._id, planName: school.name, seats: 320, price: 11_520_000, listPrice: school.price * 320, discountReason: 'Early-adopter discount (10%)', period: 'yearly', startedAt: new Date(now - 340 * day), currentPeriodEnd: new Date(now + 25 * day), status: 'past_due', pastDueSince: new Date(now - 3 * day), autoRenew: true, history: [{ at: new Date(now - 340 * day), by: 'Ananya Rao', action: 'Plan assigned', detail: 'School, 320 seats' }] },
    { institutionId: sunrise._id, planId: trial._id, planName: trial.name, seats: 100, price: 0, listPrice: 0, period: 'monthly', startedAt: new Date(now - 25 * day), currentPeriodEnd: new Date(now + 5 * day), trialEndsAt: new Date(now + 5 * day), status: 'trial', autoRenew: true, history: [{ at: new Date(now - 25 * day), by: 'Sara Thomas', action: 'Plan assigned', detail: 'Trial, 100 seats, 30-day trial' }] },
  ]);
  for (const id of [o.nexusId, green._id, sunrise._id]) await syncInstitutionPlan(id);

  // Invoices: paid (Nexus), issued (Nexus adjustment), overdue (Green Valley), draft (Green Valley renewal).
  const mk = async (institutionId: Types.ObjectId, lines: { description: string; quantity: number; unitPrice: number }[], billing: { intra: boolean; state: string; name: string }, issueAt?: Date) => {
    const inv = new PlatformInvoiceModel({ institutionId, kind: 'subscription', status: 'draft', lines, billingName: billing.name, billingAddress: billing.state, placeOfSupply: billing.state, sacCode: '999293', intraState: billing.intra });
    computeInvoice(inv);
    await inv.save();
    if (issueAt) await issueInvoice(inv, issueAt);
    return inv;
  };
  const nexusBill = { intra: true, state: 'Karnataka', name: 'Nexus International School' };
  const greenBill = { intra: true, state: 'Karnataka', name: 'Green Valley Education Trust' };
  const paid = await mk(o.nexusId, [{ description: 'School Plus plan, 250 students', quantity: 250, unitPrice: 50000 }], nexusBill, new Date('2026-06-01T05:00:00Z'));
  paid.payments.push({ amount: paid.total, date: new Date('2026-06-12T05:00:00Z'), method: 'bank_transfer', reference: 'NEFT N1234567', recordedBy: 'Rohit Shah' });
  computeInvoice(paid);
  paid.status = 'paid';
  await paid.save();
  await mk(o.nexusId, [{ description: 'Extra WhatsApp messages (Nov 2026)', quantity: 1, unitPrice: 850000 }], nexusBill, new Date(now - 4 * day));
  const overdue = await mk(green._id, [{ description: 'School plan, 320 students (2nd instalment)', quantity: 1, unitPrice: 5_760_000 }], greenBill, new Date(now - 40 * day));
  overdue.status = 'overdue';
  await overdue.save();
  await mk(green._id, [{ description: 'School plan, 320 students (renewal)', quantity: 320, unitPrice: 36000 }], greenBill);

  await DataRequestModel.deleteMany({ institutionId: { $in: [o.nexusId, green._id] } });
  await DataRequestModel.create([
    { institutionId: o.nexusId, type: 'export', status: 'open', requestedByName: 'Meera Nair' },
    { institutionId: green._id, type: 'deletion', status: 'open', requestedByName: 'Rekha Shetty' },
  ]);
  await PlatformAnnouncementModel.deleteMany({ title: 'Scheduled maintenance' });
  await PlatformAnnouncementModel.create({
    title: 'Scheduled maintenance',
    message: 'Raahi will be unavailable on Sunday from 2 am to 4 am IST for an upgrade.',
    audience: { type: 'all', ids: [] },
    channels: ['banner'],
    level: 'maintenance',
    startsAt: new Date(now - day),
    endsAt: new Date(now + 3 * day),
    createdByName: 'Dev Kapoor',
  });

  return { logins: TEAM.map((m) => ({ identifier: m.email, role: `Raahi Ops ${m.role}`, name: m.name })) };
}

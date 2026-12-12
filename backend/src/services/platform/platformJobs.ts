/**
 * Raahi Ops background jobs (hourly in this process; runPlatformJobs is also called by tests):
 * overdue invoices, trial reminders and conversions, renewals, past-due → suspended after a 7-day
 * grace period, cancellations at period end, offboarding and data deletion after 30 days, and
 * announcements going live.
 */
import { env, isTest } from '../../config/environment';
import { DataRequestModel, InstitutionModel, PlatformInvoiceModel, SubscriptionModel } from '../../models';
import { logger } from '../../utils/logger';
import { notify } from '../notificationService';
import { forgetSchoolStatus } from '../planService';
import { deliverDueAnnouncements } from './announcements';
import { issueInvoice, newDraftInvoice, subscriptionLines } from './billing';
import { addDays, periodDays, syncInstitutionPlan } from './common';
import { purgeSchoolData } from './ops';
import { platformAudit } from './platformAudit';

const SYSTEM = { system: 'Raahi Ops (automatic)' };
const GRACE_DAYS = 7;

async function issuePeriodInvoice(sub: InstanceType<typeof SubscriptionModel>, label: string, now: Date) {
  if (sub.price <= 0) return;
  const inv = await newDraftInvoice(sub.institutionId, await subscriptionLines(sub), 'renewal', sub._id);
  inv.notes = label;
  await issueInvoice(inv, now);
  await platformAudit(SYSTEM, { action: `Issued invoice ${inv.number} (${label})`, schoolId: sub.institutionId });
}

export async function runPlatformJobs(now = new Date()) {
  const done = { overdue: 0, trialsConverted: 0, renewed: 0, pastDue: 0, suspended: 0, purged: 0 };

  // 1. Invoices past their due date.
  const late = await PlatformInvoiceModel.find({ status: 'issued', dueDate: { $lt: now }, balance: { $gt: 0 } });
  for (const inv of late) {
    inv.status = 'overdue';
    await inv.save();
    done.overdue++;
    await platformAudit(SYSTEM, { action: `Invoice ${inv.number} is overdue`, schoolId: inv.institutionId });
  }

  // 2. Subscriptions.
  for (const sub of await SubscriptionModel.find({ status: { $in: ['trial', 'active', 'past_due'] } })) {
    const sid = sub.institutionId;
    if (sub.status === 'trial' && sub.trialEndsAt) {
      if (+sub.trialEndsAt - +now <= 7 * 86_400_000 && +sub.trialEndsAt > +now && !sub.trialReminderSentAt) {
        sub.trialReminderSentAt = now;
        const days = Math.ceil((+sub.trialEndsAt - +now) / 86_400_000);
        await notify(String(sid), { title: `Your Raahi trial ends in ${days} days`, body: 'Contact Raahi to keep using Raahi after the trial.', audience: 'admins' });
      }
      if (+sub.trialEndsAt <= +now) {
        sub.status = 'active';
        sub.startedAt = now;
        sub.currentPeriodEnd = addDays(now, periodDays(sub.period));
        sub.history.unshift({ at: now, by: 'Raahi Ops', action: 'Trial ended: paid plan started' });
        await sub.save();
        await issuePeriodInvoice(sub, 'First period after the trial', now);
        done.trialsConverted++;
        continue;
      }
    }
    if (sub.cancelAt && +sub.cancelAt <= +now) {
      sub.status = 'cancelled';
      sub.history.unshift({ at: now, by: 'Raahi Ops', action: 'Cancelled at period end' });
    } else if (sub.status !== 'trial' && +sub.currentPeriodEnd <= +now) {
      if (sub.autoRenew) {
        const pc = sub.pendingChange;
        if (pc?.planId) {
          Object.assign(sub, { planId: pc.planId, planName: pc.planName, seats: pc.seats, price: pc.price, listPrice: pc.listPrice, discountReason: pc.discountReason });
          sub.set('pendingChange', undefined);
        }
        sub.startedAt = sub.currentPeriodEnd;
        sub.currentPeriodEnd = addDays(sub.currentPeriodEnd, periodDays(sub.period));
        sub.history.unshift({ at: now, by: 'Raahi Ops', action: 'Renewed', detail: `${sub.planName}, ${sub.seats} seats` });
        await sub.save();
        await issuePeriodInvoice(sub, 'Renewal', now);
        done.renewed++;
      } else {
        sub.status = 'expired';
        sub.history.unshift({ at: now, by: 'Raahi Ops', action: 'Expired (auto-renew off)' });
      }
    }
    // Past due: an overdue invoice; 7 days later the school is suspended until it pays.
    const overdue = await PlatformInvoiceModel.exists({ institutionId: sid, status: 'overdue', balance: { $gt: 0 } });
    if (sub.status === 'active' && overdue) {
      sub.status = 'past_due';
      sub.pastDueSince = now;
      sub.history.unshift({ at: now, by: 'Raahi Ops', action: 'Payment overdue', detail: `Suspended after ${GRACE_DAYS} days if unpaid` });
      await notify(String(sid), { title: 'Payment overdue', body: `Please pay your Raahi invoice within ${GRACE_DAYS} days to avoid suspension.`, audience: 'admins' });
      done.pastDue++;
    } else if (sub.status === 'past_due' && overdue && sub.pastDueSince && +sub.pastDueSince + GRACE_DAYS * 86_400_000 <= +now) {
      sub.status = 'suspended';
      sub.history.unshift({ at: now, by: 'Raahi Ops', action: 'Suspended: payment overdue' });
      const school = await InstitutionModel.findById(sid);
      if (school?.status === 'active') {
        school.status = 'suspended';
        school.suspendedReason = 'Payment overdue';
        school.suspendedForPayment = true;
        await school.save();
        forgetSchoolStatus(String(sid));
        await platformAudit(SYSTEM, { action: 'Suspended school', schoolId: sid, reason: 'Payment overdue' });
      }
      done.suspended++;
    }
    await sub.save();
    await syncInstitutionPlan(sid);
  }

  // 3. Offboarding and data deletion after the 30-day grace period.
  for (const school of await InstitutionModel.find({ status: 'offboarding', 'offboarding.deleteAfter': { $lte: now } }).select('_id')) {
    await purgeSchoolData(school._id, 'offboarding');
    done.purged++;
  }
  for (const r of await DataRequestModel.find({ type: 'deletion', status: 'scheduled', deleteAfter: { $lte: now } })) {
    await purgeSchoolData(r.institutionId, 'deletion request');
    r.status = 'completed';
    r.deletedAt = now;
    await r.save();
    done.purged++;
  }

  // 4. Announcements that have gone live.
  await deliverDueAnnouncements(now);
  return done;
}

let timer: NodeJS.Timeout | undefined;

export function startPlatformJobs() {
  if (timer || isTest || !env.PLATFORM_ENABLED) return;
  const tick = () =>
    runPlatformJobs().catch((err) => logger.error({ err: (err as Error).message }, 'Platform jobs failed'));
  timer = setInterval(tick, 60 * 60_000);
  timer.unref();
  void tick();
}

export function stopPlatformJobs() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

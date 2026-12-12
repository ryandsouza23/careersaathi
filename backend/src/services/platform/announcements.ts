/** Announcements from Raahi to schools: in-app notifications and portal banners. */
import { Types } from 'mongoose';
import { InstitutionModel, NotificationModel, PlatformAnnouncementModel, SubscriptionModel } from '../../models';

type Audience = { type: 'all' | 'schools' | 'plans'; ids: string[] };

/** The schools an audience reaches (active ones). */
export async function audienceSchools(a: Audience) {
  if (a.type === 'schools') {
    return InstitutionModel.find({ _id: { $in: a.ids.filter((x) => Types.ObjectId.isValid(x)) }, status: 'active' }).select('_id').lean();
  }
  if (a.type === 'plans') {
    const subs = await SubscriptionModel.find({ planId: { $in: a.ids.filter((x) => Types.ObjectId.isValid(x)) }, status: { $nin: ['cancelled', 'expired'] } }).select('institutionId').lean();
    return InstitutionModel.find({ _id: { $in: subs.map((s) => s.institutionId) }, status: 'active' }).select('_id').lean();
  }
  return InstitutionModel.find({ status: 'active' }).select('_id').lean();
}

async function reaches(institutionId: string, a: Audience) {
  if (a.type === 'all') return true;
  if (a.type === 'schools') return a.ids.includes(institutionId);
  const sub = await SubscriptionModel.findOne({ institutionId }).select('planId status').lean();
  return !!sub && a.ids.includes(String(sub.planId));
}

/** GET /api/admin/banners: live banner announcements for this school. */
export async function schoolBanners(institutionId: string) {
  const now = new Date();
  const list = await PlatformAnnouncementModel.find({ channels: 'banner', startsAt: { $lte: now }, endsAt: { $gt: now } }).sort({ startsAt: -1 }).lean();
  const out = [];
  for (const a of list) {
    if (await reaches(institutionId, a.audience as Audience)) {
      out.push({ id: String(a._id), level: a.level, title: a.title, message: a.message, endsAt: a.endsAt.toISOString() });
    }
  }
  return out;
}

/** Sends the in-app notifications of announcements that have gone live (once each). */
export async function deliverDueAnnouncements(now = new Date()) {
  const due = await PlatformAnnouncementModel.find({ channels: 'notification', notifiedAt: { $exists: false }, startsAt: { $lte: now }, endsAt: { $gt: now } });
  for (const a of due) {
    const schools = await audienceSchools(a.audience as Audience);
    if (schools.length) {
      await NotificationModel.insertMany(schools.map((s) => ({ institutionId: s._id, title: a.title, body: a.message, audience: 'admins', at: now })));
    }
    a.notifiedAt = now;
    await a.save();
  }
}

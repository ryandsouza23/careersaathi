import type { Types } from 'mongoose';
import { NotificationModel } from '../models';
import { isAdmin } from '../middleware/authorize';
import type { AuthContext } from './authService';

export async function notify(
  institutionId: string | Types.ObjectId,
  n: { title: string; body: string; link?: string; audience?: 'admins' | 'staff' | 'user'; userId?: string },
) {
  await NotificationModel.create({ institutionId, audience: 'admins', ...n, at: new Date() }).catch(() => undefined);
}

function visibleFilter(auth: AuthContext) {
  const audiences: Record<string, unknown>[] = [{ audience: 'staff' }, { audience: 'user', userId: auth.userId }];
  if (isAdmin(auth)) audiences.push({ audience: 'admins' });
  return { institutionId: auth.institutionId, $or: audiences };
}

export async function listNotifications(auth: AuthContext) {
  const docs = await NotificationModel.find(visibleFilter(auth)).sort({ at: -1 }).limit(30).lean();
  return docs.map((d) => ({
    id: String(d._id),
    title: d.title,
    body: d.body,
    at: new Date(d.at).toISOString(),
    read: (d.readBy ?? []).includes(auth.userId),
    link: d.link ?? undefined,
  }));
}

export async function markAllRead(auth: AuthContext) {
  await NotificationModel.updateMany(visibleFilter(auth), { $addToSet: { readBy: auth.userId } });
}

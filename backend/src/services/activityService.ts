import type { Types } from 'mongoose';
import { ActivityEntryModel } from '../models';
import { logger } from '../utils/logger';
import type { AuthContext } from './authService';

export type ActivityCategory = 'sync' | 'marks' | 'students' | 'consent' | 'documents' | 'settings' | 'auth' | 'integrations';

export interface ActivityInput {
  category: ActivityCategory;
  action: string;
  target?: string;
  studentId?: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
}

type Actor = Pick<AuthContext, 'userId' | 'name' | 'role' | 'institutionId'> | { system: string; institutionId: string | Types.ObjectId };

/** Adds an entry to the school's activity log. Never throws: a logging failure must not undo the write. */
export async function logActivity(actor: Actor, input: ActivityInput) {
  const isSystem = 'system' in actor;
  try {
    await ActivityEntryModel.create({
      institutionId: actor.institutionId,
      at: new Date(),
      actorId: isSystem ? undefined : actor.userId,
      actorName: isSystem ? actor.system : actor.name,
      actorRole: isSystem ? 'system' : actor.role,
      source: isSystem ? 'sync' : 'user',
      ...input,
    });
  } catch (err) {
    logger.error({ err: (err as Error).message, category: input.category }, 'Activity log write failed');
  }
}

export function serializeActivity(a: Record<string, any>) {
  return {
    id: String(a._id),
    at: new Date(a.at).toISOString(),
    actorName: a.actorName,
    actorRole: a.actorRole,
    category: a.category,
    action: a.action,
    target: a.target ?? undefined,
    reason: a.reason ?? undefined,
  };
}

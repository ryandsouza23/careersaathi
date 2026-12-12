import type { Types } from 'mongoose';
import { InstitutionModel, PlatformAuditModel, type CompanyRole } from '../../models';
import { logger } from '../../utils/logger';

type Actor = { userId: string; name: string; role: CompanyRole; ip?: string } | { system: string };

/** Adds an entry to the platform audit log. Never throws. */
export async function platformAudit(
  actor: Actor,
  e: { action: string; schoolId?: string | Types.ObjectId; reason?: string; before?: unknown; after?: unknown; ip?: string },
) {
  try {
    const school = e.schoolId ? await InstitutionModel.findById(e.schoolId).select('name').lean() : null;
    await PlatformAuditModel.create({
      at: new Date(),
      actorId: 'system' in actor ? undefined : actor.userId,
      actorName: 'system' in actor ? actor.system : actor.name,
      actorRole: 'system' in actor ? 'system' : actor.role,
      action: e.action,
      institutionId: e.schoolId,
      schoolName: school?.name,
      reason: e.reason,
      before: e.before,
      after: e.after,
      ip: e.ip ?? ('system' in actor ? undefined : actor.ip),
    });
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Platform audit write failed');
  }
}

export function serializeAudit(a: Record<string, any>) {
  return {
    id: String(a._id),
    at: new Date(a.at).toISOString(),
    actorName: a.actorName,
    actorRole: a.actorRole,
    action: a.action,
    schoolId: a.institutionId ? String(a.institutionId) : undefined,
    schoolName: a.schoolName ?? undefined,
    reason: a.reason ?? undefined,
    ip: a.ip ?? undefined,
  };
}

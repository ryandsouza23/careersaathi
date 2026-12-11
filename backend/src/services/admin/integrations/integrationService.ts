/** Integration endpoints (contract §7 "Integrations (read-only sync)") and the sync scheduler. */
import { env, isTest } from '../../../config/environment';
import {
  InstitutionModel,
  IntegrationConnectionModel,
  MarkEntryModel,
  MarksSheetModel,
  PendingCredentialModel,
  StudentModel,
  SyncConflictModel,
  SyncRunModel,
  ExamModel,
} from '../../../models';
import { AppError } from '../../../utils/apiResponse';
import { decryptJson, encryptJson } from '../../../utils/crypto';
import { maskMobile, normaliseMobile } from '../../../utils/ids';
import { logger } from '../../../utils/logger';
import { logActivity } from '../../activityService';
import type { AuthContext } from '../../authService';
import { jobs } from '../../jobs';
import { iso, loadSchool } from '../common';
import { entryTotal, syncAcademicRecords } from '../marksService';
import { checkApiUrl, type Credentials } from './adapters';
import { adapterFor, applyRemote, nextSyncAt, runSync } from './syncEngine';

type AdapterKind = 'mock' | 'rest' | 'file';

export const PROVIDERS = [
  { id: 'rest-erp', name: 'School ERP (REST API)', description: 'Most school management systems that offer an API key. Read-only by default.', auth: 'api_key', supports: ['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance', 'report_cards'], realtime: true },
  { id: 'oauth-suite', name: 'Cloud school suite (sign in)', description: 'Sign in with your school account and approve access. No keys to copy. (Coming soon)', auth: 'oauth', supports: ['students', 'classes', 'teachers', 'subjects', 'attendance'], realtime: false },
  { id: 'oneroster', name: 'OneRoster CSV / API', description: 'Open standard used by many student information systems. (Coming soon)', auth: 'api_key', supports: ['students', 'classes', 'teachers', 'subjects', 'marks'], realtime: false },
  { id: 'custom-api', name: 'Other / Custom API', description: 'Your vendor gives us an API address and key; we map the fields with you.', auth: 'api_key', supports: ['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance', 'report_cards'], realtime: false },
  { id: 'file-folder', name: 'Scheduled file sync (shared folder)', description: 'Your system drops a nightly CSV export into a shared folder. No API needed.', auth: 'file', supports: ['students', 'classes', 'marks', 'attendance'], realtime: false },
  { id: 'file-email', name: 'Scheduled file sync (email inbox)', description: 'Email the nightly export to a private Raahi inbox for your school. (Coming soon)', auth: 'file', supports: ['students', 'classes', 'marks'], realtime: false },
] as const;

const NOT_YET = new Set(['oauth-suite', 'oneroster', 'file-email']);

function providerOf(id: string) {
  const p = PROVIDERS.find((x) => x.id === id);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Unknown school system.');
  return p;
}

/** Which adapter a provider + address uses. "mock://…" (or "demo://…") selects the demo school system. */
function kindFor(providerId: string, apiUrl?: string): AdapterKind {
  if (providerId === 'file-folder') return 'file';
  if (apiUrl && /^(mock|demo):\/\//i.test(apiUrl)) return 'mock';
  return 'rest';
}

function serializeConnection(c: Record<string, any>) {
  const p = PROVIDERS.find((x) => x.id === c.providerId);
  return {
    id: String(c._id),
    providerId: c.providerId,
    providerName: p?.name ?? c.providerId,
    displayName: c.displayName,
    status: c.status,
    connectedAt: iso(c.connectedAt)!,
    connectedBy: c.connectedByName ?? '',
    entities: c.entities ?? [],
    direction: 'read_only' as const,
    frequency: c.frequency,
    lastSyncAt: iso(c.lastSyncAt),
    lastSyncStatus: c.lastSyncStatus ?? undefined,
    nextSyncAt: iso(c.nextSyncAt),
    classMap: c.classMap ?? {},
    fieldMap: c.fieldMap ?? {},
    handlesPromotion: !!c.handlesPromotion,
  };
}

export async function overview(auth: AuthContext) {
  const c = await IntegrationConnectionModel.findOne({ institutionId: auth.institutionId }).lean();
  return { providers: PROVIDERS, connection: c ? serializeConnection(c) : null };
}

/** POST /test { providerId, apiUrl?, apiKey? }. On success the credentials are kept (encrypted) for 30 minutes for /connect. */
export async function testConnection(auth: AuthContext, body: { providerId: string; apiUrl?: string; apiKey?: string }) {
  const p = providerOf(body.providerId);
  if (NOT_YET.has(p.id)) {
    return { ok: false, checks: [{ label: 'Available on Raahi', ok: false, detail: `${p.name} is coming soon. Use a REST API key or the shared-folder file sync for now.` }], remoteClasses: [], remoteFields: [] };
  }
  const kind = kindFor(p.id, body.apiUrl);
  if (kind === 'rest') {
    if (!body.apiUrl?.trim() || !body.apiKey?.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Enter the API address and key from your school system.');
    const bad = checkApiUrl(body.apiUrl);
    if (bad) throw new AppError(400, 'VALIDATION_ERROR', bad);
  }
  const school = await loadSchool(auth.institutionId);
  const creds: Credentials = { apiUrl: body.apiUrl?.trim(), apiKey: body.apiKey?.trim() };
  const result = await adapterFor({ adapter: kind }, creds, school.institutionCode, auth.institutionId).test();
  if (result.ok) {
    await PendingCredentialModel.updateOne(
      { institutionId: auth.institutionId },
      { $set: { providerId: p.id, adapter: kind, credentials: kind === 'rest' ? encryptJson(creds) : undefined, expiresAt: new Date(Date.now() + 30 * 60_000) } },
      { upsert: true },
    );
  }
  return result;
}

async function pendingFor(auth: AuthContext, providerId: string) {
  const pending = await PendingCredentialModel.findOne({ institutionId: auth.institutionId, providerId }).lean();
  if (!pending || pending.expiresAt < new Date()) {
    throw new AppError(400, 'TEST_FIRST', 'Test the connection first, then connect within 30 minutes.');
  }
  return pending;
}

/** POST /preview { providerId?, classMap, entities }: what the first sync would do. Writes nothing. */
export async function previewSync(auth: AuthContext, body: { providerId?: string; classMap: Record<string, string>; entities: string[] }) {
  const school = await loadSchool(auth.institutionId);
  const existing = await IntegrationConnectionModel.findOne({ institutionId: auth.institutionId }).select('+credentials').lean();
  const pending = await PendingCredentialModel.findOne({ institutionId: auth.institutionId }).lean();
  const source = pending && pending.expiresAt > new Date() ? pending : existing;
  if (!source) throw new AppError(400, 'TEST_FIRST', 'Test the connection first.');
  const adapter = adapterFor({ adapter: source.adapter }, decryptJson<Credentials>(source.credentials), school.institutionCode, auth.institutionId);
  const data = await adapter.fetch(body.entities);
  const c = await applyRemote(auth.institutionId, data, { classMap: body.classMap ?? {}, entities: body.entities, dryRun: true, sourceName: 'preview' });
  return {
    students: { add: c.added, update: c.updated, unchanged: c.unchanged },
    classes: Object.values(body.classMap ?? {}).filter(Boolean).length,
    teachers: c.teachers,
    marks: c.marks,
    sample: c.preview,
  };
}

/** POST /connect { providerId, displayName, entities, frequency, classMap, fieldMap }: saves and runs the first sync. */
export async function connect(auth: AuthContext, body: { providerId: string; displayName?: string; entities: string[]; frequency: string; classMap?: Record<string, string>; fieldMap?: Record<string, string> }) {
  const p = providerOf(body.providerId);
  if (NOT_YET.has(p.id)) throw new AppError(400, 'NOT_AVAILABLE', `${p.name} is coming soon.`);
  const pending = await pendingFor(auth, p.id);
  if (await IntegrationConnectionModel.exists({ institutionId: auth.institutionId })) {
    throw new AppError(409, 'ALREADY_CONNECTED', 'A school system is already connected. Disconnect it first.');
  }
  const conn = await IntegrationConnectionModel.create({
    institutionId: auth.institutionId,
    providerId: p.id,
    adapter: pending.adapter,
    displayName: body.displayName?.trim() || p.name,
    connectedAt: new Date(),
    connectedById: auth.userId,
    connectedByName: auth.name,
    entities: body.entities.filter((e) => (p.supports as readonly string[]).includes(e)),
    frequency: body.frequency,
    classMap: body.classMap ?? {},
    fieldMap: body.fieldMap ?? {},
    credentials: pending.credentials,
  });
  await PendingCredentialModel.deleteOne({ institutionId: auth.institutionId });
  await logActivity(auth, { category: 'integrations', action: `Connected ${conn.displayName} (read-only)` });
  await jobs.runNow('sync', { institutionId: auth.institutionId, trigger: 'manual', startedBy: auth.name }, `sync:${auth.institutionId}`);
  return serializeConnection((await IntegrationConnectionModel.findById(conn._id).lean())!);
}

export async function saveSettings(auth: AuthContext, patch: { frequency?: string; entities?: string[]; handlesPromotion?: boolean; classMap?: Record<string, string>; fieldMap?: Record<string, string>; displayName?: string }) {
  const c = await IntegrationConnectionModel.findOne({ institutionId: auth.institutionId });
  if (!c) throw new AppError(404, 'NOT_CONNECTED', 'No school system is connected.');
  if (patch.frequency) {
    c.frequency = patch.frequency as never;
    c.nextSyncAt = nextSyncAt(patch.frequency);
  }
  if (patch.entities) c.entities = patch.entities;
  if (patch.handlesPromotion != null) c.handlesPromotion = patch.handlesPromotion;
  if (patch.classMap) c.classMap = patch.classMap;
  if (patch.fieldMap) c.fieldMap = patch.fieldMap;
  if (patch.displayName) c.displayName = patch.displayName;
  c.markModified('classMap');
  c.markModified('fieldMap');
  await c.save();
  await logActivity(auth, { category: 'integrations', action: 'Changed sync settings' });
  return serializeConnection(c.toObject());
}

function serializeRun(r: Record<string, any>) {
  return {
    id: String(r._id),
    startedAt: iso(r.startedAt)!,
    finishedAt: iso(r.finishedAt ?? r.startedAt)!,
    trigger: r.trigger,
    added: r.added,
    updated: r.updated,
    skipped: r.skipped,
    failed: r.failed,
    conflicts: r.conflicts,
    errors: r.errors ?? [],
  };
}

export async function syncNow(auth: AuthContext) {
  if (!(await IntegrationConnectionModel.exists({ institutionId: auth.institutionId }))) throw new AppError(404, 'NOT_CONNECTED', 'No school system is connected.');
  const run = await jobs.runNow<unknown, { toObject(): Record<string, unknown> }>('sync', { institutionId: auth.institutionId, trigger: 'manual', startedBy: auth.name }, `sync:${auth.institutionId}`);
  return serializeRun(run.toObject());
}

/** Revokes access (credentials deleted); every record already synced stays. */
export async function disconnect(auth: AuthContext) {
  const c = await IntegrationConnectionModel.findOne({ institutionId: auth.institutionId });
  if (!c) throw new AppError(404, 'NOT_CONNECTED', 'No school system is connected.');
  await c.deleteOne();
  await PendingCredentialModel.deleteOne({ institutionId: auth.institutionId });
  await logActivity(auth, { category: 'integrations', action: `Disconnected ${c.displayName} and revoked access` });
  return null;
}

export async function runs(auth: AuthContext) {
  return (await SyncRunModel.find({ institutionId: auth.institutionId }).sort({ startedAt: -1 }).limit(50).lean()).map(serializeRun);
}

const isPhoneField = (f: string) => f === 'guardianMobile';

function serializeConflict(c: Record<string, any>) {
  const show = (v: string) => (isPhoneField(c.field) && v ? maskMobile(v) ?? v : v);
  return {
    id: String(c._id),
    studentId: c.studentId,
    studentName: c.studentName ?? '',
    classId: c.classId ?? '',
    type: c.type,
    field: c.field,
    label: c.label,
    subjectId: c.subjectId ?? undefined,
    examId: c.examId ?? undefined,
    raahiValue: show(c.raahiValue ?? ''),
    raahiChangedBy: c.raahiChangedBy ?? '',
    raahiChangedAt: iso(c.raahiChangedAt) ?? '',
    schoolValue: show(c.schoolValue ?? ''),
    schoolChangedBy: c.schoolChangedBy ?? '',
    schoolChangedAt: iso(c.schoolChangedAt) ?? '',
    status: c.status,
    resolution: c.resolution?.choice ? { ...c.resolution, value: show(c.resolution.value ?? ''), at: iso(c.resolution.at) } : undefined,
  };
}

export async function conflicts(auth: AuthContext) {
  const open = await SyncConflictModel.find({ institutionId: auth.institutionId, status: 'open' }).sort({ createdAt: -1 }).lean();
  const resolved = await SyncConflictModel.find({ institutionId: auth.institutionId, status: 'resolved' }).sort({ 'resolution.at': -1 }).limit(50).lean();
  return [...open, ...resolved].map(serializeConflict);
}

/** POST /conflicts/resolve { ids, choice: raahi | school | custom, value?, note? } */
export async function resolveConflicts(auth: AuthContext, body: { ids: string[]; choice: 'raahi' | 'school' | 'custom'; value?: string; note?: string }) {
  if (body.choice === 'custom' && !String(body.value ?? '').trim()) throw new AppError(400, 'VALIDATION_ERROR', 'Type the correct value.');
  const list = await SyncConflictModel.find({ institutionId: auth.institutionId, _id: { $in: body.ids }, status: 'open' });
  let done = 0;
  const touchedSheets = new Set<string>();
  for (const c of list) {
    let value = body.choice === 'raahi' ? c.raahiValue : body.choice === 'school' ? c.schoolValue : String(body.value).trim();
    if (c.type === 'marks' && c.examId && c.subjectId) {
      const comp = c.field.replace(/^marks\./, '');
      const exam = await ExamModel.findOne({ institutionId: auth.institutionId, key: c.examId }).lean();
      const max = exam?.components.find((x) => x.id === comp)?.max ?? exam?.maxMarks ?? 100;
      const n = value === '' ? null : Number(value);
      if (n != null && (Number.isNaN(n) || n < 0 || n > max)) throw new AppError(400, 'MARKS_OUT_OF_RANGE', `${c.studentName}: ${value} is not a valid mark (0–${max}).`);
      const e = await MarkEntryModel.findOne({ institutionId: auth.institutionId, examId: c.examId, subjectId: c.subjectId, studentId: c.studentId });
      if (e) {
        const before = entryTotal(e);
        e.components = { ...(e.components as object), [comp]: n };
        if (body.choice === 'school') e.source = 'synced';
        e.updatedByName = auth.name;
        e.raahiEditedAt = new Date();
        e.raahiEditedBy = auth.name;
        e.markModified('components');
        await e.save();
        touchedSheets.add(`${c.examId}~${c.classId}~${c.subjectId}`);
        void before;
      }
    } else {
      const s = await StudentModel.findOne({ institutionId: auth.institutionId, studentId: c.studentId });
      if (s) {
        if (isPhoneField(c.field) && value) {
          if (value.replace(/\D/g, '').length < 10) throw new AppError(400, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number.');
          value = normaliseMobile(value);
        }
        if (c.field === 'dob' && value && new Date(value).toISOString().slice(0, 10) !== value) throw new AppError(400, 'VALIDATION_ERROR', 'Enter the date as YYYY-MM-DD.');
        (s as any)[c.field] = value || undefined;
        const edits = { ...((s.raahiEdits as Record<string, unknown>) ?? {}) };
        edits[c.field] = { at: new Date().toISOString(), by: `${auth.name} (conflict resolution)` };
        s.raahiEdits = edits;
        s.markModified('raahiEdits');
        await s.save();
      }
    }
    c.status = 'resolved';
    c.resolution = { choice: body.choice, value, note: body.note?.trim() || undefined, by: auth.name, at: new Date() };
    await c.save();
    await logActivity(auth, {
      category: 'integrations',
      action: `${body.choice === 'raahi' ? "Kept Raahi's value" : body.choice === 'school' ? "Took the school system's value" : 'Entered a corrected value'} for ${c.label}`,
      target: c.studentName ?? undefined,
      studentId: c.studentId,
      reason: body.note?.trim() || undefined,
    });
    done++;
  }
  for (const key of touchedSheets) {
    const sheet = await MarksSheetModel.findOne({ institutionId: auth.institutionId, key }).lean();
    if (sheet?.status === 'locked') await syncAcademicRecords(auth.institutionId, key, auth.name);
  }
  return { done };
}

// ---------------------------------------------------------------- Jobs and scheduler

jobs.register('sync', (p: { institutionId: string; trigger: 'scheduled' | 'manual' | 'file_drop'; startedBy?: string }) => runSync(p.institutionId, p.trigger, p.startedBy));

let timer: NodeJS.Timeout | undefined;

/** Every 5 minutes: queue a sync for each connection whose next sync is due. */
export function startSyncScheduler() {
  if (timer || isTest || !env.SYNC_SCHEDULER_ENABLED) return;
  const tick = async () => {
    try {
      const due = await IntegrationConnectionModel.find({ frequency: { $ne: 'manual' }, nextSyncAt: { $lte: new Date() } }).select('institutionId').lean();
      for (const c of due) {
        const school = await InstitutionModel.findById(c.institutionId).select('status').lean();
        if (school?.status === 'suspended') continue;
        const id = String(c.institutionId);
        jobs.enqueue('sync', { institutionId: id, trigger: 'scheduled' }, `sync:${id}`);
      }
    } catch (err) {
      logger.error({ err: (err as Error).message }, 'Sync scheduler tick failed');
    }
  };
  timer = setInterval(() => void tick(), 5 * 60_000);
  timer.unref();
}

export function stopSyncScheduler() {
  if (timer) clearInterval(timer);
  timer = undefined;
}


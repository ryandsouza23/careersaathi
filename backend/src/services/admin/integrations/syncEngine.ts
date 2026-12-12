/**
 * Read-only sync from a school's own system.
 *
 * THE CONFLICT RULE: a sync never silently overwrites a value edited in Raahi. For every field we keep
 * the last value seen from the school (`syncedValues`, `syncedComponents`). Then, per field:
 * - school value unchanged since the last sync → nothing to do;
 * - school changed it and Raahi did not → apply the school's value;
 * - both changed it (to different values) → raise a SyncConflict and keep Raahi's value until an admin
 *   decides;
 * - locked marks are never overwritten: a differing school value becomes a conflict.
 * New records and fields changed only on the school's side apply automatically. Raahi never writes
 * back to the school system (adapters have no write methods).
 */
import {
  ConsentRecordModel,
  ExamModel,
  IntegrationConnectionModel,
  InstitutionModel,
  MarkEntryModel,
  MarksSheetModel,
  SchoolClassModel,
  StudentModel,
  SubjectModel,
  SyncConflictModel,
  SyncRunModel,
  UserModel,
  type IntegrationConnectionDoc,
} from '../../../models';
import { decryptJson } from '../../../utils/crypto';
import { normaliseMobile } from '../../../utils/ids';
import { logger } from '../../../utils/logger';
import { logActivity } from '../../activityService';
import { notify } from '../../notificationService';
import { unusablePasswordHash } from '../../staffAuthService';
import { classIdOfStudent } from '../common';
import { seatsLeft } from '../../planService';
import { entryTotal } from '../marksService';
import { FileDropAdapter, MockAdapter, RestAdapter, type Credentials, type RemoteData, type RemoteStudent, type SyncAdapter } from './adapters';

const FIELDS = ['name', 'class', 'section', 'dob', 'gender', 'guardianName', 'guardianMobile', 'guardianEmail'] as const;
type Field = (typeof FIELDS)[number];
const LABELS: Record<Field, string> = {
  name: 'Student name', class: 'Grade', section: 'Section', dob: 'Date of birth', gender: 'Gender',
  guardianName: 'Guardian name', guardianMobile: 'Guardian phone', guardianEmail: 'Guardian email',
};
const TYPE: Record<Field, 'profile' | 'contact'> = {
  name: 'profile', class: 'profile', section: 'profile', dob: 'profile', gender: 'profile',
  guardianName: 'contact', guardianMobile: 'contact', guardianEmail: 'contact',
};

export function adapterFor(conn: { adapter: string; fieldMap?: unknown }, creds: Credentials | undefined, schoolCode: string, institutionId: string): SyncAdapter {
  const fieldMap = (conn.fieldMap ?? {}) as Record<string, string>;
  if (conn.adapter === 'mock') return new MockAdapter(institutionId);
  if (conn.adapter === 'file') return new FileDropAdapter(schoolCode, fieldMap);
  return new RestAdapter(creds ?? {}, fieldMap);
}

export interface SyncCounts {
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  conflicts: number;
  errors: { record: string; message: string }[];
  preview: { name: string; remoteClass: string; mappedClass: string; action: 'add' | 'update' }[];
  unchanged: number;
  classes: number;
  teachers: number;
  marks: number;
}

const clean = (v: string | undefined | null) => (v == null || v === '' ? undefined : String(v).trim());

function normalise(field: Field, v: string | undefined) {
  if (v === undefined) return undefined;
  if (field === 'guardianMobile') return normaliseMobile(v);
  if (field === 'guardianEmail') return v.toLowerCase();
  if (field === 'gender') return v.toLowerCase();
  if (field === 'section') return v.toUpperCase();
  return v;
}

function validate(r: RemoteStudent): string | null {
  if (!r.admissionNo) return 'The record has no admission number.';
  if (r.dob && (!/^\d{4}-\d{2}-\d{2}$/.test(r.dob) || new Date(r.dob).toISOString().slice(0, 10) !== r.dob)) return `Date of birth "${r.dob}" is not a real date.`;
  if (r.guardianMobile && r.guardianMobile.replace(/\D/g, '').length < 10) return `Guardian phone "${r.guardianMobile}" is too short (10 digits needed).`;
  if (r.gender && !['female', 'male', 'other'].includes(r.gender.toLowerCase())) return `Gender "${r.gender}" is not recognised.`;
  return null;
}

async function openConflict(input: {
  institutionId: string;
  studentId: string;
  studentName: string;
  classId: string;
  type: 'marks' | 'contact' | 'profile';
  field: string;
  label: string;
  subjectId?: string;
  examId?: string;
  raahiValue: string;
  raahiChangedBy?: string;
  raahiChangedAt?: Date;
  schoolValue: string;
  schoolChangedBy?: string;
}) {
  const now = new Date();
  // One open conflict per record and field: a later school change updates it.
  await SyncConflictModel.updateOne(
    { institutionId: input.institutionId, studentId: input.studentId, field: input.field, examId: input.examId, subjectId: input.subjectId, status: 'open' },
    { $set: { ...input, schoolChangedAt: now, schoolChangedBy: input.schoolChangedBy ?? 'School system' } },
    { upsert: true },
  );
}

/**
 * Applies remote data. With dryRun, counts what would happen and writes nothing (used by preview).
 */
export async function applyRemote(
  institutionId: string,
  data: RemoteData,
  opts: { classMap: Record<string, string>; entities: string[]; dryRun?: boolean; sourceName: string },
): Promise<SyncCounts> {
  const c: SyncCounts = { added: 0, updated: 0, skipped: 0, failed: 0, conflicts: 0, errors: [], preview: [], unchanged: 0, classes: 0, teachers: data.teachers.length, marks: 0 };
  const school = await InstitutionModel.findById(institutionId).lean();
  if (!school) throw new Error('school missing');

  if (opts.entities.includes('students')) {
    let seats = await seatsLeft(institutionId);
    // Classes the mapping points at must exist in Raahi.
    const mappedTargets = [...new Set(Object.values(opts.classMap).filter(Boolean))];
    c.classes = mappedTargets.length;
    if (!opts.dryRun) {
      for (const key of mappedTargets) {
        const [grade, section] = key.split('-');
        if (grade && section) await SchoolClassModel.updateOne({ institutionId, key }, { $setOnInsert: { institutionId, key, grade, section, source: 'synced' } }, { upsert: true });
      }
    }

    for (const r of data.students) {
      const record = `adm_no ${r.admissionNo || '?'}`;
      const problem = validate(r);
      const mapped = r.remoteClass ? opts.classMap[r.remoteClass] : undefined;
      if (problem || !mapped) {
        c.failed++;
        c.errors.push({ record, message: problem ?? `Student ${r.admissionNo} exists in the school system but its class "${r.remoteClass ?? '—'}" is not mapped to a Raahi class.` });
        continue;
      }
      const [grade, section] = mapped.split('-');
      const incoming: Partial<Record<Field, string>> = {
        name: clean(r.name), class: grade, section, dob: clean(r.dob), gender: clean(r.gender),
        guardianName: clean(r.guardianName), guardianMobile: clean(r.guardianMobile), guardianEmail: clean(r.guardianEmail),
      };
      for (const f of FIELDS) incoming[f] = normalise(f, incoming[f]);

      const code = r.admissionNo.padStart(4, '0');
      const existing = await StudentModel.findOne({ institutionId, $or: [{ externalId: r.externalId }, { admissionNo: code }, { studentCode: code }] });
      if (!existing) {
        if (seats <= 0) {
          c.failed++;
          c.errors.push({ record, message: `No student seats left on the school's Raahi plan, so ${r.admissionNo} was not added.` });
          continue;
        }
        seats--;
        c.added++;
        if (c.preview.length < 5) c.preview.push({ name: incoming.name ?? code, remoteClass: r.remoteClass ?? '', mappedClass: mapped, action: 'add' });
        if (opts.dryRun) continue;
        const studentId = `${school.institutionCode}${code}`;
        await StudentModel.create({
          institutionId,
          institutionCode: school.institutionCode,
          studentCode: code,
          admissionNo: code,
          studentId,
          ...incoming,
          name: incoming.name ?? `Student ${code}`,
          registeredMobile: incoming.guardianMobile,
          dataSource: 'synced',
          externalId: r.externalId,
          syncedValues: incoming,
        });
        await UserModel.updateOne(
          { loginId: studentId.toLowerCase() },
          { $setOnInsert: { institutionId, studentId, name: incoming.name ?? code, loginId: studentId.toLowerCase(), passwordHash: await unusablePasswordHash(), role: 'student' } },
          { upsert: true },
        );
        await ConsentRecordModel.updateOne({ institutionId, studentId }, { $setOnInsert: { status: 'not_sent' } }, { upsert: true });
        continue;
      }
      if (existing.status !== 'active') {
        c.skipped++;
        continue;
      }

      const last = (existing.syncedValues ?? {}) as Partial<Record<Field, string>>;
      const edits = (existing.raahiEdits ?? {}) as Record<string, { at?: string; by?: string }>;
      const nextSynced = { ...last };
      let applied = 0;
      let conflicted = 0;
      for (const f of FIELDS) {
        const schoolV = incoming[f];
        if (schoolV === undefined) continue;
        const prevSchool = last[f];
        const cur = (existing as any)[f] as string | undefined;
        nextSynced[f] = schoolV;
        if (schoolV === prevSchool || schoolV === cur) continue; // no school change, or already equal
        const raahiChanged = prevSchool === undefined ? !!edits[f] : cur !== prevSchool;
        if (!raahiChanged) {
          if (!opts.dryRun) (existing as any)[f] = schoolV;
          applied++;
        } else {
          conflicted++;
          if (!opts.dryRun) {
            await openConflict({
              institutionId,
              studentId: existing.studentId,
              studentName: existing.name,
              classId: classIdOfStudent(existing),
              type: TYPE[f],
              field: f,
              label: LABELS[f],
              raahiValue: cur ?? '',
              raahiChangedBy: edits[f]?.by ?? 'Raahi',
              raahiChangedAt: edits[f]?.at ? new Date(edits[f]!.at!) : existing.updatedAt ?? undefined,
              schoolValue: schoolV,
              schoolChangedBy: r.changedBy,
            });
          }
        }
      }
      c.conflicts += conflicted;
      if (applied) {
        c.updated++;
        if (c.preview.length < 5) c.preview.push({ name: existing.name, remoteClass: r.remoteClass ?? '', mappedClass: mapped, action: 'update' });
      } else if (!conflicted) c.unchanged++;
      if (opts.dryRun) continue;
      existing.syncedValues = nextSynced;
      existing.markModified('syncedValues');
      if (!existing.externalId) existing.externalId = r.externalId;
      if (applied && existing.guardianMobile && !existing.registeredMobile) existing.registeredMobile = existing.guardianMobile;
      await existing.save();
    }
  }

  if (opts.entities.includes('marks') && data.marks.length) {
    c.marks = data.marks.length;
    if (!opts.dryRun) await applyMarks(institutionId, data, c, opts.sourceName);
  }
  return c;
}

async function applyMarks(institutionId: string, data: RemoteData, c: SyncCounts, sourceName: string) {
  const [exams, subjects] = await Promise.all([ExamModel.find({ institutionId }).lean(), SubjectModel.find({ institutionId }).lean()]);
  for (const m of data.marks) {
    const record = `adm_no ${m.admissionNo} · ${m.subject}`;
    const exam = exams.find((e) => e.externalId === m.examId || e.key === m.examId || e.name === m.examId);
    const sub = subjects.find((s) => s.name.toLowerCase() === m.subject.toLowerCase() || s.key === m.subject.toLowerCase());
    const st = await StudentModel.findOne({ institutionId, admissionNo: m.admissionNo.padStart(4, '0') }).lean();
    if (!exam || !sub || !st) {
      c.failed++;
      c.errors.push({ record, message: !st ? `No student with admission number ${m.admissionNo}.` : !exam ? `Exam "${m.examId}" is not set up in Raahi.` : `Subject "${m.subject}" is not set up in Raahi.` });
      continue;
    }
    const bad = Object.entries(m.components).find(([id, v]) => {
      const comp = exam.components.find((x) => x.id === id);
      return !comp || (v != null && (v < 0 || v > comp.max));
    });
    if (bad) {
      c.failed++;
      c.errors.push({ record, message: `Marks for "${bad[0]}" are not valid for ${exam.name}.` });
      continue;
    }
    const classId = classIdOfStudent(st);
    const sheet = await MarksSheetModel.findOne({ institutionId, key: `${exam.key}~${classId}~${sub.key}` });
    const entry = await MarkEntryModel.findOne({ institutionId, examId: exam.key, subjectId: sub.key, studentId: st.studentId });
    if (!entry) {
      if (sheet?.status === 'locked') {
        c.skipped++;
        continue;
      }
      await MarkEntryModel.create({ institutionId, examId: exam.key, subjectId: sub.key, classId, studentId: st.studentId, components: m.components, code: m.code ?? null, source: 'synced', updatedByName: sourceName, syncedComponents: m.components });
      c.added++;
      continue;
    }
    const last = (entry.syncedComponents ?? {}) as Record<string, number | null>;
    const cur = (entry.components ?? {}) as Record<string, number | null>;
    const next = { ...cur };
    let applied = 0;
    for (const [id, schoolV] of Object.entries(m.components)) {
      const prev = last[id];
      if (schoolV === prev || schoolV === cur[id]) continue;
      const raahiChanged = prev === undefined ? entry.source !== 'synced' && cur[id] != null : cur[id] !== prev;
      if (sheet?.status === 'locked' || raahiChanged) {
        const comp = exam.components.find((x) => x.id === id);
        await openConflict({
          institutionId,
          studentId: st.studentId,
          studentName: st.name,
          classId,
          type: 'marks',
          field: `marks.${id}`,
          label: `${sub.name} · ${exam.name} · ${comp?.label ?? id}${sheet?.status === 'locked' ? ' (locked)' : ''}`,
          subjectId: sub.key,
          examId: exam.key,
          raahiValue: cur[id] == null ? '' : String(cur[id]),
          raahiChangedBy: entry.raahiEditedBy ?? entry.updatedByName ?? 'Raahi',
          raahiChangedAt: entry.raahiEditedAt ?? entry.updatedAt ?? undefined,
          schoolValue: schoolV == null ? '' : String(schoolV),
          schoolChangedBy: m.changedBy,
        });
        c.conflicts++;
      } else {
        next[id] = schoolV;
        applied++;
      }
    }
    entry.syncedComponents = { ...last, ...m.components };
    if (applied) {
      entry.components = next;
      entry.source = 'synced';
      entry.updatedByName = sourceName;
      c.updated++;
    }
    entry.markModified('syncedComponents');
    entry.markModified('components');
    await entry.save();
    if (applied && sheet) {
      const roster = await StudentModel.find({ institutionId, class: st.class, section: st.section, status: 'active' }).select('studentId').lean();
      const entries = await MarkEntryModel.find({ institutionId, examId: exam.key, subjectId: sub.key, studentId: { $in: roster.map((x) => x.studentId) } }).lean();
      sheet.entered = entries.filter((e) => e.code || entryTotal(e) != null).length;
      if (sheet.status === 'not_started') sheet.status = 'in_progress';
      sheet.marksUpdatedAt = new Date();
      await sheet.save();
    }
  }
}

export function nextSyncAt(frequency: string, from = new Date()) {
  if (frequency === 'manual') return undefined;
  if (frequency === 'realtime') return new Date(+from + 5 * 60_000);
  if (frequency === 'hourly') return new Date(+from + 60 * 60_000);
  // daily: 02:00 India time (20:30 UTC the day before)
  const d = new Date(from);
  d.setUTCHours(20, 30, 0, 0);
  if (d <= from) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

/** Runs one sync for a connected school and records the run. */
export async function runSync(institutionId: string, trigger: 'scheduled' | 'manual' | 'file_drop', startedBy?: string, adapterOverride?: SyncAdapter) {
  const conn = (await IntegrationConnectionModel.findOne({ institutionId }).select('+credentials')) as IntegrationConnectionDoc | null;
  if (!conn) throw new Error('not connected');
  const school = await InstitutionModel.findById(institutionId).lean();
  const startedAt = new Date();
  let counts: SyncCounts;
  try {
    const adapter = adapterOverride ?? adapterFor(conn, decryptJson<Credentials>(conn.credentials), school?.institutionCode ?? '', institutionId);
    const data = await adapter.fetch(conn.entities);
    counts = await applyRemote(institutionId, data, { classMap: (conn.classMap ?? {}) as Record<string, string>, entities: conn.entities, sourceName: conn.displayName });
  } catch (err) {
    logger.warn({ institutionId, err: (err as Error).message }, 'Sync failed');
    counts = { added: 0, updated: 0, skipped: 0, failed: 1, conflicts: 0, errors: [{ record: 'connection', message: 'Could not read from the school system. Check the connection and try again.' }], preview: [], unchanged: 0, classes: 0, teachers: 0, marks: 0 };
  }
  const status = counts.errors.some((e) => e.record === 'connection') ? 'failed' : counts.failed ? 'partial' : 'ok';
  const run = await SyncRunModel.create({
    institutionId,
    startedAt,
    finishedAt: new Date(),
    trigger,
    added: counts.added,
    updated: counts.updated,
    skipped: counts.skipped,
    failed: counts.failed,
    conflicts: counts.conflicts,
    errors: counts.errors.slice(0, 200),
  });
  conn.lastSyncAt = new Date();
  conn.lastSyncStatus = status;
  conn.status = status === 'failed' ? 'error' : 'connected';
  conn.nextSyncAt = nextSyncAt(conn.frequency);
  await conn.save();
  const open = await SyncConflictModel.countDocuments({ institutionId, status: 'open' });
  await logActivity(
    { system: conn.displayName, institutionId },
    {
      category: 'sync',
      action: `${trigger === 'manual' ? 'Manual' : 'Scheduled'} sync finished: ${counts.added} added, ${counts.updated} updated, ${counts.failed} failed, ${open} conflicts waiting`,
      target: startedBy ? `Started by ${startedBy}` : 'Integrations',
    },
  );
  if (counts.conflicts) {
    await notify(institutionId, { title: `${open} sync conflicts need review`, body: 'The school system and Raahi disagree on some values. Nothing has been overwritten.', link: '/institution/integrations/conflicts' });
  }
  return run;
}

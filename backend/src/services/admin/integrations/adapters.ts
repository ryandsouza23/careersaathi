/**
 * Read-only adapters for a school's own system. Raahi only ever reads: no adapter has a write method.
 * - mock: demo data derived from the school's current records (VOICE_PROVIDER-style "mock://" URL).
 * - rest: a generic REST API (GET {apiUrl}/students, /classes, /teachers, /subjects, /exams, /marks,
 *   bearer API key). Field names are mapped with the connection's fieldMap.
 * - file: a scheduled CSV drop in STORAGE_DIR/drops/<schoolCode>/ (students.csv, marks.csv).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env, isProduction } from '../../../config/environment';
import { StudentModel } from '../../../models';

export interface RemoteStudent {
  externalId: string;
  admissionNo: string;
  name?: string;
  /** Class as the school system names it, e.g. "X-A". */
  remoteClass?: string;
  dob?: string;
  gender?: string;
  guardianName?: string;
  guardianMobile?: string;
  guardianEmail?: string;
  stream?: string;
  changedBy?: string;
  changedAt?: string;
}

export interface RemoteMark {
  admissionNo: string;
  examId: string;
  subject: string;
  components: Record<string, number | null>;
  code?: 'AB' | 'EX' | 'ML' | null;
  changedBy?: string;
  changedAt?: string;
}

export interface RemoteData {
  students: RemoteStudent[];
  classes: string[];
  teachers: { name: string; email?: string }[];
  subjects: string[];
  exams: { id: string; name: string }[];
  marks: RemoteMark[];
}

export interface TestResult {
  ok: boolean;
  checks: { label: string; ok: boolean; detail?: string }[];
  remoteClasses: string[];
  remoteFields: string[];
}

export interface SyncAdapter {
  test(): Promise<TestResult>;
  fetch(entities: string[]): Promise<RemoteData>;
}

export interface Credentials {
  apiUrl?: string;
  apiKey?: string;
}

const ROMAN: Record<string, string> = { '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V', '6': 'VI', '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X', '11': 'XI', '12': 'XII' };
export const remoteClassFor = (classId: string) => {
  const [g, s] = classId.split('-');
  return `${ROMAN[g ?? ''] ?? g}-${s}`;
};

// ---------------------------------------------------------------- Mock (demo)

/**
 * Demo school system. Mirrors the school's own students (as last synced), plus one new student and one
 * whose class is not mapped, so a first sync shows "added", "failed" and the per-record error list.
 */
export class MockAdapter implements SyncAdapter {
  constructor(private institutionId: string) {}

  async test(): Promise<TestResult> {
    const n = await StudentModel.countDocuments({ institutionId: this.institutionId, status: 'active' });
    const classes = await this.classes();
    return {
      ok: true,
      checks: [
        { label: 'Reach the school system', ok: true },
        { label: 'Access approved', ok: true },
        { label: 'Read-only access confirmed', ok: true, detail: 'Raahi cannot change anything in your school system.' },
        { label: `Found ${n} students in ${classes.length - 1} classes`, ok: true },
      ],
      remoteClasses: classes,
      remoteFields: ['adm_no', 'full_name', 'cls', 'sec', 'dob', 'gender', 'guardian_name', 'guardian_phone', 'guardian_email', 'house'],
    };
  }

  private async classes() {
    const rows = await StudentModel.distinct('class', { institutionId: this.institutionId, status: 'active' });
    const sections = ['A', 'B', 'C', 'D'];
    return [...rows.flatMap((g) => sections.map((s) => remoteClassFor(`${g}-${s}`))), 'XI-E'];
  }

  async fetch(): Promise<RemoteData> {
    const local = await StudentModel.find({ institutionId: this.institutionId, status: 'active' }).lean();
    const students: RemoteStudent[] = local.map((s) => {
      const v = (s.syncedValues ?? {}) as Record<string, string | undefined>;
      return {
        externalId: s.externalId ?? `erp-${s.admissionNo ?? s.studentCode}`,
        admissionNo: s.admissionNo ?? s.studentCode,
        name: v.name ?? s.name,
        remoteClass: remoteClassFor(`${v.class ?? s.class}-${v.section ?? s.section ?? 'A'}`),
        dob: v.dob ?? s.dob ?? undefined,
        gender: v.gender ?? s.gender ?? undefined,
        guardianName: v.guardianName ?? s.guardianName ?? undefined,
        guardianMobile: v.guardianMobile ?? s.guardianMobile ?? undefined,
        guardianEmail: v.guardianEmail ?? s.guardianEmail ?? undefined,
        changedBy: 'ERP: admissions',
      };
    });
    students.push(
      { externalId: 'erp-0998', admissionNo: '0998', name: 'Aditya Kumar', remoteClass: 'X-B', dob: '2011-02-17', gender: 'male', guardianName: 'Ravi Kumar', guardianMobile: '+919845000998', changedBy: 'ERP: admissions' },
      { externalId: 'erp-0999', admissionNo: '0999', name: 'Meghna Rao', remoteClass: 'XI-E', changedBy: 'ERP: admissions' },
    );
    return { students, classes: await this.classes(), teachers: [], subjects: [], exams: [], marks: [] };
  }
}

// ---------------------------------------------------------------- REST

/** Production refuses plain HTTP and private or local addresses (the server must not be pointed at itself). */
export function checkApiUrl(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'Enter the full API address, starting with https://';
  }
  if (!['https:', 'http:'].includes(u.protocol)) return 'The API address must start with https://';
  if (isProduction) {
    if (u.protocol !== 'https:') return 'The API address must start with https://';
    const h = u.hostname;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.endsWith('.internal') || h === '[::1]') {
      return 'That address is not reachable from Raahi. Use your school system’s public API address.';
    }
  }
  return null;
}

const asList = (body: unknown): Record<string, unknown>[] => {
  const b = body as { data?: unknown } | unknown[];
  const list = Array.isArray(b) ? b : Array.isArray((b as { data?: unknown })?.data) ? ((b as { data: unknown[] }).data) : [];
  return list.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
};

export class RestAdapter implements SyncAdapter {
  constructor(private creds: Credentials, private fieldMap: Record<string, string> = {}) {}

  private async get(resource: string) {
    const res = await fetch(`${this.creds.apiUrl!.replace(/\/$/, '')}/${resource}`, {
      headers: { Authorization: `Bearer ${this.creds.apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    return res;
  }

  /** remote record → our field names, using fieldMap (remote field → Raahi field). */
  private map(r: Record<string, unknown>) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(r)) {
      const target = this.fieldMap[k] ?? k;
      if (v != null) out[target] = String(v);
    }
    return out;
  }

  async test(): Promise<TestResult> {
    const checks: TestResult['checks'] = [];
    const bad = checkApiUrl(this.creds.apiUrl ?? '');
    if (bad) return { ok: false, checks: [{ label: 'Reach the school system', ok: false, detail: bad }], remoteClasses: [], remoteFields: [] };
    let res: Response;
    try {
      res = await this.get('students');
    } catch {
      return { ok: false, checks: [{ label: 'Reach the school system', ok: false, detail: 'We could not reach that address. Check it and try again.' }], remoteClasses: [], remoteFields: [] };
    }
    checks.push({ label: 'Reach the school system', ok: true });
    if (res.status === 401 || res.status === 403) {
      checks.push({ label: 'Key accepted', ok: false, detail: 'The school system rejected this key. Copy it again from your ERP settings page.' });
      return { ok: false, checks, remoteClasses: [], remoteFields: [] };
    }
    if (!res.ok) {
      checks.push({ label: 'Read students', ok: false, detail: `The school system answered with an error (${res.status}).` });
      return { ok: false, checks, remoteClasses: [], remoteFields: [] };
    }
    const students = asList(await res.json().catch(() => null));
    checks.push({ label: 'Key accepted', ok: true });
    checks.push({ label: 'Read-only access confirmed', ok: true, detail: 'Raahi only reads from your school system.' });
    let classes: string[] = [];
    try {
      const c = await this.get('classes');
      if (c.ok) classes = asList(await c.json()).map((x) => String(x.name ?? x.id ?? '')).filter(Boolean);
    } catch {
      /* optional */
    }
    if (!classes.length) classes = [...new Set(students.map((s) => this.map(s)).map((s) => (s.remoteClass ?? (s.class && s.section ? `${s.class}-${s.section}` : s.class)) ?? '').filter(Boolean))];
    checks.push({ label: `Found ${students.length} students in ${classes.length} classes`, ok: true });
    return { ok: true, checks, remoteClasses: classes, remoteFields: Object.keys(students[0] ?? {}) };
  }

  async fetch(entities: string[]): Promise<RemoteData> {
    const out: RemoteData = { students: [], classes: [], teachers: [], subjects: [], exams: [], marks: [] };
    const read = async (resource: string) => {
      const res = await this.get(resource);
      if (!res.ok) throw new Error(`${resource}: HTTP ${res.status}`);
      return asList(await res.json());
    };
    if (entities.includes('students')) {
      out.students = (await read('students')).map((raw) => {
        const s = this.map(raw);
        return {
          externalId: s.externalId ?? s.id ?? s.admissionNo ?? '',
          admissionNo: s.admissionNo ?? '',
          name: s.name,
          remoteClass: s.remoteClass ?? (s.class && s.section ? `${s.class}-${s.section}` : s.class),
          dob: s.dob,
          gender: s.gender?.toLowerCase(),
          guardianName: s.guardianName,
          guardianMobile: s.guardianMobile,
          guardianEmail: s.guardianEmail,
          stream: s.stream,
          changedBy: s.changedBy ?? s.updatedBy,
          changedAt: s.changedAt ?? s.updatedAt,
        };
      });
    }
    if (entities.includes('classes')) out.classes = (await read('classes')).map((c) => String(c.name ?? c.id ?? ''));
    if (entities.includes('teachers')) out.teachers = (await read('teachers')).map((t) => ({ name: String(t.name ?? ''), email: t.email ? String(t.email) : undefined }));
    if (entities.includes('subjects')) out.subjects = (await read('subjects')).map((t) => String(t.name ?? ''));
    if (entities.includes('exams')) out.exams = (await read('exams')).map((e) => ({ id: String(e.id ?? e.name), name: String(e.name ?? e.id) }));
    if (entities.includes('marks')) {
      out.marks = (await read('marks')).map((m) => ({
        admissionNo: String(m.admissionNo ?? m.adm_no ?? ''),
        examId: String(m.examId ?? m.exam ?? ''),
        subject: String(m.subject ?? ''),
        components: (m.components as Record<string, number | null>) ?? {},
        code: (m.code as RemoteMark['code']) ?? null,
        changedBy: m.changedBy ? String(m.changedBy) : undefined,
        changedAt: m.changedAt ? String(m.changedAt) : undefined,
      }));
    }
    return out;
  }
}

// ---------------------------------------------------------------- Scheduled file drop

/** Minimal RFC 4180 CSV parser (quoted fields, commas and newlines inside quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  const keys = head.map((h) => h.trim().replace(/^﻿/, ''));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

export class FileDropAdapter implements SyncAdapter {
  constructor(private schoolCode: string, private fieldMap: Record<string, string> = {}) {}

  private dir() {
    return path.resolve(env.STORAGE_DIR, 'drops', this.schoolCode);
  }

  private async read(name: string) {
    try {
      return parseCsv(await fs.readFile(path.join(this.dir(), name), 'utf8')).map((r) =>
        Object.fromEntries(Object.entries(r).map(([k, v]) => [this.fieldMap[k] ?? k, v])),
      );
    } catch {
      return null;
    }
  }

  async test(): Promise<TestResult> {
    const students = await this.read('students.csv');
    if (!students) {
      return {
        ok: false,
        checks: [{ label: 'Found the export file', ok: false, detail: `No students.csv yet in the school's drop folder (drops/${this.schoolCode}/). Ask your system to export there.` }],
        remoteClasses: [],
        remoteFields: [],
      };
    }
    const classes = [...new Set(students.map((s) => s.remoteClass ?? (s.class && s.section ? `${s.class}-${s.section}` : '')).filter(Boolean))];
    return {
      ok: true,
      checks: [
        { label: 'Found the export file', ok: true },
        { label: 'Read-only access confirmed', ok: true, detail: 'Raahi only reads the files your system drops.' },
        { label: `Found ${students.length} students in ${classes.length} classes`, ok: true },
      ],
      remoteClasses: classes,
      remoteFields: Object.keys(students[0] ?? {}),
    };
  }

  async fetch(entities: string[]): Promise<RemoteData> {
    const out: RemoteData = { students: [], classes: [], teachers: [], subjects: [], exams: [], marks: [] };
    if (entities.includes('students')) {
      out.students = ((await this.read('students.csv')) ?? []).map((s) => ({
        externalId: s.externalId ?? s.admissionNo ?? '',
        admissionNo: s.admissionNo ?? '',
        name: s.name,
        remoteClass: s.remoteClass ?? (s.class && s.section ? `${s.class}-${s.section}` : s.class),
        dob: s.dob || undefined,
        gender: s.gender?.toLowerCase() || undefined,
        guardianName: s.guardianName || undefined,
        guardianMobile: s.guardianMobile || undefined,
        guardianEmail: s.guardianEmail || undefined,
        changedBy: 'School export file',
      }));
      out.classes = [...new Set(out.students.map((s) => s.remoteClass ?? '').filter(Boolean))];
    }
    if (entities.includes('marks')) {
      out.marks = ((await this.read('marks.csv')) ?? []).map((m) => ({
        admissionNo: m.admissionNo ?? '',
        examId: m.examId ?? '',
        subject: m.subject ?? '',
        components: Object.fromEntries(Object.entries(m).filter(([k]) => k.startsWith('c_')).map(([k, v]) => [k.slice(2), v === '' ? null : Number(v)])),
        code: (['AB', 'EX', 'ML'].includes(m.code ?? '') ? m.code : null) as RemoteMark['code'],
        changedBy: 'School export file',
      }));
    }
    return out;
  }
}

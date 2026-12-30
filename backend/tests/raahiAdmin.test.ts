/** Raahi: integrations and the conflict rule, consent, signed uploads, promotion and the other screens. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ConsentRecordModel,
  IntegrationConnectionModel,
  MarkEntryModel,
  MarksSheetModel,
  StudentModel,
  SyncConflictModel,
} from '../src/models';
import type { RemoteData, SyncAdapter } from '../src/services/admin/integrations/adapters';
import { runSync } from '../src/services/admin/integrations/syncEngine';
import { sentMessages } from '../src/services/messagingService';
import { ADMIN, AISHA, api, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

const TEACHER = 'teacher@nexus.example';
const COUNSELLOR = 'counsellor@nexus.example';

describe('screens load in the frontend shape', () => {
  it('structure, dashboard, badges, notifications', async () => {
    const admin = await as(ADMIN);
    const s = (await admin.get('/api/admin/structure')).body.data;
    expect(s.profile).toMatchObject({ code: '123', board: 'CBSE', academicYear: '2026-27', onboardingComplete: true });
    expect(s.profile.phone).toContain('•');
    expect(s.classes).toHaveLength(20);
    expect(s.classes.find((c: any) => c.id === '10-A').studentCount).toBe(40);
    expect(s.subjects).toHaveLength(14);
    expect(s.exams).toHaveLength(5);
    expect(s.currentExamId).toBe('ex-hy-2627');
    expect(s.scale.bands[0]).toMatchObject({ grade: 'A1' });
    expect(s.staff.find((x: any) => x.email === 'teacher@nexus.example').assignments).toHaveLength(4);

    const d = (await admin.get('/api/admin/dashboard')).body.data;
    expect(d.totals.students).toBeGreaterThan(140);
    expect(d.totals.conflicts).toBe(13);
    expect(d.totals.marksProgress.examName).toBe('Half-Yearly');
    expect(d.clusters).toHaveLength(6);
    expect(d.nextSteps).toHaveLength(5);
    expect(d.sync.providerName).toBe('Nexus School ERP');

    const b = (await admin.get('/api/admin/badges')).body.data;
    expect(b).toMatchObject({ conflicts: 13, unmatchedDocuments: 4 });
    expect(b.marksToReview).toBeGreaterThan(0);

    const n = (await admin.get('/api/admin/notifications')).body.data;
    expect(n.some((x: any) => !x.read)).toBe(true);
    await admin.post('/api/admin/notifications/read');
    expect((await admin.get('/api/admin/notifications')).body.data.every((x: any) => x.read)).toBe(true);

    const teacherDash = (await (await as(TEACHER)).get('/api/admin/dashboard')).body.data;
    expect(teacherDash.totals.conflicts).toBe(0);
    expect(teacherDash.nextSteps.every((x: any) => x.to.startsWith('/institution/marks/entry/'))).toBe(true);
    expect((await (await as(TEACHER)).get('/api/admin/badges')).body.data.conflicts).toBe(0);
  });

  it('student sub-resources, notes, bookings, assessments, reports, templates, activity', async () => {
    const admin = await as(ADMIN);
    const results = (await admin.get(`/api/admin/students/${AISHA}/results`)).body.data;
    expect(results.map((r: any) => r.examId)).toEqual(['ex-fn-2526', 'ex-ut1-2627', 'ex-hy-2627']);
    expect(results[0]).toMatchObject({ status: 'locked' });
    expect(results[0].rank).toBeGreaterThan(0);
    expect((await admin.get(`/api/admin/students/${AISHA}/matches`)).body.data[0]).toMatchObject({ source: 'ai_generated' });
    expect((await admin.get(`/api/admin/students/${AISHA}/assessments`)).body.data[0]).toMatchObject({ assessmentId: 'as-1', status: 'completed' });

    const c = await as(COUNSELLOR);
    const note = await c.post(`/api/admin/students/${AISHA}/notes`, { text: 'Talked about biotech internships.', followUpDue: '2026-12-30' });
    expect(note.body.data).toMatchObject({ authorName: 'Farah Khan', authorRole: 'counsellor', followUp: { due: '2026-12-30', done: false } });
    expect((await c.put(`/api/admin/notes/${note.body.data.id}`, { done: true })).body.data.followUp.done).toBe(true);
    expect((await c.get('/api/admin/followups')).body.data.some((n: any) => n.studentName === 'Aisha Sharma')).toBe(true);
    const past = await c.post('/api/admin/bookings', { studentId: AISHA, at: '2020-01-01T10:00:00Z', mode: 'in_person' });
    expect(past.status).toBe(400);
    const booked = await c.post('/api/admin/bookings', { studentId: AISHA, at: new Date(Date.now() + 86_400_000).toISOString(), mode: 'voice_ai', purpose: 'Check in' });
    expect(booked.body.data).toMatchObject({ withName: 'CareerSaathi voice AI', classId: '10-A', status: 'scheduled' });

    const assessments = (await admin.get('/api/admin/assessments')).body.data;
    expect(assessments[0]).toMatchObject({ id: 'as-1', name: 'Interest Explorer' });
    expect(assessments[0].assigned).toBeGreaterThan(0);
    const results1 = (await admin.get('/api/admin/assessments/as-1/results')).body.data;
    expect(results1.find((r: any) => r.studentId === AISHA)).toMatchObject({ status: 'completed' });

    const report = (await admin.post('/api/admin/reports/preview', { type: 'class_marks', filters: { grade: '10', section: 'A', examId: 'ex-ut1-2627' } })).body.data;
    expect(report.columns[0]).toBe('Student');
    expect(report.rows).toHaveLength(40);
    const list = (await admin.post('/api/admin/reports/preview', { type: 'student_list' })).body.data;
    expect(list.rows.every((r: any[]) => r[4] === '—' || String(r[4]).includes('•'))).toBe(true);

    const tpl = await c.post('/api/admin/templates', { name: 'Thanks', channel: 'sms', body: 'Thank you {guardian}.' });
    expect(tpl.status).toBe(201);
    const ann = await c.post('/api/admin/announcements', { title: 'Career fair', body: 'Friday in the hall.', audience: { grades: ['12'], sections: ['A', 'B', 'C', 'D'] }, channels: ['portal'] });
    expect(ann.body.data.recipients).toBe(await StudentModel.countDocuments({ class: '12', status: 'active' }));
    const log = (await admin.get('/api/admin/activity')).body.data;
    expect(log[0]).toMatchObject({ actorName: 'Farah Khan', category: 'settings' });
    // Counselling note text never goes into the activity log.
    expect(log.some((x: any) => x.action.includes('biotech'))).toBe(false);
  });

  it('settings: classes, subjects, staff, mappings, onboarding', async () => {
    const admin = await as(ADMIN);
    expect((await admin.delete('/api/admin/classes/10-A')).body.error.code).toBe('CLASS_HAS_STUDENTS');
    const added = await admin.post('/api/admin/classes', { grade: '8', section: 'E' });
    expect(added.body.data.some((c: any) => c.id === '8-E')).toBe(true);
    expect((await admin.post('/api/admin/classes', { grade: '8', section: 'E' })).status).toBe(409);
    expect((await admin.delete('/api/admin/classes/8-E')).status).toBe(200);
    const subjects = await admin.post('/api/admin/subjects', { name: 'Computer Science', grades: ['11', '12'], streams: ['Science'] });
    expect(subjects.body.data.find((s: any) => s.name === 'Computer Science').id).toBe('comput');
    const staff = (await admin.get('/api/admin/structure')).body.data.staff;
    const me = staff.find((s: any) => s.email === ADMIN);
    expect((await admin.put(`/api/admin/staff/${me.id}`, { role: 'instructor' })).body.error.code).toBe('SELF_ROLE');
    await admin.put('/api/admin/mappings/students', { 'Adm No': 'admissionNo' });
    expect((await admin.get('/api/admin/mappings/students')).body.data).toEqual({ 'Adm No': 'admissionNo' });
    expect((await admin.get('/api/admin/onboarding')).body.data).toMatchObject({ completed: true, board: 'CBSE' });
  });
});

describe('integrations and the conflict rule', () => {
  it('tests with the demo system, previews and connects (first sync runs)', async () => {
    const admin = await as(ADMIN);
    // The seeded (demo) connection: a manual sync adds the one new student and reports the unmapped one.
    const first = await admin.post('/api/admin/integrations/sync');
    expect(first.body.data).toMatchObject({ trigger: 'manual', added: 1, failed: 1 });
    expect(await StudentModel.exists({ admissionNo: '0998', dataSource: 'synced' })).toBeTruthy();
    // Disconnecting keeps every record already synced.
    await admin.delete('/api/admin/integrations');
    expect(await StudentModel.exists({ admissionNo: '0998' })).toBeTruthy();
    expect((await admin.get('/api/admin/integrations')).body.data.connection).toBeNull();

    const keyMissing = await admin.post('/api/admin/integrations/test', { providerId: 'rest-erp' });
    expect(keyMissing.status).toBe(400);
    const soon = await admin.post('/api/admin/integrations/test', { providerId: 'oauth-suite' });
    expect(soon.body.data.ok).toBe(false);
    const connectFirst = await admin.post('/api/admin/integrations/connect', { providerId: 'rest-erp', entities: ['students'], frequency: 'daily' });
    expect(connectFirst.body.error.code).toBe('TEST_FIRST');

    const test = await admin.post('/api/admin/integrations/test', { providerId: 'rest-erp', apiUrl: 'mock://nexus', apiKey: 'demo-key-123' });
    expect(test.body.data.ok).toBe(true);
    expect(test.body.data.remoteClasses).toContain('X-A');
    const classMap = Object.fromEntries(test.body.data.remoteClasses.filter((c: string) => c !== 'XI-E').map((c: string) => {
      const roman: Record<string, string> = { VIII: '8', IX: '9', X: '10', XI: '11', XII: '12' };
      const [r, s] = c.split('-');
      return [c, `${roman[r!]}-${s}`];
    }));
    const preview = await admin.post('/api/admin/integrations/preview', { classMap, entities: ['students'] });
    expect(preview.body.data.students).toMatchObject({ add: 0, update: 0 }); // already in step; 0999's class is unmapped
    expect(preview.body.data.students.unchanged).toBeGreaterThan(140);
    const conn = await admin.post('/api/admin/integrations/connect', { providerId: 'rest-erp', displayName: 'Nexus ERP', entities: ['students'], frequency: 'daily', classMap });
    expect(conn.status).toBe(201);
    expect(conn.body.data).toMatchObject({ displayName: 'Nexus ERP', direction: 'read_only', lastSyncStatus: 'partial' });
    expect(JSON.stringify(conn.body.data)).not.toMatch(/demo-key-123|credentials/);
    const stored = await IntegrationConnectionModel.findOne().select('+credentials').lean();
    expect(stored?.credentials ?? '').not.toContain('demo-key-123');
    const runs = (await admin.get('/api/admin/integrations/runs')).body.data;
    expect(runs[0]).toMatchObject({ trigger: 'manual', added: 0, failed: 1 });
    expect(runs[0].errors[0].message).toMatch(/XI-E/);
  });

  it('never silently overwrites a value edited in Raahi; school-only changes apply', async () => {
    const admin = await as(ADMIN);
    const st = (await StudentModel.findOne({ dataSource: 'synced', class: '9', guardianName: { $exists: true } }).lean())!;
    // Raahi edits the guardian name.
    await admin.put(`/api/admin/students/${st.studentId}`, { guardianName: 'Edited In Raahi' });

    const school = (overrides: Record<string, string>): SyncAdapter => ({
      test: async () => ({ ok: true, checks: [], remoteClasses: [], remoteFields: [] }),
      fetch: async (): Promise<RemoteData> => ({
        students: [{ externalId: st.externalId!, admissionNo: st.admissionNo!, name: st.name, remoteClass: `IX-${st.section}`, dob: st.dob ?? undefined, guardianName: st.guardianName ?? undefined, guardianEmail: st.guardianEmail ?? undefined, ...overrides, changedBy: 'ERP: front office' }],
        classes: [], teachers: [], subjects: [], exams: [], marks: [],
      }),
    });
    const conn = await IntegrationConnectionModel.findOne();
    conn!.classMap = { [`IX-${st.section}`]: `9-${st.section}` };
    conn!.markModified('classMap');
    await conn!.save();
    const institutionId = String(conn!.institutionId);

    // The school changes the same field AND the email: email applies, the name conflicts.
    const run = await runSync(institutionId, 'manual', 'test', school({ guardianName: 'Changed At School', guardianEmail: 'new.parent@example.com' }));
    expect(run).toMatchObject({ updated: 1, conflicts: 1 });
    const after = (await StudentModel.findOne({ studentId: st.studentId }).lean())!;
    expect(after.guardianName).toBe('Edited In Raahi');
    expect(after.guardianEmail).toBe('new.parent@example.com');
    const conflict = await SyncConflictModel.findOne({ studentId: st.studentId, field: 'guardianName', status: 'open' }).lean();
    expect(conflict).toMatchObject({ raahiValue: 'Edited In Raahi', schoolValue: 'Changed At School', raahiChangedBy: 'Meera Nair', schoolChangedBy: 'ERP: front office' });

    // Same data again: nothing new happens.
    const again = await runSync(institutionId, 'manual', 'test', school({ guardianName: 'Changed At School', guardianEmail: 'new.parent@example.com' }));
    expect(again).toMatchObject({ updated: 0, conflicts: 0 });
    expect(await SyncConflictModel.countDocuments({ studentId: st.studentId, status: 'open' })).toBe(1);

    // Admin takes the school's value.
    const res = await admin.post('/api/admin/integrations/conflicts/resolve', { ids: [String(conflict!._id)], choice: 'school', note: 'Checked with the parent' });
    expect(res.body.data.done).toBe(1);
    expect((await StudentModel.findOne({ studentId: st.studentId }).lean())!.guardianName).toBe('Changed At School');
    const resolved = (await admin.get('/api/admin/integrations/conflicts')).body.data.find((x: any) => x.id === String(conflict!._id));
    expect(resolved.resolution).toMatchObject({ choice: 'school', note: 'Checked with the parent', by: 'Meera Nair' });
  });

  it('locked marks are never overwritten by a sync', async () => {
    const conn = (await IntegrationConnectionModel.findOne())!;
    const sheet = (await MarksSheetModel.findOne({ examId: 'ex-ut1-2627', status: 'locked', subjectId: 'eng' }).lean())!;
    const entry = (await MarkEntryModel.findOne({ examId: 'ex-ut1-2627', subjectId: 'eng', classId: sheet.classId, code: null }).lean())!;
    const st = (await StudentModel.findOne({ studentId: entry.studentId }).lean())!;
    const before = (entry.components as any).th as number;
    const schoolValue = before === 25 ? 24 : before + 1;
    await runSync(String(conn.institutionId), 'manual', 'test', {
      test: async () => ({ ok: true, checks: [], remoteClasses: [], remoteFields: [] }),
      fetch: async () => ({ students: [], classes: [], teachers: [], subjects: [], exams: [], marks: [{ admissionNo: st.admissionNo!, examId: 'ex-ut1-2627', subject: 'English', components: { th: schoolValue } }] }),
    });
    conn.entities = ['students', 'marks'];
    await conn.save();
    await runSync(String(conn.institutionId), 'manual', 'test', {
      test: async () => ({ ok: true, checks: [], remoteClasses: [], remoteFields: [] }),
      fetch: async () => ({ students: [], classes: [], teachers: [], subjects: [], exams: [], marks: [{ admissionNo: st.admissionNo!, examId: 'ex-ut1-2627', subject: 'English', components: { th: schoolValue } }] }),
    });
    expect(((await MarkEntryModel.findOne({ _id: entry._id }).lean())!.components as any).th).toBe(before);
    const c = await SyncConflictModel.findOne({ studentId: st.studentId, field: 'marks.th', examId: 'ex-ut1-2627', status: 'open' }).lean();
    expect(c).toMatchObject({ raahiValue: String(before), schoolValue: String(schoolValue) });
    expect(c!.label).toMatch(/locked/);
  });
});

describe('consent', () => {
  it('sends requests (skipping students who consented) and records the guardian’s answer', async () => {
    const admin = await as(ADMIN);
    const pending = (await StudentModel.findOne({ consentStatus: 'not_sent', status: 'active', guardianMobile: { $exists: true } }).lean())!;
    const res = await admin.post('/api/admin/consent/send', { studentIds: [pending.studentId, AISHA], channel: 'sms' });
    expect(res.body.data).toEqual({ sent: 1, skipped: 1 });
    const msg = [...sentMessages()].reverse().find((m) => m.to === pending.guardianMobile)!;
    const token = decodeURIComponent(msg.text.match(/\/consent\/([^\s]+)/)![1]!);
    const answer = await api().post(`/api/consent/${token}`).send({ decision: 'accepted', guardianName: pending.guardianName });
    expect(answer.status).toBe(200);
    const rec = (await ConsentRecordModel.findOne({ studentId: pending.studentId }).lean())!;
    expect(rec).toMatchObject({ status: 'accepted', respondedBy: pending.guardianName, method: 'link (sms)', textVersion: 'v1-2026-11' });
    expect(rec.history.map((h) => h.status)).toEqual(['sent', 'accepted']);
    expect((await StudentModel.findOne({ studentId: pending.studentId }).lean())!.consentStatus).toBe('accepted');
    // The link works once.
    expect((await api().post(`/api/consent/${token}`).send({ decision: 'declined' })).status).toBe(404);
  });

  it('assessments are only assigned to students with parental consent', async () => {
    const admin = await as(ADMIN);
    const res = await admin.post('/api/admin/assessments/as-3/assign', { grades: ['11'], sections: ['A', 'B', 'C', 'D'], dueDate: '2027-02-15' });
    const noConsent = await StudentModel.countDocuments({ class: '11', status: 'active', consentStatus: { $ne: 'accepted' } });
    expect(res.body.data.skippedNoConsent).toBe(noConsent);
  });
});

describe('signed uploads', () => {
  it('uploads a PDF through a signed URL, attaches it, and downloads it with a short-lived link', async () => {
    const admin = await as(ADMIN);
    const bad = await admin.post('/api/admin/uploads', { purpose: 'document', files: [{ name: 'virus.exe', sizeKb: 10, mime: 'application/x-msdownload' }] });
    expect(bad.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const links = (await admin.post('/api/admin/uploads', { purpose: 'document', files: [{ name: '0024_certificate.pdf', sizeKb: 1, mime: 'application/pdf' }] })).body.data;
    expect(links[0].uploadUrl).toMatch(/^\/api\/uploads\/[a-f0-9]{24}\?exp=\d+&sig=[a-f0-9]{64}$/);

    const fake = await api().put(links[0].uploadUrl).set('Content-Type', 'application/pdf').send(Buffer.from('not a pdf'));
    expect(fake.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const tampered = await api().put(links[0].uploadUrl.replace(/sig=(.)/, (_m: string, c: string) => `sig=${c === '0' ? '1' : '0'}`)).set('Content-Type', 'application/pdf').send(Buffer.from('%PDF-1.4 x'));
    expect(tampered.status).toBe(403);
    const put = await api().put(links[0].uploadUrl).set('Content-Type', 'application/pdf').send(Buffer.from('%PDF-1.4 hello'));
    expect(put.status).toBe(200);

    const up = await admin.post('/api/admin/documents/upload', { files: [{ name: '0024_certificate.pdf', sizeKb: 1, mime: 'application/pdf', uploadId: links[0].uploadId }], type: 'certificate', year: '2026-27' });
    expect(up.body.data).toMatchObject({ matched: 1, unmatched: 0 });
    const doc = up.body.data.documents[0];
    expect(doc).toMatchObject({ studentId: AISHA, matched: true, hasFile: true });
    const link = (await admin.get(`/api/admin/documents/${doc.id}/download`)).body.data;
    const file = await api().get(link.url);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(file.body).toString()).toBe('%PDF-1.4 hello');
    const teacher = await as(TEACHER);
    expect((await teacher.get(`/api/admin/documents/${doc.id}/download`)).status).toBe(200); // Aisha is in 10-A
    expect((await admin.delete(`/api/admin/documents/${doc.id}`)).status).toBe(200);
  });
});

describe('year-end promotion', () => {
  it('needs PROMOTE typed exactly, then promotes and moves Grade 12 to alumni', async () => {
    const admin = await as(ADMIN);
    const preview = (await admin.get('/api/admin/promotion/preview')).body.data;
    expect(preview.moves.find((m: any) => m.from === 'Grade 12').to).toBe('Alumni');
    expect((await admin.post('/api/admin/promotion/confirm', { confirmText: 'promote' })).status).toBe(400);
    const grade12 = await StudentModel.countDocuments({ class: '12', status: 'active' });
    const held = preview.held.map((h: any) => h.studentId);
    const res = await admin.post('/api/admin/promotion/confirm', { confirmText: 'PROMOTE', holdIds: held });
    expect(res.body.data.alumni).toBe(grade12 - preview.held.filter((h: any) => h.classId.startsWith('12-')).length);
    expect(res.body.data.held).toBe(held.length);
    expect((await StudentModel.findOne({ studentId: AISHA }).lean())!.class).toBe('11');
    expect((await admin.get('/api/admin/structure')).body.data.profile.academicYear).toBe('2027-28');
  });
});

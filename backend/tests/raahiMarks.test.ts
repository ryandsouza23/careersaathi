/** Raahi marks: range checks, the sheet workflow, locked sheets, imports, report cards, publishing. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AcademicRecordModel, ActivityEntryModel, MarkEntryModel, StudentModel } from '../src/models';
import { ADMIN, AISHA, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

const TEACHER = 'teacher@nexus.example';
const SHEET = 'ex-hy-2627~10-C~mat'; // Kavita's, not started in the seed
const url = `/api/admin/marks/sheets/${SHEET}`;

describe('marks entry and validation', () => {
  it('returns the sheet with the class roster and empty entries', async () => {
    const t = await as(TEACHER);
    const res = await t.get(url);
    expect(res.status).toBe(200);
    expect(res.body.data.sheet).toMatchObject({ id: SHEET, status: 'not_started', subjectName: 'Mathematics', teacherName: 'Kavita Rao', entered: 0 });
    expect(res.body.data.students.length).toBe(res.body.data.sheet.total);
    expect(res.body.data.exam.components.map((c: any) => c.id)).toEqual(['th', 'in']);
    expect(res.body.data.entries[0]).toMatchObject({ components: { th: null, in: null }, code: null });
  });

  it('rejects marks above the maximum with a row-level message, and saves partial rows', async () => {
    const t = await as(TEACHER);
    const students = (await t.get(url)).body.data.students;
    const bad = await t.put(url, { entries: [{ studentId: students[0].studentId, components: { th: 85 } }] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('MARKS_OUT_OF_RANGE');
    expect(bad.body.message).toContain(`${students[0].name}: Mathematics Theory marks 85 are above the maximum of 80`);
    expect(bad.body.error.details.rows[0].studentId).toBe(students[0].studentId);

    const ok = await t.put(url, { entries: [{ studentId: students[0].studentId, components: { th: 70 } }] });
    expect(ok.status).toBe(200);
    expect(ok.body.data.sheet).toMatchObject({ status: 'in_progress', entered: 0 }); // internal still missing
    const done = await t.put(url, { entries: [{ studentId: students[0].studentId, components: { in: 18 } }, { studentId: students[1].studentId, code: 'AB' }] });
    expect(done.body.data.sheet.entered).toBe(2);
    const detail = (await t.get(url)).body.data;
    expect(detail.entries[0]).toMatchObject({ components: { th: 70, in: 18 }, total: 88, grade: 'A2', source: 'manual', updatedBy: 'Kavita Rao' });
  });

  it('refuses students from another class', async () => {
    const t = await as(TEACHER);
    const res = await t.put(url, { entries: [{ studentId: AISHA, components: { th: 50 } }] }); // Aisha is in 10-A
    expect(res.status).toBe(400);
  });
});

describe('sheet workflow', () => {
  it('teacher submits only when complete; then cannot edit; admin returns with a reason', async () => {
    const t = await as(TEACHER);
    const early = await t.post(`${url}/submit`);
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('SHEET_INCOMPLETE');

    const students = (await t.get(url)).body.data.students;
    await t.put(url, { entries: students.map((s: any, i: number) => ({ studentId: s.studentId, components: { th: 40 + (i % 30), in: 15 } })) });
    expect((await t.post(`${url}/submit`)).body.data.status).toBe('submitted');
    const locked = await t.put(url, { entries: [{ studentId: students[2].studentId, components: { th: 10 } }] });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('SHEET_SUBMITTED');
    expect((await t.post(`${url}/approve`)).status).toBe(403);

    const admin = await as(ADMIN);
    const noReason = await admin.post(`${url}/return`, {});
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    const back = await admin.post(`${url}/return`, { reason: 'Check row 3' });
    expect(back.body.data.status).toBe('in_progress');
    expect((await t.post(`${url}/submit`)).body.data.status).toBe('submitted');
  });

  it('admin approves and locks; locked marks reach the AI counsellor as academic records', async () => {
    const admin = await as(ADMIN);
    expect((await admin.post(`${url}/lock`)).body.error?.code ?? 'ok').toBe('ok'); // submitted → locked is allowed
    const t = await as(TEACHER);
    const students = (await t.get(url)).body.data.students;
    const rec = await AcademicRecordModel.findOne({ studentId: students[0].studentId, subject: 'Mathematics', assessmentName: 'Half-Yearly' }).lean();
    expect(rec).toMatchObject({ marks: 55, maximumMarks: 100, source: 'Raahi marks (locked)' });
  });

  it('locked sheets: teachers are refused; admins need a reason, which is logged', async () => {
    const t = await as(TEACHER);
    const students = (await t.get(url)).body.data.students;
    const teacherEdit = await t.put(url, { entries: [{ studentId: students[0].studentId, components: { th: 41 } }] });
    expect(teacherEdit.status).toBe(409);
    expect(teacherEdit.body.error.code).toBe('SHEET_LOCKED');

    const admin = await as(ADMIN);
    const noReason = await admin.put(url, { entries: [{ studentId: students[0].studentId, components: { th: 41 } }] });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');
    const withReason = await admin.put(url, { entries: [{ studentId: students[0].studentId, components: { th: 41 } }], reason: 'Re-totalling approved by principal' });
    expect(withReason.status).toBe(200);
    const log = await ActivityEntryModel.findOne({ reason: 'Re-totalling approved by principal' }).lean();
    expect(log).toMatchObject({ category: 'marks', actorName: 'Meera Nair', studentId: students[0].studentId });
    expect(log!.action).toBe('Edited locked mark 55 → 56');
    const rec = await AcademicRecordModel.findOne({ studentId: students[0].studentId, subject: 'Mathematics', assessmentName: 'Half-Yearly' }).lean();
    expect(rec!.marks).toBe(56);
  });

  it('bulk approves submitted sheets and skips the rest', async () => {
    const admin = await as(ADMIN);
    const sheets = (await admin.get('/api/admin/marks/sheets?examId=ex-hy-2627')).body.data;
    const submitted = sheets.filter((s: any) => s.status === 'submitted').map((s: any) => s.id);
    const other = sheets.find((s: any) => s.status === 'in_progress').id;
    const res = await admin.post('/api/admin/marks/bulk', { sheetIds: [...submitted, other], action: 'approve' });
    expect(res.body.data).toEqual({ done: submitted.length, skipped: 1 });
  });
});

describe('imports', () => {
  it('marks import skips locked sheets and sheets the teacher does not own', async () => {
    const t = await as(TEACHER);
    const tenD = await StudentModel.findOne({ class: '10', section: 'D' }).lean();
    const nineA = await StudentModel.findOne({ class: '9', section: 'A' }).lean();
    const lockedRow = (await StudentModel.findOne({ class: '10', section: 'C' }).lean())!;
    const res = await t.post('/api/admin/marks/import', {
      examId: 'ex-hy-2627',
      fileName: 'marks.xlsx',
      rows: [
        { studentId: tenD!.studentId, subjectId: 'mat', components: { th: 60, in: 17 } },
        { studentId: nineA!.studentId, subjectId: 'mat', components: { th: 60, in: 17 } }, // not her class
        { studentId: lockedRow.studentId, subjectId: 'mat', components: { th: 60, in: 17 } }, // locked above
        { studentId: tenD!.studentId, subjectId: 'zzz', components: { th: 60 } }, // unknown subject
      ],
    });
    expect(res.body.data).toMatchObject({ skipped: 2, failed: 1 });
    expect(res.body.data.added + res.body.data.updated).toBe(1);
    const e = await MarkEntryModel.findOne({ studentId: tenD!.studentId, examId: 'ex-hy-2627', subjectId: 'mat' }).lean();
    expect(e).toMatchObject({ source: 'imported', components: { th: 60, in: 17 } });
  });

  it('student import upserts by admission number and re-validates every row', async () => {
    const admin = await as(ADMIN);
    const res = await admin.post('/api/admin/students/import', {
      fileName: 'students.xlsx',
      rows: [
        { admissionNo: '0777', name: 'Tara Menon', class: '9', section: 'b', guardianName: 'Lata Menon', guardianMobile: '98450 12345' },
        { admissionNo: '24', name: 'Aisha Sharma', class: '10', section: 'A', guardianEmail: 'sunita.sharma@example.com' }, // existing → update
        { admissionNo: '0085', name: "Ryan D'Souza", class: '10', section: 'B' }, // unchanged → skip
        { admissionNo: 'X1', name: 'Bad Row', class: '9', section: 'A' },
        { admissionNo: '0778', name: 'Bad Date', class: '9', section: 'A', dob: '2011-02-31' },
      ],
    });
    expect(res.body.data).toMatchObject({ added: 1, updated: 1, skipped: 1, failed: 2 });
    const tara = await StudentModel.findOne({ admissionNo: '0777' }).lean();
    expect(tara).toMatchObject({ studentId: '1230777', section: 'B', dataSource: 'imported', consentStatus: 'not_sent' });
    const again = await admin.post('/api/admin/students/import', { rows: [{ admissionNo: '0777', name: 'Tara Menon', class: '9', section: 'B' }] });
    expect(again.body.data).toMatchObject({ added: 0, skipped: 1 });
  });

  it('report cards: nothing becomes a mark until an admin approves', async () => {
    const admin = await as(ADMIN);
    const st = (await StudentModel.findOne({ class: '8', section: 'A' }).lean())!;
    const up = await admin.post('/api/admin/report-card-imports', { examId: 'ex-pb-2627', files: [{ name: `${st.admissionNo}_reportcard.pdf` }, { name: 'scan_17.pdf' }] });
    expect(up.status).toBe(201);
    const [matched, unmatched] = up.body.data;
    expect(matched).toMatchObject({ studentId: st.studentId, matchedBy: 'filename', status: 'needs_review' });
    expect(unmatched.status).toBe('unmatched');
    expect(matched.fields.every((f: any) => f.confidence > 0 && f.confidence <= 1)).toBe(true);
    expect(await MarkEntryModel.countDocuments({ studentId: st.studentId, examId: 'ex-pb-2627' })).toBe(0);

    expect((await admin.put(`/api/admin/report-card-imports/${unmatched.id}`, { approve: true })).body.error.code).toBe('UNMATCHED');
    const fields = matched.fields.map((f: any) => ({ ...f, marks: 72 }));
    const approved = await admin.put(`/api/admin/report-card-imports/${matched.id}`, { fields, approve: true });
    expect(approved.body.data.status).toBe('approved');
    const e = await MarkEntryModel.findOne({ studentId: st.studentId, examId: 'ex-pb-2627', subjectId: 'eng' }).lean();
    expect(e).toMatchObject({ source: 'imported', components: { th: 58, in: 14 } });
  });
});

describe('grading and exams', () => {
  it('rejects overlapping bands and gaps', async () => {
    const admin = await as(ADMIN);
    const overlap = await admin.put('/api/admin/grading', { id: 's', name: 'Bad', preset: 'Custom', bands: [{ grade: 'A', min: 50, max: 100 }, { grade: 'B', min: 0, max: 60 }] });
    expect(overlap.body.error.code).toBe('INVALID_SCALE');
    const gap = await admin.put('/api/admin/grading', { id: 's', name: 'Bad', preset: 'Custom', bands: [{ grade: 'A', min: 61, max: 100 }, { grade: 'B', min: 0, max: 59 }] });
    expect(gap.body.message).toMatch(/gap/);
    const ok = await admin.put('/api/admin/grading', { id: 's', name: 'Pass/Fail', preset: 'Custom', bands: [{ grade: 'Pass', min: 33, max: 100 }, { grade: 'Fail', min: 0, max: 32 }] });
    expect(ok.status).toBe(200);
  });

  it('creates an exam with sheets, and refuses to delete exams with locked marks', async () => {
    const admin = await as(ADMIN);
    const bad = await admin.post('/api/admin/exams', { name: 'Unit Test 2', kind: 'unit_test', academicYear: '2026-27', grades: ['9'], startDate: '2027-02-01', maxMarks: 25, passMarks: 9, components: [{ id: 'th', label: 'Written', max: 20 }] });
    expect(bad.status).toBe(400);
    const ok = await admin.post('/api/admin/exams', { name: 'Unit Test 2', kind: 'unit_test', academicYear: '2026-27', grades: ['9'], startDate: '2027-02-01', maxMarks: 25, passMarks: 9, components: [{ id: 'th', label: 'Written', max: 25 }] });
    expect(ok.status).toBe(201);
    const sheets = (await admin.get(`/api/admin/marks/sheets?examId=${ok.body.data.id}`)).body.data;
    expect(sheets.length).toBe(4 * 5); // 9-A..D × English, Hindi, Maths, Science, Social Science
    expect((await admin.delete(`/api/admin/exams/${ok.body.data.id}`)).status).toBe(200);
    const locked = await admin.delete('/api/admin/exams/ex-ut1-2627');
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('EXAM_LOCKED');
  });
});

describe('publishing report cards', () => {
  it('never publishes without parental consent', async () => {
    const admin = await as(ADMIN);
    const withConsent = (await StudentModel.findOne({ consentStatus: 'accepted', status: 'active' }).lean())!;
    const without = (await StudentModel.findOne({ consentStatus: { $ne: 'accepted' }, status: 'active' }).lean())!;
    const res = await admin.post('/api/admin/publish', { studentIds: [withConsent.studentId, without.studentId], channel: 'link', examName: 'Half-Yearly' });
    expect(res.body.data).toEqual({ done: 1, blocked: 1 });
    const status = (await admin.get(`/api/admin/publish?classId=${without.class}-${without.section}`)).body.data;
    expect(status.find((s: any) => s.studentId === without.studentId).status).toBe('blocked_no_consent');
  });

  it('report card and analytics are available to admins, not teachers', async () => {
    const admin = await as(ADMIN);
    const rc = await admin.get(`/api/admin/report-card/${AISHA}?examId=ex-ut1-2627`);
    expect(rc.body.data.exam).toMatchObject({ examId: 'ex-ut1-2627' });
    expect(rc.body.data.student.guardianMobile).toContain('•');
    const t = await as(TEACHER);
    expect((await t.get(`/api/admin/report-card/${AISHA}`)).status).toBe(403);
    const a = await t.get('/api/admin/analytics?classId=10-A&examId=ex-ut1-2627');
    expect(a.status).toBe(200);
    expect(a.body.data.subjectAverages.length).toBeGreaterThan(3);
    expect((await t.get('/api/admin/analytics?classId=9-A')).status).toBe(403);
  });
});

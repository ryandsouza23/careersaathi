import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StudentModel } from '../src/models';
import { ADMIN, AISHA, api, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

describe('student records', () => {
  it('returns Aisha with string IDs, a masked mobile and computed fields', async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      studentId: '1230024',
      institutionCode: '123',
      studentCode: '0024',
      name: 'Aisha Sharma',
      class: '10',
      preferredLanguage: 'English',
      profileStatus: 'completed',
      profileCompletion: 100,
      interests: ['Biology', 'Music', 'Painting', 'Cricket'],
      sessionCount: 2,
    });
    expect(res.body.data.registeredMobile).toBe('+91 ••••• ••024');
  });

  it('stores institution and student codes separately and never numerically', async () => {
    const doc = await StudentModel.findOne({ studentId: AISHA }).lean();
    expect(doc).toMatchObject({ institutionCode: '123', studentCode: '0024', studentId: '1230024' });
    expect(typeof doc!.studentCode).toBe('string');
  });

  it('lists students for staff with filters', async () => {
    const admin = await as(ADMIN);
    const all = await admin.get('/api/students');
    expect(all.status).toBe(200);
    expect(all.body.data).toHaveLength(await StudentModel.countDocuments());
    expect(all.body.data.length).toBeGreaterThan(100); // the Raahi demo school
    const followUp = await admin.get('/api/institution/students?needsFollowUp=true');
    expect(followUp.body.data.map((s: { studentId: string }) => s.studentId).sort()).toEqual(['1230031', '1230078']);
    const search = await admin.get('/api/institution/students?search=aisha');
    expect(search.body.data).toHaveLength(1);
  });

  it('creates a student, preserving leading zeros, and returns a one-time password', async () => {
    const admin = await as(ADMIN);
    const res = await admin.post('/api/students', {
      name: 'Kiran Rao',
      class: '9',
      section: 'C',
      studentCode: '0099',
      registeredMobile: '+91 98765 43210',
      preferredLanguage: 'Kannada',
    });
    expect(res.status).toBe(201);
    expect(res.body.data.student).toMatchObject({
      studentId: '1230099',
      studentCode: '0099',
      profileStatus: 'not_started',
      registeredMobile: '+91 ••••• ••210',
    });
    const pw = res.body.data.temporaryPassword;
    expect(pw).toMatch(/^[A-Za-z0-9]{12}$/);

    const login = await api().post('/api/auth/login').send({ identifier: '1230099', password: pw });
    expect(login.status).toBe(200);
    expect(login.body.data.user.studentId).toBe('1230099');
  });

  it('rejects a duplicate student code with 409 DUPLICATE_STUDENT', async () => {
    const res = await (await as(ADMIN)).post('/api/students', {
      name: 'Someone Else',
      class: '10',
      studentCode: '0024',
      registeredMobile: '+919876500000',
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_STUDENT');
  });

  it('validates new students', async () => {
    const res = await (await as(ADMIN)).post('/api/students', { name: 'X', class: '9', studentCode: '24a', registeredMobile: 'abc' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.message.length).toBeLessThan(200);
  });

  it('lets the admin update a student and the student update their language', async () => {
    const admin = await as(ADMIN);
    const upd = await admin.put('/api/students/1230063', { section: 'B', needsFollowUp: true });
    expect(upd.status).toBe(200);
    expect(upd.body.data).toMatchObject({ section: 'B', needsFollowUp: true });

    const own = await (await as(AISHA)).put(`/api/students/${AISHA}`, { preferredLanguage: 'Hindi' });
    expect(own.status).toBe(200);
    expect(own.body.data.preferredLanguage).toBe('Hindi');
  });
});

describe('questionnaire', () => {
  it('returns the saved questionnaire', async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}/interests`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      hobbies: ['Biology', 'Music', 'Painting', 'Cricket'],
      favoriteSubjects: ['Biology', 'English'],
      difficultSubjects: ['Mathematics'],
      isUncertain: true,
      status: 'completed',
    });
  });

  it('saves step by step, accepts documented aliases and updates profile status', async () => {
    const student = await as('1230063'); // not started yet
    const empty = await student.get('/api/students/1230063/interests');
    expect(empty.body.data.status).toBe('not_started');

    const step1 = await student.put('/api/students/1230063/interests', {
      hobbies: ['Coding', 'Football'],
      dislikedSubjects: ['History'],
      lastCompletedStep: 1,
    });
    expect(step1.status).toBe(200);
    expect(step1.body.data).toMatchObject({ hobbies: ['Coding', 'Football'], difficultSubjects: ['History'], status: 'in_progress' });

    const step2 = await student.put('/api/students/1230063/interests', {
      aspirations: 'Build games',
      strengths: ['Logic', 'Patience'],
      status: 'completed',
      lastCompletedStep: 6,
    });
    expect(step2.body.data).toMatchObject({
      hobbies: ['Coding', 'Football'],
      wantToExplore: 'Build games',
      skills: 'Logic, Patience',
      status: 'completed',
    });

    const profile = await student.get('/api/students/1230063');
    expect(profile.body.data).toMatchObject({ profileStatus: 'completed', profileCompletion: 100 });
  });
});

describe('academic records', () => {
  it("returns Aisha's records in the frontend shape", async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}/academic-records`);
    expect(res.status).toBe(200);
    // The school's own report-card records (locked Raahi marks are listed too, under their exam names).
    const midTerm = res.body.data.filter((r: any) => r.assessmentName === 'Mid-term 2026');
    const bySubject = Object.fromEntries(midTerm.map((r: any) => [r.subject, r]));
    expect(bySubject.Biology).toMatchObject({ marks: 88, maxMarks: 100, date: '2026-09-20', source: 'Mid-term report card' });
    expect(bySubject.Mathematics.marks).toBe(79);
    expect(bySubject.English.marks).toBe(91);
  });

  it('lets staff add, update and delete records', async () => {
    const admin = await as(ADMIN);
    const created = await admin.post(`/api/students/${AISHA}/academic-records`, {
      subject: 'Chemistry',
      assessmentName: 'Unit test 3',
      marks: 42,
      maxMarks: 50,
      date: '2026-11-15',
      source: 'Unit test register',
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ subject: 'Chemistry', marks: 42, maxMarks: 50, uploadedBy: 'Meera Nair' });
    const id = created.body.data.id;

    const bad = await admin.put(`/api/academic-records/${id}`, { marks: 60 });
    expect(bad.status).toBe(400);

    const updated = await admin.put(`/api/academic-records/${id}`, { marks: 45, grade: 'A' });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ marks: 45, grade: 'A' });

    expect((await (await as(AISHA)).delete(`/api/academic-records/${id}`)).status).toBe(403);
    expect((await admin.delete(`/api/academic-records/${id}`)).status).toBe(200);
    expect((await admin.delete(`/api/academic-records/${id}`)).status).toBe(404);
  });
});

describe('institution dashboard', () => {
  it('returns totals, activity, recent sessions and monthly counts', async () => {
    const res = await (await as(ADMIN)).get('/api/institution/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toMatchObject({ students: expect.any(Number), sessions: 4 });
    expect(res.body.data.recentSessions.length).toBeGreaterThan(0);
    expect(res.body.data.recentActivity.length).toBeGreaterThan(0);
    expect(res.body.data.sessionsByMonth).toHaveLength(6);
    const total = res.body.data.sessionsByMonth.reduce((n: number, m: { count: number }) => n + m.count, 0);
    expect(total).toBe(4); // the four seeded November sessions
    expect(res.body.data.recentActivity[0].description).not.toContain(res.body.data.recentActivity[0].studentName);
  });

  it('shows staff only what the student shared', async () => {
    const res = await (await as(ADMIN)).get(`/api/institution/students/${AISHA}`);
    expect(res.status).toBe(200);
    const { aiInsights, careerPathwaysExplored, interests, student } = res.body.data;
    expect(student.studentId).toBe(AISHA);
    expect(interests.hobbies).toContain('Biology');
    // CS-0001 is shared, CS-0002 is not; AI hypotheses are never shown to staff.
    expect(aiInsights.map((i: any) => i.id)).toEqual(['m1']);
    expect(careerPathwaysExplored).toContain('Scientific illustration');
    expect(careerPathwaysExplored).not.toContain('Biotechnology');
  });
});

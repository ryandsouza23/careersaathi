import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InstitutionModel, UserModel } from '../src/models';
import { hashPassword } from '../src/services/authService';
import { ADMIN, AISHA, INSTRUCTOR, PASSWORD, RAHUL, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(async () => {
  await setupDatabase();
  // A second, unrelated institution with its own admin.
  const other = await InstitutionModel.create({ name: 'Other School', institutionCode: '456' });
  await UserModel.create({
    institutionId: other._id,
    name: 'Other Admin',
    loginId: 'admin@other.example',
    email: 'admin@other.example',
    passwordHash: await hashPassword(PASSWORD),
    role: 'institution_admin',
  });
});
afterAll(teardownDatabase);

describe('student access rules', () => {
  it("cannot read another student's data (403 FORBIDDEN)", async () => {
    const aisha = await as(AISHA);
    for (const url of [
      `/api/students/${RAHUL}`,
      `/api/students/${RAHUL}/interests`,
      `/api/students/${RAHUL}/academic-records`,
      `/api/students/${RAHUL}/sessions`,
      `/api/students/${RAHUL}/memory`,
      `/api/students/${RAHUL}/recommendations`,
      `/api/sessions/CS-0003`,
      `/api/sessions/CS-0003/summary`,
      `/api/sessions/CS-0003/transcript`,
      `/api/voice/sessions/CS-0003`,
    ]) {
      const res = await aisha.get(url);
      expect(res.status, url).toBe(403);
      expect(res.body.error.code, url).toBe('FORBIDDEN');
    }
  });

  it('gets 403 for a student ID that does not exist (no enumeration)', async () => {
    const res = await (await as(AISHA)).get('/api/students/1239999');
    expect(res.status).toBe(403);
  });

  it('cannot use institution routes or staff-only writes', async () => {
    const aisha = await as(AISHA);
    expect((await aisha.get('/api/institution/dashboard')).status).toBe(403);
    expect((await aisha.get('/api/institution/students')).status).toBe(403);
    expect((await aisha.get('/api/students')).status).toBe(403);
    expect(
      (await aisha.post('/api/students', { name: 'X', class: '9', studentCode: '0100', registeredMobile: '+919999999999' })).status,
    ).toBe(403);
    expect(
      (await aisha.post(`/api/students/${AISHA}/academic-records`, {
        subject: 'Biology',
        assessmentName: 'Test',
        marks: 100,
        maxMarks: 100,
        date: '2026-10-01',
        source: 'self',
      })).status,
    ).toBe(403);
  });

  it('cannot change fields owned by the institution', async () => {
    const res = await (await as(AISHA)).put(`/api/students/${AISHA}`, { class: '12' });
    expect(res.status).toBe(403);
  });
});

describe('staff access rules', () => {
  it('cannot read a summary the student has not shared (SUMMARY_NOT_SHARED)', async () => {
    const res = await (await as(ADMIN)).get('/api/sessions/CS-0002/summary');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('SUMMARY_NOT_SHARED');
  });

  it('gets a reduced version of a shared summary', async () => {
    const res = await (await as(ADMIN)).get('/api/sessions/CS-0001/summary');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ visibility: 'shared', studentInsights: [], changesToProfile: [] });
    expect(res.body.data.sessionSummary).toEqual(expect.any(String));
  });

  it('never reads transcripts (TRANSCRIPT_PRIVATE)', async () => {
    const res = await (await as(ADMIN)).get('/api/sessions/CS-0002/transcript');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('TRANSCRIPT_PRIVATE');
  });

  it('cannot request a call for a student', async () => {
    const res = await (await as(ADMIN)).post(`/api/students/${AISHA}/request-call`, { channel: 'web' });
    expect(res.status).toBe(403);
  });

  it('cannot fill in a questionnaire on behalf of a student', async () => {
    const res = await (await as(ADMIN)).put(`/api/students/${AISHA}/interests`, { hobbies: ['Chess'] });
    expect(res.status).toBe(403);
  });

  it('returns 404 for unknown students and sessions', async () => {
    const admin = await as(ADMIN);
    const s = await admin.get('/api/institution/students/1239999');
    expect(s.status).toBe(404);
    expect(s.body.error.code).toBe('STUDENT_NOT_FOUND');
    const sess = await admin.get('/api/sessions/CS-9999');
    expect(sess.status).toBe(404);
    expect(sess.body.error.code).toBe('SESSION_NOT_FOUND');
  });

  it('cannot see students or sessions of another institution', async () => {
    const other = await as('admin@other.example');
    expect((await other.get(`/api/students/${AISHA}`)).status).toBe(404);
    expect((await other.get(`/api/institution/students/${AISHA}`)).status).toBe(404);
    expect((await other.get('/api/sessions/CS-0001')).status).toBe(404);
    const list = await other.get('/api/institution/students');
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual([]);
  });

  it('limits instructors to their assigned classes and to read access', async () => {
    const instructor = await as(INSTRUCTOR);
    expect((await instructor.get(`/api/students/${AISHA}`)).status).toBe(403); // class 10
    expect((await instructor.get(`/api/students/${RAHUL}`)).status).toBe(200); // class 11
    const list = await instructor.get('/api/institution/students');
    expect(list.body.data.every((s: { class: string }) => ['11', '12'].includes(s.class))).toBe(true);
    expect((await instructor.post('/api/students', { name: 'X', class: '11', studentCode: '0200', registeredMobile: '+919999999999' })).status).toBe(403);
    expect((await instructor.put(`/api/students/${RAHUL}`, { name: 'Renamed' })).status).toBe(403);
    expect((await instructor.put(`/api/students/${RAHUL}`, { needsFollowUp: false })).status).toBe(200);
  });
});

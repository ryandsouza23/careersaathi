import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, AISHA, INSTRUCTOR, RAHUL, as, setupDatabase, teardownDatabase } from './helpers';

const TEACHER = 'teacher@nexus.example'; // Kavita Rao, class 10 (Aisha's class)
const SESSION = 'CS-0002'; // Aisha's completed session, not shared with the school, has a transcript

beforeAll(setupDatabase);
afterAll(teardownDatabase);

async function kavitaId() {
  const res = await (await as(AISHA)).get(`/api/students/${AISHA}/teachers`);
  return res.body.data.find((t: { name: string }) => t.name === 'Kavita Rao').id as string;
}

describe('class teachers', () => {
  it("lists only the teachers assigned to the student's class", async () => {
    const res = await (await as(AISHA)).get(`/api/students/${AISHA}/teachers`);
    expect(res.status).toBe(200);
    const names = res.body.data.map((t: { name: string }) => t.name);
    expect(names).toContain('Kavita Rao');
    expect(names).not.toContain('Ravi Iyer'); // classes 11-12 only
  });

  it("does not list another student's teachers", async () => {
    const res = await (await as(AISHA)).get(`/api/students/${RAHUL}/teachers`);
    expect(res.status).toBe(403);
  });
});

describe('teacher requests', () => {
  it('keeps records private before any request', async () => {
    const kavita = await as(TEACHER);
    expect((await kavita.get(`/api/sessions/${SESSION}/summary`)).body.error.code).toBe('SUMMARY_NOT_SHARED');
    expect((await kavita.get(`/api/sessions/${SESSION}/transcript`)).body.error.code).toBe('TRANSCRIPT_PRIVATE');
  });

  it('only class teachers can request', async () => {
    const admin = await as(ADMIN);
    const res = await admin.post(`/api/sessions/${SESSION}/access-requests`, { summary: true, transcript: false });
    expect(res.status).toBe(403);
    const ravi = await as(INSTRUCTOR); // not assigned to class 10
    expect((await ravi.post(`/api/sessions/${SESSION}/access-requests`, { summary: true, transcript: false })).status).toBe(403);
  });

  it('rejects a request for nothing', async () => {
    const res = await (await as(TEACHER)).post(`/api/sessions/${SESSION}/access-requests`, { summary: false, transcript: false });
    expect(res.status).toBe(400);
  });

  it('creates one pending request and blocks duplicates', async () => {
    const kavita = await as(TEACHER);
    const res = await kavita.post(`/api/sessions/${SESSION}/access-requests`, {
      summary: true,
      transcript: true,
      reason: 'To support subject choices',
    });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'pending', summary: true, transcript: true, origin: 'teacher_request' });
    const again = await kavita.post(`/api/sessions/${SESSION}/access-requests`, { summary: true, transcript: false });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('REQUEST_PENDING');
    // Still private until the student answers.
    expect((await kavita.get(`/api/sessions/${SESSION}/transcript`)).status).toBe(403);
  });

  it('shows the request to the student, and only to them', async () => {
    const pending = await (await as(AISHA)).get(`/api/students/${AISHA}/access-requests`);
    expect(pending.status).toBe(200);
    expect(pending.body.data).toHaveLength(1);
    expect(pending.body.data[0]).toMatchObject({ teacherName: 'Kavita Rao', reason: 'To support subject choices' });

    const id = pending.body.data[0].id;
    expect((await (await as(RAHUL)).put(`/api/record-shares/${id}/respond`, { approve: true })).status).toBe(403);
    expect((await (await as(TEACHER)).put(`/api/record-shares/${id}/respond`, { approve: true })).status).toBe(403);
    expect((await (await as(ADMIN)).get(`/api/students/${AISHA}/access-requests`)).status).toBe(403);
  });

  it('gives access after the student approves, and removes it when they stop sharing', async () => {
    const aisha = await as(AISHA);
    const kavita = await as(TEACHER);
    const [req] = (await aisha.get(`/api/students/${AISHA}/access-requests`)).body.data;

    const approved = await aisha.put(`/api/record-shares/${req.id}/respond`, { approve: true });
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('approved');
    expect((await aisha.put(`/api/record-shares/${req.id}/respond`, { approve: false })).body.error.code).toBe('REQUEST_NOT_PENDING');

    const summary = await kavita.get(`/api/sessions/${SESSION}/summary`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.visibility).toBe('shared');
    expect(summary.body.data.studentInsights).toEqual([]); // private reflections never leave the student
    expect((await kavita.get(`/api/sessions/${SESSION}/transcript`)).status).toBe(200);

    // Other staff still see nothing.
    expect((await (await as(ADMIN)).get(`/api/sessions/${SESSION}/transcript`)).status).toBe(403);

    const again = await kavita.post(`/api/sessions/${SESSION}/access-requests`, { summary: true, transcript: true });
    expect(again.body.error.code).toBe('ALREADY_SHARED');

    const stopped = await aisha.delete(`/api/record-shares/${req.id}`);
    expect(stopped.body.data.status).toBe('revoked');
    expect((await kavita.get(`/api/sessions/${SESSION}/summary`)).status).toBe(403);
    expect((await kavita.get(`/api/sessions/${SESSION}/transcript`)).status).toBe(403);
  });

  it('lets the student decline, and the teacher cancel their own request', async () => {
    const aisha = await as(AISHA);
    const kavita = await as(TEACHER);
    const first = await kavita.post(`/api/sessions/${SESSION}/access-requests`, { summary: false, transcript: true });
    const declined = await aisha.put(`/api/record-shares/${first.body.data.id}/respond`, { approve: false });
    expect(declined.body.data.status).toBe('declined');
    expect((await kavita.get(`/api/sessions/${SESSION}/transcript`)).status).toBe(403);

    const second = await kavita.post(`/api/sessions/${SESSION}/access-requests`, { summary: true, transcript: false });
    const cancelled = await kavita.delete(`/api/record-shares/${second.body.data.id}`);
    expect(cancelled.body.data.status).toBe('cancelled');
    expect((await aisha.get(`/api/students/${AISHA}/access-requests`)).body.data).toHaveLength(0);
  });
});

describe('student shares', () => {
  it('shares only what the student chose, with one of their class teachers', async () => {
    const aisha = await as(AISHA);
    const kavita = await as(TEACHER);
    const res = await aisha.post(`/api/sessions/${SESSION}/shares`, { teacherId: await kavitaId(), summary: true, transcript: false });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'approved', origin: 'student_share', teacherName: 'Kavita Rao' });

    expect((await kavita.get(`/api/sessions/${SESSION}/summary`)).status).toBe(200);
    expect((await kavita.get(`/api/sessions/${SESSION}/transcript`)).status).toBe(403);

    const teacherList = await kavita.get('/api/institution/record-shares');
    expect(teacherList.body.data.some((s: { origin: string; status: string }) => s.origin === 'student_share' && s.status === 'approved')).toBe(true);

    const studentList = await aisha.get(`/api/sessions/${SESSION}/access`);
    expect(studentList.body.data.length).toBeGreaterThan(0);
  });

  it('refuses teachers who are not assigned to the class', async () => {
    const res = await (await as(AISHA)).post(`/api/sessions/${SESSION}/shares`, {
      teacherId: '000000000000000000000000',
      summary: true,
      transcript: false,
    });
    expect(res.status).toBe(400);
  });

  it('only the student can share', async () => {
    const res = await (await as(TEACHER)).post(`/api/sessions/${SESSION}/shares`, { teacherId: await kavitaId(), summary: true, transcript: true });
    expect(res.status).toBe(403);
  });
});

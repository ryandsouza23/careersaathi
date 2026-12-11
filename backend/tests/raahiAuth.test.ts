/** Raahi staff sign-in (email codes, second code for admins, lockout), invites and role permissions. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InviteModel, StudentModel, UserModel } from '../src/models';
import { sentMessages } from '../src/services/messagingService';
import { ADMIN, AISHA, api, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

const TEACHER = 'teacher@nexus.example';
const COUNSELLOR = 'counsellor@nexus.example';
const SUPER = 'team@raahi.example';

/** The 6-digit code in the latest email sent to this address. */
function lastCode(email: string) {
  const msg = [...sentMessages()].reverse().find((m) => m.to === email);
  return msg?.text.match(/\b(\d{6})\b/)?.[1];
}

describe('staff sign-in with email codes', () => {
  it('answers 200 for any email and never reveals whether it exists', async () => {
    const known = await api().post('/api/auth/otp/request').send({ email: TEACHER });
    const unknown = await api().post('/api/auth/otp/request').send({ email: 'nobody@nexus.example' });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(Object.keys(known.body.data).sort()).toEqual(Object.keys(unknown.body.data).sort());
    expect(unknown.body.data.maskedEmail).toBe('no•••@nexus.example');
    // An unknown email's challenge can never succeed.
    const bad = await api().post('/api/auth/otp/verify').send({ challengeId: unknown.body.data.challengeId, code: '123456' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_CODE');
  });

  it('signs a teacher in with the emailed code (cookie + token)', async () => {
    const req = await api().post('/api/auth/otp/request').send({ email: TEACHER });
    const code = lastCode(TEACHER)!;
    expect(code).toMatch(/^\d{6}$/);
    const res = await api().post('/api/auth/otp/verify').send({ challengeId: req.body.data.challengeId, code });
    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: TEACHER, role: 'instructor' });
    expect(res.headers['set-cookie']?.[0]).toMatch(/cs_session=.*HttpOnly/);
    // A code works once.
    const again = await api().post('/api/auth/otp/verify').send({ challengeId: req.body.data.challengeId, code });
    expect(again.body.error.code).toBe('CHALLENGE_EXPIRED');
  });

  it('asks admins for a second code before signing them in', async () => {
    const req = await api().post('/api/auth/otp/request').send({ email: ADMIN });
    const first = await api().post('/api/auth/otp/verify').send({ challengeId: req.body.data.challengeId, code: lastCode(ADMIN) });
    expect(first.body.data).toMatchObject({ twoFactorRequired: true });
    expect(first.body.data.user).toBeUndefined();
    expect(first.headers['set-cookie']).toBeUndefined();
    const second = await api().post('/api/auth/2fa/verify').send({ challengeId: first.body.data.challengeId, code: lastCode(ADMIN) });
    expect(second.status).toBe(200);
    expect(second.body.data.user.role).toBe('institution_admin');
    // The first-step challenge can't be used for the second step.
    const wrongStep = await api().post('/api/auth/2fa/verify').send({ challengeId: req.body.data.challengeId, code: '000000' });
    expect(wrongStep.status).toBe(400);
  });

  it('stops a challenge after 5 wrong codes and locks the account after 10', async () => {
    const email = 'suresh.iyer@nexus.example';
    const one = await api().post('/api/auth/otp/request').send({ email });
    for (let i = 0; i < 4; i++) {
      const r = await api().post('/api/auth/otp/verify').send({ challengeId: one.body.data.challengeId, code: '000001' });
      expect(r.body.error.code).toBe('INVALID_CODE');
    }
    const fifth = await api().post('/api/auth/otp/verify').send({ challengeId: one.body.data.challengeId, code: '000001' });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('TOO_MANY_ATTEMPTS');

    const two = await api().post('/api/auth/otp/request').send({ email });
    for (let i = 0; i < 5; i++) await api().post('/api/auth/otp/verify').send({ challengeId: two.body.data.challengeId, code: '000002' });
    // 10 failures: locked, even with a correct code from a fresh challenge.
    const three = await api().post('/api/auth/otp/request').send({ email });
    const locked = await api().post('/api/auth/otp/verify').send({ challengeId: three.body.data.challengeId, code: lastCode(email) ?? '111111' });
    expect(locked.status).toBe(429);
    const user = await UserModel.findOne({ email }).select('+otpLockUntil');
    expect(user!.otpLockUntil!.getTime()).toBeGreaterThan(Date.now());
  });
});

describe('staff invites', () => {
  it('invites a teacher, shows the invite, and signs them in on accept', async () => {
    const admin = await as(ADMIN);
    const res = await admin.post('/api/admin/staff/invite', { name: 'Ritu Shah', email: 'ritu.shah@nexus.example', role: 'staff', assignments: [{ classId: '9-A', subjectId: 'eng' }] });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ role: 'instructor', status: 'invited' });
    const dup = await admin.post('/api/admin/staff/invite', { name: 'Ritu', email: 'ritu.shah@nexus.example', role: 'instructor' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_EMAIL');

    const link = [...sentMessages()].reverse().find((m) => m.to === 'ritu.shah@nexus.example')!.text;
    const token = decodeURIComponent(link.match(/\/invite\/([^\s]+)/)![1]!);
    const info = await api().get(`/api/invites/${token}`);
    expect(info.body.data).toMatchObject({ email: 'ritu.shah@nexus.example', role: 'instructor', schoolName: 'Nexus International School', invitedBy: 'Meera Nair' });
    expect(info.body.data.assignments).toEqual([{ classId: '9-A', subjectId: 'eng' }]);

    // Invited staff can't sign in before accepting.
    const early = await api().post('/api/auth/login').send({ identifier: 'ritu.shah@nexus.example', password: 'Ritu-password-1' });
    expect(early.status).toBe(401);

    const noAgree = await api().post(`/api/invites/${token}/accept`).send({ name: 'Ritu Shah', agree: false });
    expect(noAgree.status).toBe(400);
    const accepted = await api().post(`/api/invites/${token}/accept`).send({ name: 'Ritu Shah', password: 'Ritu-password-1', agree: true });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.user).toMatchObject({ email: 'ritu.shah@nexus.example', role: 'instructor' });
    expect(accepted.headers['set-cookie']?.[0]).toMatch(/cs_session=/);
    const login = await api().post('/api/auth/login').send({ identifier: 'ritu.shah@nexus.example', password: 'Ritu-password-1' });
    expect(login.status).toBe(200);
    // The link works once.
    expect((await api().get(`/api/invites/${token}`)).status).toBe(404);
  });

  it('serves the demo invite and reports expired invites as 410', async () => {
    const demo = await api().get('/api/invites/demo-invite');
    expect(demo.body.data).toMatchObject({ email: 'pooja.bhat@nexus.example', role: 'instructor' });
    await InviteModel.updateMany({ email: 'pooja.bhat@nexus.example' }, { expiresAt: new Date(Date.now() - 1000) });
    const gone = await api().get('/api/invites/demo-invite');
    expect(gone.status).toBe(410);
    expect(gone.body.error.code).toBe('INVITE_EXPIRED');
    expect((await api().get('/api/invites/not-a-real-token')).body.error.code).toBe('INVITE_NOT_FOUND');
  });
});

describe('role permissions', () => {
  it('teachers get filtered lists, not a 403', async () => {
    const teacher = await as(TEACHER);
    const students = await teacher.get('/api/institution/students');
    expect(students.status).toBe(200);
    const classes = new Set(students.body.data.map((s: any) => `${s.class}-${s.section}`));
    expect([...classes].every((c) => ['10-A', '10-B', '10-C', '10-D'].includes(c as string))).toBe(true);
    expect(students.body.data.length).toBe(await StudentModel.countDocuments({ class: '10' }));

    const sheets = await teacher.get('/api/admin/marks/sheets?examId=ex-hy-2627');
    expect(sheets.body.data.length).toBe(4);
    expect(sheets.body.data.every((s: any) => s.subjectId === 'mat' && s.classId.startsWith('10-'))).toBe(true);

    const structure = await teacher.get('/api/admin/structure');
    expect(structure.body.data.myAssignments).toHaveLength(4);
  });

  it('teachers cannot see consent, notes, integrations, activity or other classes', async () => {
    const teacher = await as(TEACHER);
    for (const url of ['/api/admin/consent', `/api/admin/students/${AISHA}/notes`, '/api/admin/integrations', '/api/admin/activity', '/api/admin/board-results', '/api/admin/schools']) {
      expect((await teacher.get(url)).status, url).toBe(403);
    }
    const otherSheet = await teacher.get('/api/admin/marks/sheets/ex-hy-2627~9-A~eng');
    expect(otherSheet.status).toBe(403);
    const otherStudent = await teacher.get('/api/admin/students/1230031/results'); // Rahul, Grade 11
    expect(otherStudent.status).toBe(403);
  });

  it('counsellors see students, notes and consent but marks are read-only', async () => {
    const c = await as(COUNSELLOR);
    expect((await c.get(`/api/admin/students/${AISHA}/notes`)).status).toBe(200);
    expect((await c.get('/api/admin/consent')).status).toBe(200);
    expect((await c.get('/api/admin/marks/sheets/ex-hy-2627~10-A~mat')).status).toBe(200);
    expect((await c.put('/api/admin/marks/sheets/ex-hy-2627~10-A~mat', { entries: [] })).status).toBe(403);
    expect((await c.post('/api/admin/consent/send', { studentIds: [AISHA], channel: 'sms' })).status).toBe(403);
    expect((await c.get('/api/admin/integrations')).status).toBe(403);
  });

  it('only the Raahi team sees every school', async () => {
    const admin = await as(ADMIN);
    expect((await admin.get('/api/admin/schools')).status).toBe(403);
    const team = await as(SUPER);
    const res = await team.get('/api/admin/schools');
    expect(res.status).toBe(200);
    expect(res.body.data.schools.map((s: any) => s.code).sort()).toEqual(['123', '204', '311']);
    expect(res.body.data.stats.pending).toBe(1);
    const sunrise = res.body.data.schools.find((s: any) => s.code === '311');
    const approved = await team.post(`/api/admin/schools/${sunrise.id}/approve`);
    expect(approved.body.data.status).toBe('active');
  });

  it('students cannot use the admin API', async () => {
    const student = await as(AISHA);
    expect((await student.get('/api/admin/structure')).status).toBe(403);
  });

  it('guardian mobiles are always masked', async () => {
    const admin = await as(ADMIN);
    const list = await admin.get('/api/institution/students');
    const withPhone = list.body.data.filter((s: any) => s.guardianMobile);
    expect(withPhone.length).toBeGreaterThan(50);
    expect(withPhone.every((s: any) => s.guardianMobile.includes('•'))).toBe(true);
    const consent = await admin.get('/api/admin/consent');
    expect(consent.body.data.every((c: any) => c.guardianMobile === '—' || c.guardianMobile.includes('•'))).toBe(true);
  });
});

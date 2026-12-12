/** Raahi Ops: hidden routes, sign-in with an authenticator app, roles, support sessions, team, audit. */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InstitutionModel, PlatformUserModel } from '../src/models';
import { sentMessages } from '../src/services/messagingService';
import { currentStep, totpAt } from '../src/utils/totp';
import { ADMIN, AISHA, PASSWORD, api, app, opsAgent, setupDatabase, teardownDatabase, tokenFor } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

const OWNER = 'ops@raahi.example';
type Agent = Awaited<ReturnType<typeof opsAgent>>;
const agents = new Map<string, Agent>();
const as = async (email: string) => {
  if (!agents.has(email)) agents.set(email, await opsAgent(email));
  return agents.get(email)!;
};
let nexusId = '';

describe('the panel is hidden', () => {
  it('answers 404 to every route without a session, even with a bad body', async () => {
    for (const [m, url] of [['get', '/api/platform/dashboard'], ['get', '/api/platform/schools'], ['post', '/api/platform/schools'], ['get', '/api/platform/auth/me'], ['get', '/api/platform/nothing-here']] as const) {
      const res = await (api() as any)[m](url).send({ nonsense: true });
      expect(res.status, url).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
    const res = await api().get('/api/platform/dashboard');
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
  });

  it('a school session is not a Raahi Ops session', async () => {
    const token = await tokenFor(ADMIN);
    expect((await api().get('/api/platform/dashboard').set('Authorization', `Bearer ${token}`)).status).toBe(404);
  });

  it('only the panel origin gets CORS on /api/platform', async () => {
    const ok = await api().options('/api/platform/auth/login').set('Origin', 'http://ops.test').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://ops.test');
    const school = await api().options('/api/platform/auth/login').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'POST');
    expect(school.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('sign-in', () => {
  it('password, then forced authenticator enrolment with 10 recovery codes; then mfa each time', async () => {
    const agent = request.agent(app);
    const bad = await agent.post('/api/platform/auth/login').send({ email: 'nobody@raahi.example', password: 'x' });
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
    const login = await agent.post('/api/platform/auth/login').send({ email: 'ops-viewer@raahi.example', password: PASSWORD });
    expect(login.body.data.step).toBe('enrol');
    expect(login.headers['set-cookie']).toBeUndefined();
    const setup = await agent.post('/api/platform/auth/mfa/setup').send({ challengeId: login.body.data.challengeId });
    expect(setup.body.data.otpauthUrl).toMatch(/^otpauth:\/\/totp\/Raahi%20Ops:ops-viewer%40raahi\.example\?secret=[A-Z2-7]+/);
    const secret = setup.body.data.secret.replace(/\s/g, '');
    // A repeat call (the page loading twice) shows the same secret, not a new one.
    const repeat = await agent.post('/api/platform/auth/mfa/setup').send({ challengeId: login.body.data.challengeId });
    expect(repeat.body.data.secret.replace(/\s/g, '')).toBe(secret);
    const wrong = await agent.post('/api/platform/auth/mfa/verify').send({ challengeId: login.body.data.challengeId, code: '000000' });
    expect(wrong.body.error.code).toBe('INVALID_CODE');
    const ok = await agent.post('/api/platform/auth/mfa/verify').send({ challengeId: login.body.data.challengeId, code: totpAt(secret, currentStep()) });
    expect(ok.body.data.user).toMatchObject({ email: 'ops-viewer@raahi.example', role: 'viewer' });
    expect(ok.body.data.recoveryCodes).toHaveLength(10);
    expect(ok.headers['set-cookie'][0]).toMatch(/rh_ops=.*Path=\/api\/platform.*HttpOnly.*SameSite=Strict/);
    expect((await agent.get('/api/platform/auth/me')).body.data.user.role).toBe('viewer');

    // Sign out, then back in with a recovery code (used up afterwards).
    await agent.post('/api/platform/auth/logout').send({});
    expect((await agent.get('/api/platform/auth/me')).status).toBe(404);
    const again = await agent.post('/api/platform/auth/login').send({ email: 'ops-viewer@raahi.example', password: PASSWORD });
    expect(again.body.data.step).toBe('mfa');
    const rc = ok.body.data.recoveryCodes[0];
    expect((await agent.post('/api/platform/auth/recovery').send({ challengeId: again.body.data.challengeId, code: rc })).status).toBe(200);
    const third = await agent.post('/api/platform/auth/login').send({ email: 'ops-viewer@raahi.example', password: PASSWORD });
    expect((await agent.post('/api/platform/auth/recovery').send({ challengeId: third.body.data.challengeId, code: rc })).body.error.code).toBe('INVALID_CODE');
  });

  it('locks the account after 5 wrong passwords (423 with the unlock time)', async () => {
    for (let i = 0; i < 4; i++) {
      expect((await api().post('/api/platform/auth/login').send({ email: 'ops-support@raahi.example', password: 'wrong-password-1' })).status).toBe(401);
    }
    const locked = await api().post('/api/platform/auth/login').send({ email: 'ops-support@raahi.example', password: 'wrong-password-1' });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
    expect(locked.body.message).toMatch(/locked until/);
    expect((await api().post('/api/platform/auth/login').send({ email: 'ops-support@raahi.example', password: PASSWORD })).status).toBe(423);
    await PlatformUserModel.updateOne({ email: 'ops-support@raahi.example' }, { $unset: { lockUntil: 1 } });
  });

  it('logout everywhere ends every session', async () => {
    const a = await opsAgent('ops-finance@raahi.example');
    expect((await a.get('/api/platform/auth/me')).status).toBe(200);
    await a.post('/api/platform/auth/logout').send({ everywhere: true });
    expect((await a.get('/api/platform/auth/me')).status).toBe(404);
    await PlatformUserModel.updateOne({ email: 'ops-finance@raahi.example' }, { mfaEnabled: false }); // re-enrol later
  });
});

describe('roles', () => {
  it('each role is limited to its capabilities (403 when signed in)', async () => {
    const owner = await as(OWNER);
    nexusId = String((await InstitutionModel.findOne({ institutionCode: '123' }).lean())!._id);
    expect((await owner.get('/api/platform/team')).status).toBe(200);
    const support = await as('ops-support@raahi.example');
    expect((await support.get('/api/platform/invoices')).status).toBe(403);
    expect((await support.get(`/api/platform/schools/${nexusId}`)).status).toBe(200);
    expect((await support.post('/api/platform/schools').send({})).status).toBe(400); // validated, then…
    const finance = await as('ops-finance@raahi.example');
    expect((await finance.get('/api/platform/invoices')).status).toBe(200);
    expect((await finance.get('/api/platform/schools/next-code')).status).toBe(403);
    expect((await finance.get('/api/platform/team')).status).toBe(403);
    const admin = await as('ops-admin@raahi.example');
    expect((await admin.get('/api/platform/settings')).status).toBe(403);
    expect((await admin.get('/api/platform/schools/next-code')).body.data.code).toBe('312');
  });
});

describe('support sessions', () => {
  it('opens the school portal read-only, logs on both sides, and ends on demand', async () => {
    const support = await as('ops-support@raahi.example');
    const res = await support.post(`/api/platform/schools/${nexusId}/support-sessions`).send({ reason: 'Helping Meera with marks import', minutes: 30 });
    expect(res.status).toBe(201);
    const link = new URL(res.body.data.link);
    expect(link.pathname).toMatch(/^\/api\/support\/.+/);

    const visit = await api().get(link.pathname);
    expect(visit.status).toBe(302);
    expect(visit.headers.location).toMatch(/\/institution$/);
    const cookie = visit.headers['set-cookie'][0].split(';')[0];
    expect((await api().get(link.pathname)).status).toBe(410); // one use

    const me = await api().get('/api/auth/me').set('Cookie', cookie);
    expect(me.body.data).toMatchObject({ role: 'institution_admin', supportSession: { staffName: 'Sara Thomas', reason: 'Helping Meera with marks import' } });
    expect((await api().get('/api/admin/structure').set('Cookie', cookie)).status).toBe(200);
    const write = await api().post('/api/admin/classes').set('Cookie', cookie).send({ grade: '8', section: 'Z' });
    expect(write.status).toBe(403);
    expect(write.body.error.code).toBe('SUPPORT_READ_ONLY');
    expect((await api().get(`/api/admin/students/${AISHA}/notes`).set('Cookie', cookie)).status).toBe(403);
    expect((await api().post('/api/admin/reports/preview').set('Cookie', cookie).send({ type: 'student_list' })).status).toBe(200);

    const active = await support.get('/api/platform/support-sessions');
    expect(active.body.data[0]).toMatchObject({ schoolName: 'Nexus International School', staffName: 'Sara Thomas' });
    await support.delete(`/api/platform/support-sessions/${res.body.data.id}`);
    expect((await api().get('/api/auth/me').set('Cookie', cookie)).status).toBe(401);

    const schoolLog = await (await as(OWNER)).get(`/api/platform/schools/${nexusId}/activity?pageSize=5`);
    const actions = schoolLog.body.data.items.map((x: any) => x.action);
    expect(actions.some((a: string) => a.includes('Raahi support started viewing'))).toBe(true);
    expect(actions.some((a: string) => a.includes('Raahi support stopped viewing'))).toBe(true);
  });
});

describe('company team', () => {
  it('invites a member, who sets a password and must enrol the authenticator app', async () => {
    const owner = await as(OWNER);
    const res = await owner.post('/api/platform/team').send({ name: 'Kiran Patel', email: 'kiran@raahi.example', role: 'support' });
    expect(res.body.data).toMatchObject({ status: 'invited', mfaEnabled: false, invitedBy: 'Dev Kapoor' });
    expect((await owner.post('/api/platform/team').send({ name: 'Kiran', email: 'kiran@raahi.example', role: 'support' })).body.error.code).toBe('DUPLICATE_EMAIL');
    const text = [...sentMessages()].reverse().find((m) => m.to === 'kiran@raahi.example')!.text;
    expect(text).toContain('http://ops.test/invite/');
    const token = decodeURIComponent(text.match(/\/invite\/(\S+)/)![1]!);
    expect((await api().get(`/api/platform/invites/${token}`)).body.data).toMatchObject({ email: 'kiran@raahi.example', role: 'support', invitedBy: 'Dev Kapoor' });
    expect((await api().post(`/api/platform/invites/${token}/accept`).send({ name: 'Kiran Patel', password: 'short' })).status).toBe(400);
    const accepted = await api().post(`/api/platform/invites/${token}/accept`).send({ name: 'Kiran Patel', password: 'a-long-password-1' });
    expect(accepted.body.data.step).toBe('enrol');
    expect((await api().get(`/api/platform/invites/${token}`)).status).toBe(404);
  });

  it('owners cannot disable or demote themselves', async () => {
    const owner = await as(OWNER);
    const me = (await owner.get('/api/platform/auth/me')).body.data.user;
    expect((await owner.post(`/api/platform/team/${me.id}/disable`)).body.error.code).toBe('INVALID_STATE');
    expect((await owner.patch(`/api/platform/team/${me.id}`).send({ role: 'admin' })).body.error.code).toBe('INVALID_STATE');
  });

  it('records everything in the audit log (with CSV export)', async () => {
    const owner = await as(OWNER);
    const log = await owner.get('/api/platform/audit?action=support%20session');
    expect(log.body.data.items.length).toBeGreaterThanOrEqual(2);
    expect(log.body.data.items[0]).toMatchObject({ actorName: 'Sara Thomas', schoolName: 'Nexus International School' });
    const csv = await owner.get('/api/platform/audit.csv?action=Invited');
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\n')[0]).toBe('time,actor,role,action,school,reason,ip');
    expect(csv.text).toContain('Invited Kiran Patel as support');
  });
});

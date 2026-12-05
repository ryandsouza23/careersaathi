import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, AISHA, PASSWORD, api, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

describe('authentication', () => {
  it('signs a student in with their institution ID and sets an httpOnly cookie', async () => {
    const res = await api().post('/api/auth/login').send({ identifier: AISHA, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, error: null });
    expect(res.body.data.user).toMatchObject({
      name: 'Aisha Sharma',
      role: 'student',
      studentId: AISHA,
      institutionCode: '123',
      institutionName: 'Nexus International School',
    });
    expect(res.body.data.token).toEqual(expect.any(String));
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/cs_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
  });

  it('signs staff in by email (case-insensitive)', async () => {
    const res = await api().post('/api/auth/login').send({ identifier: 'ADMIN@nexus.example', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('institution_admin');
    expect(res.body.data.user.studentId).toBeUndefined();
  });

  it('rejects a wrong password and an unknown user with the same error', async () => {
    const wrong = await api().post('/api/auth/login').send({ identifier: ADMIN, password: 'nope' });
    const unknown = await api().post('/api/auth/login').send({ identifier: 'ghost@nexus.example', password: 'nope' });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ success: false, data: null, error: { code: 'INVALID_CREDENTIALS' } });
    }
  });

  it('validates the login body', async () => {
    const res = await api().post('/api/auth/login').send({ identifier: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('restores the session with the cookie and with a bearer token', async () => {
    const login = await api().post('/api/auth/login').send({ identifier: AISHA, password: PASSWORD });
    const cookie = login.headers['set-cookie'];
    const viaCookie = await api().get('/api/auth/me').set('Cookie', cookie);
    expect(viaCookie.status).toBe(200);
    expect(viaCookie.body.data.studentId).toBe(AISHA);

    const viaBearer = await api().get('/api/auth/me').set('Authorization', `Bearer ${login.body.data.token}`);
    expect(viaBearer.status).toBe(200);
  });

  it('returns 401 UNAUTHORIZED without a session or with a forged token', async () => {
    const none = await api().get('/api/auth/me');
    expect(none.status).toBe(401);
    expect(none.body.error.code).toBe('UNAUTHORIZED');
    const forged = await api().get('/api/auth/me').set('Authorization', 'Bearer not.a.jwt');
    expect(forged.status).toBe(401);
  });

  it('logout revokes earlier tokens', async () => {
    const login = await api().post('/api/auth/login').send({ identifier: 'instructor@nexus.example', password: PASSWORD });
    const token = login.body.data.token;
    const out = await api().post('/api/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(200);
    const after = await api().get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(401);
  });

  it('locks an account after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await api().post('/api/auth/login').send({ identifier: '1230042', password: 'wrong-password' });
    }
    const locked = await api().post('/api/auth/login').send({ identifier: '1230042', password: PASSWORD });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('reports configuration on /api/health without secrets', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', database: 'connected', voiceProvider: 'heykoala' });
    expect(JSON.stringify(res.body)).not.toMatch(/test-heykoala-key|test-webhook-secret/);
  });
});

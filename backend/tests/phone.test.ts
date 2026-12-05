import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CounsellingSessionModel } from '../src/models';
import { onSessionEvent, type LiveEvent } from '../src/sockets/sessionSocket';
import { AISHA, RAHUL, WEBHOOK_KEY, api, as, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);

const configHook = (body: object) => api().post(`/api/voice/config?key=${WEBHOOK_KEY}`).send(body);

describe('inbound phone calls (student dials the event number)', () => {
  it('identifies the student by their registered mobile and starts a phone session', async () => {
    const events: LiveEvent[] = [];
    const off = onSessionEvent((e) => events.push(e));
    // Aisha's seeded mobile is +919999900024; callers may send it in any format.
    const res = await configHook({ room_name: 'sip-room-1', phone_number: '+91 99999 00024', metadata: {} });
    off();
    expect(res.status).toBe(200);
    expect(res.body.allow).toBeUndefined();
    expect(res.body.system_prompt).toContain('Aisha Sharma');
    const sessionId = res.body.metadata.sessionId;
    expect(res.body.metadata.studentId).toBe(AISHA);

    const s = await CounsellingSessionModel.findOne({ sessionId }).lean();
    expect(s).toMatchObject({ channel: 'phone', direction: 'inbound', status: 'in_progress', identityVerified: true, roomName: 'sip-room-1' });
    expect(events.find((e) => e.type === 'identity_verified')?.payload.method).toBe('registered_mobile_match');

    const history = await (await as(AISHA)).get(`/api/students/${AISHA}/sessions`);
    expect(history.body.data[0]).toMatchObject({ sessionId, channel: 'phone', direction: 'inbound' });
  });

  it('refuses callers whose number is not registered', async () => {
    const res = await configHook({ room_name: 'sip-room-2', phone_number: '+91 90000 11111' });
    expect(res.body).toEqual({ allow: false, reason: 'UNKNOWN_CALLER' });
  });

  it('refuses a second call while the student is already on one', async () => {
    const res = await configHook({ room_name: 'sip-room-3', phone_number: '9999900024' });
    expect(res.body).toEqual({ allow: false, reason: 'CALL_IN_PROGRESS' });
  });

  it('refuses a phone session when the line number does not match the student', async () => {
    const s = await CounsellingSessionModel.create({
      sessionId: 'CS-0900',
      studentId: RAHUL,
      institutionId: (await CounsellingSessionModel.findOne({ studentId: RAHUL }).lean())!.institutionId,
      provider: 'heykoala',
      channel: 'phone',
      direction: 'outbound',
      status: 'initiated',
      requestedAt: new Date(),
    });
    const res = await configHook({ phone_number: '+91 99999 00024', metadata: { sessionId: s.sessionId, studentId: RAHUL } });
    expect(res.body).toEqual({ allow: false, reason: 'PHONE_MISMATCH' });
  });
});

describe('outbound phone calls (we ring the student)', () => {
  it('is refused clearly until the /call request format is configured', async () => {
    const res = await (await as('1230057')).post('/api/students/1230057/request-call', { channel: 'phone' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PHONE_NOT_CONFIGURED');
  });
});

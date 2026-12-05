import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FollowUpModel } from '../src/models';
import { onSessionEvent, type LiveEvent } from '../src/sockets/sessionSocket';
import { nearestAllowedSlot } from '../src/services/followUpService';
import { localParts, spokenDateTime, zonedToUtc } from '../src/utils/timeZone';
import { AISHA, WEBHOOK_KEY, api, as, heyKoalaFetchMock, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);
afterEach(() => vi.unstubAllGlobals());

const TZ = 'Asia/Kolkata';
/** YYYY-MM-DD in India time, `days` from today. */
function istDate(days: number) {
  const p = localParts(new Date(Date.now() + days * 86_400_000), TZ);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

describe('time zone helpers', () => {
  it('converts India wall-clock time to UTC and back to words', () => {
    const at = zonedToUtc('2026-12-09', '17:00', TZ)!;
    expect(at.toISOString()).toBe('2026-12-09T11:30:00.000Z');
    expect(spokenDateTime(at, TZ)).toMatch(/9 December at 5:00 pm$/);
    expect(zonedToUtc('2026-02-31', '10:00', TZ)).toBeNull();
    expect(zonedToUtc('next tuesday', '5pm', TZ)).toBeNull();
  });

  it('suggests the next allowed slot (9 am – 9 pm)', () => {
    const now = zonedToUtc('2026-12-05', '22:30', TZ)!;
    const slot = nearestAllowedSlot(now, now)!;
    expect(localParts(slot, TZ)).toMatchObject({ day: 6, hour: 9, minute: 0 });
  });
});

describe('follow-up booked by the agent during a call', () => {
  let sessionId: string;
  let cfg: any;
  const toolPath = () => new URL(cfg.tools.find((t: any) => t.name === 'schedule_follow_up').url).pathname;
  const book = (body: object) => api().post(toolPath()).set('x-webhook-key', WEBHOOK_KEY).send(body);

  it('gives the agent today\'s date, the rules and the schedule_follow_up tool', async () => {
    const mock = heyKoalaFetchMock();
    vi.stubGlobal('fetch', mock.fn);
    const res = await (await as(AISHA)).post(`/api/students/${AISHA}/request-call`, { channel: 'web' });
    sessionId = res.body.data.sessionId;
    cfg = (await api().post(`/api/voice/config?key=${WEBHOOK_KEY}`).send({ room_name: res.body.data.room_name, metadata: { studentId: AISHA, sessionId } })).body;
    expect(cfg.system_prompt).toContain('FOLLOW-UP CONVERSATION');
    expect(cfg.system_prompt).toMatch(/Right now it is .+\(\d{4}-\d{2}-\d{2}\), .+ in India \(IST\)/);
    expect(cfg.system_prompt).toContain('between 9 am and 9 pm India time');
    const tool = cfg.tools.find((t: any) => t.name === 'schedule_follow_up');
    expect(tool).toMatchObject({ method: 'POST', headers: { 'x-webhook-key': WEBHOOK_KEY } });
    expect(tool.parameters.map((p: any) => p.name)).toEqual(['date', 'time', 'topics', 'channel']);
  });

  it('refuses past, late-night and unreadable times and suggests the nearest slot', async () => {
    const past = await book({ date: istDate(-1), time: '17:00' });
    expect(past.body).toMatchObject({ scheduled: false, reason: 'in_past' });
    expect(past.body.nearest_available).toEqual(expect.any(String));

    const night = await book({ date: istDate(2), time: '23:30' });
    expect(night.body).toMatchObject({ scheduled: false, reason: 'outside_hours', nearest_available_time: '09:00' });

    const garbled = await book({ date: 'next tuesday', time: '5pm' });
    expect(garbled.body).toMatchObject({ scheduled: false, reason: 'invalid' });
  });

  it('books a valid time, confirms it in words and tells the live screen', async () => {
    const events: LiveEvent[] = [];
    const off = onSessionEvent((e) => events.push(e));
    const res = await book({ date: istDate(3), time: '17:00', topics: 'biotechnology courses, subject choices', channel: 'phone' });
    off();
    expect(res.body).toMatchObject({ scheduled: true, topics: ['biotechnology courses', 'subject choices'] });
    expect(res.body.when).toMatch(/at 5:00 pm$/);
    expect(res.body.message).toMatch(/dashboard/);
    expect(res.body.message).toMatch(/do not promise/);
    expect(events.find((e) => e.type === 'profile_updated')?.payload).toMatchObject({ field: 'follow_up', text: expect.stringMatching(/^Follow-up booked: /) });
  });

  it('booking again replaces the earlier follow-up', async () => {
    const res = await book({ date: istDate(4), time: '10:30', topics: 'music therapy' });
    expect(res.body.scheduled).toBe(true);
    expect(await FollowUpModel.countDocuments({ studentId: AISHA, status: 'scheduled' })).toBe(1);
  });

  it('shows the upcoming follow-up to the student, and only the date to staff', async () => {
    const mine = await (await as(AISHA)).get(`/api/students/${AISHA}/follow-ups`);
    expect(mine.body.data.upcoming).toMatchObject({ topics: ['music therapy'], status: 'scheduled', reminder: 'dashboard' });
    expect(mine.body.data.upcoming.whenText).toMatch(/at 10:30 am$/);
    const staff = await (await as('admin@nexus.example')).get(`/api/students/${AISHA}/follow-ups`);
    expect(staff.body.data.upcoming.topics).toBeUndefined();
    expect(staff.body.data.upcoming.scheduledFor).toBe(mine.body.data.upcoming.scheduledFor);
  });

  it('only the student can cancel', async () => {
    const id = (await (await as(AISHA)).get(`/api/students/${AISHA}/follow-ups`)).body.data.upcoming.id;
    expect((await (await as('1230031')).delete(`/api/follow-ups/${id}`)).status).toBe(403);
    const ok = await (await as(AISHA)).delete(`/api/follow-ups/${id}`);
    expect(ok.body.data.status).toBe('cancelled');
    await (await as(AISHA)).post(`/api/sessions/${sessionId}/end`);
  });

  it('the next call picks up the agreed topics and the follow-up is marked done', async () => {
    const institutionId = (await FollowUpModel.findOne({ studentId: AISHA }).lean())!.institutionId;
    const due = await FollowUpModel.create({
      studentId: AISHA,
      institutionId,
      scheduledFor: new Date(Date.now() + 30 * 60_000),
      topics: ['biotechnology courses'],
    });
    const mock = heyKoalaFetchMock();
    vi.stubGlobal('fetch', mock.fn);
    const res = await (await as(AISHA)).post(`/api/students/${AISHA}/request-call`, { channel: 'web' });
    const next = await api().post(`/api/voice/config?key=${WEBHOOK_KEY}`).send({
      room_name: res.body.data.room_name,
      metadata: { studentId: AISHA, sessionId: res.body.data.sessionId },
    });
    expect(next.body.system_prompt).toContain('THIS IS THE FOLLOW-UP THE STUDENT BOOKED LAST TIME');
    expect(next.body.system_prompt).toContain('Topics agreed to pick up: biotechnology courses.');
    expect(await FollowUpModel.findById(due._id).lean()).toMatchObject({ status: 'completed', completedSessionId: res.body.data.sessionId });
  });

  it('phone callers can book only after their code is verified', async () => {
    const gate = (await api().post(`/api/voice/config?key=${WEBHOOK_KEY}`).send({ room_name: 'sip-fu', phone_number: '+919000000000' })).body;
    const tool = gate.tools.find((t: any) => t.name === 'schedule_follow_up');
    expect(tool.url).toMatch(/\/api\/voice\/tools\/PA-[^/]+\/schedule-follow-up$/);
    const res = await api().post(new URL(tool.url).pathname).set('x-webhook-key', WEBHOOK_KEY).send({ date: istDate(2), time: '17:00' });
    expect(res.body.scheduled).toBe(false);
  });
});

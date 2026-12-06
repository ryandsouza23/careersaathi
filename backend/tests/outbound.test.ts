import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConversationMessageModel, CounsellingSessionModel, FollowUpModel, ProviderEventModel, StudentModel } from '../src/models';
import { waitForPipelines } from '../src/services/counsellingService';
import { runFollowUpTick } from '../src/services/followUpScheduler';
import { buildOutboundCallBody, toE164India } from '../src/services/heykoalaService';
import { AISHA, RAHUL, WEBHOOK_KEY, api, as, heyKoalaFetchMock, setupDatabase, teardownDatabase } from './helpers';

beforeAll(async () => {
  await setupDatabase();
  await StudentModel.updateOne({ studentId: AISHA }, { registeredMobile: '+91 98765 43210' });
});
afterAll(teardownDatabase);
afterEach(() => vi.unstubAllGlobals());

async function bookDue(studentId: string, minutesAgo = 1) {
  const s = await StudentModel.findOne({ studentId });
  return FollowUpModel.create({
    studentId,
    institutionId: s!.institutionId,
    scheduledFor: new Date(Date.now() - minutesAgo * 60_000),
    topics: ['design colleges', 'portfolio'],
  });
}

describe('outbound follow-up call (POST /call)', () => {
  it('normalises Indian mobiles and rejects placeholders', () => {
    expect(toE164India('98765 43210')).toBe('+919876543210');
    expect(toE164India('+91-98765-43210')).toBe('+919876543210');
    expect(toE164India('09876543210')).toBe('+919876543210');
    expect(toE164India('+910000012345')).toBeUndefined();
  });

  it('builds the request from the organisers\' example, with the session in the webhook URL', () => {
    const body = buildOutboundCallBody({ toNumber: '98765 43210', sessionId: 'CS-0042' });
    expect(body).toMatchObject({
      phone_numbers: ['+919876543210'],
      from_number: '+918000012345',
      sip_trunk_id: 'test-outbound-trunk',
      noise_cancellation: true,
      noise_cancellation_provider: 'krisp_viva',
      noise_cancellation_level: 75,
      recording_disclosure: true,
    });
    const url = new URL(body.webhook_url as string);
    expect(url.pathname).toBe('/api/voice/config');
    expect(url.searchParams.get('session')).toBe('CS-0042');
    expect(url.searchParams.get('key')).toBe(WEBHOOK_KEY);
    expect(body).not.toHaveProperty('metadata');
  });

  let sessionId: string;
  let followUpId: string;

  it('rings the student when a booked follow-up is due', async () => {
    const mock = heyKoalaFetchMock({ body: { success: true } });
    vi.stubGlobal('fetch', mock.fn);
    followUpId = String((await bookDue(AISHA))._id);

    const r = await runFollowUpTick();
    expect(r.called).toEqual([followUpId]);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]!.url).toBe('https://heykoala.test/api/call');
    expect((mock.calls[0]!.init.headers as Record<string, string>)['X-API-Key']).toBe('test-heykoala-key');
    const sent = JSON.parse(String(mock.calls[0]!.init.body));
    expect(sent.phone_numbers).toEqual(['+919876543210']);

    const session = await CounsellingSessionModel.findOne({ studentId: AISHA, direction: 'outbound' }).sort({ createdAt: -1 });
    expect(session).toMatchObject({ channel: 'phone', status: 'initiated' });
    sessionId = session!.sessionId;
    expect(new URL(sent.webhook_url).searchParams.get('session')).toBe(sessionId);
    expect(await ProviderEventModel.countDocuments({ endpoint: 'outbound', sessionId })).toBe(1);

    // The same minute again: already claimed, no second call.
    expect((await runFollowUpTick()).called).toEqual([]);
    expect(mock.calls).toHaveLength(1);
  });

  it('answers the config webhook from ?session= without any student details', async () => {
    const res = await api()
      .post(`/api/voice/config?key=${WEBHOOK_KEY}&session=${sessionId}`)
      .send({ room_name: 'outbound-room-1', phone_number: '+919876543210' });
    expect(res.body.allow).toBeUndefined();
    expect(res.body.first_message).toMatch(/calling for the follow-up chat you booked\. Am I speaking with Aisha\?/);
    expect(res.body.system_prompt).toContain('THIS IS AN OUTBOUND PHONE CALL');
    expect(res.body.system_prompt).toContain('last four digits of your CareerSaathi student ID');
    // Private details only after verify_student.
    expect(res.body.system_prompt).not.toContain('Topics agreed to pick up');
    expect(res.body.system_prompt).not.toContain('design colleges');
    expect(res.body.tools.map((t: any) => t.name)).toContain('verify_student');
    expect(new URL(res.body.call_event_webhook.webhook_url).searchParams.get('session')).toBe(sessionId);

    const s = await CounsellingSessionModel.findOne({ sessionId });
    expect(s).toMatchObject({ status: 'in_progress', roomName: 'outbound-room-1', identityVerified: false });
    expect((await FollowUpModel.findById(followUpId))!.status).toBe('scheduled');
  });

  it('verify_student: wrong digits are refused, the last four of the student ID unlock the context', async () => {
    const tool = (digits: string) =>
      api().post(`/api/voice/tools/${sessionId}/verify-student`).set('x-webhook-key', WEBHOOK_KEY).send({ digits });
    // Booking before verification is refused.
    const early = await api()
      .post(`/api/voice/tools/${sessionId}/schedule-follow-up`)
      .set('x-webhook-key', WEBHOOK_KEY)
      .send({ date: '2030-01-01', time: '10:00' });
    expect(early.body).toMatchObject({ scheduled: false });

    const wrong = await tool('1111');
    expect(wrong.body).toMatchObject({ verified: false, attempts_left: 2 });
    expect(wrong.body.student_context).toBeUndefined();

    const right = await tool(AISHA.slice(-4));
    expect(right.body.verified).toBe(true);
    expect(right.body.student_context).toContain('Topics agreed to pick up');
    expect((await CounsellingSessionModel.findOne({ sessionId }))!.identityVerified).toBe(true);
    expect((await FollowUpModel.findById(followUpId))!.status).toBe('completed');

    // Events with no metadata find the session through ?session=.
    const ev = await api()
      .post(`/api/voice/events?key=${WEBHOOK_KEY}&session=${sessionId}`)
      .send({ event: 'room_finished', room_name: 'outbound-room-1' });
    expect(ev.body.data).toMatchObject({ sessionId, kind: 'ended' });
  });

  it('keeps nothing from an outbound call where nobody confirmed being the student', async () => {
    vi.stubGlobal('fetch', heyKoalaFetchMock({ body: {} }).fn);
    const f = await bookDue(AISHA);
    expect((await runFollowUpTick()).called).toEqual([String(f._id)]);
    const s = await CounsellingSessionModel.findOne({ studentId: AISHA, direction: 'outbound', status: 'initiated' });
    const sid = s!.sessionId;
    await api().post(`/api/voice/config?key=${WEBHOOK_KEY}&session=${sid}`).send({ room_name: 'outbound-room-x' });
    await ConversationMessageModel.create({ sessionId: sid, studentId: AISHA, speaker: 'student', text: 'Aisha is not home', timestamp: new Date(), source: 'test' });
    await api().post(`/api/voice/events?key=${WEBHOOK_KEY}&session=${sid}`).send({ event: 'room_finished', room_name: 'outbound-room-x' });
    await waitForPipelines();
    const after = await CounsellingSessionModel.findOne({ sessionId: sid });
    expect(after).toMatchObject({ pipelineStatus: 'skipped_no_transcript', endReason: 'identity_not_verified' });
    expect(await ConversationMessageModel.countDocuments({ sessionId: sid })).toBe(0);
    await FollowUpModel.updateOne({ _id: f._id }, { status: 'cancelled' });
  });

  it('refuses ?session= for a session that was not an outbound call', async () => {
    const web = await CounsellingSessionModel.findOne({ direction: { $ne: 'outbound' } });
    const sid = web?.sessionId ?? 'CS-9999';
    const res = await api().post(`/api/voice/config?key=${WEBHOOK_KEY}&session=${sid}`).send({});
    expect(res.body).toMatchObject({ allow: false });
  });

  it('refuses when someone else\'s number is reported', async () => {
    vi.stubGlobal('fetch', heyKoalaFetchMock({ body: {} }).fn);
    const f = await bookDue(AISHA);
    const r = await runFollowUpTick();
    expect(r.called).toEqual([String(f._id)]);
    const s = await CounsellingSessionModel.findOne({ studentId: AISHA, direction: 'outbound', status: 'initiated' });
    const res = await api()
      .post(`/api/voice/config?key=${WEBHOOK_KEY}&session=${s!.sessionId}`)
      .send({ room_name: 'outbound-room-2', phone_number: '+919111111111' });
    expect(res.body).toMatchObject({ allow: false, reason: 'PHONE_MISMATCH' });
    await CounsellingSessionModel.updateOne({ sessionId: s!.sessionId }, { status: 'cancelled' });
    await FollowUpModel.updateOne({ _id: f._id }, { status: 'cancelled' });
  });

  it('skips students without a real mobile and retries an unanswered call once, then marks it missed', async () => {
    const mock = heyKoalaFetchMock({ body: {} });
    vi.stubGlobal('fetch', mock.fn);
    const noPhone = await bookDue(RAHUL); // seeded placeholder number
    const unanswered = await bookDue(AISHA);

    const first = await runFollowUpTick();
    expect(first.skipped).toContainEqual({ followUpId: String(noPhone._id), reason: 'no_valid_mobile' });
    expect(first.called).toEqual([String(unanswered._id)]);

    // Nobody picked up; 11 minutes later (retry gap 10): one retry.
    await CounsellingSessionModel.updateMany(
      { studentId: AISHA, direction: 'outbound', status: 'initiated' },
      { requestedAt: new Date(Date.now() - 10 * 60_000) },
    );
    const later = new Date(Date.now() + 11 * 60_000);
    const second = await runFollowUpTick(later);
    expect(second.called).toEqual([String(unanswered._id)]);

    // After the last retry's gap: missed. The no-phone one stays a dashboard reminder.
    const third = await runFollowUpTick(new Date(Date.now() + 22 * 60_000));
    expect(third.called).toEqual([]);
    expect(third.missed).toContain(String(unanswered._id));
    expect((await FollowUpModel.findById(noPhone._id))!.status).toBe('scheduled');
    expect(mock.calls.every((c) => c.url.endsWith('/call'))).toBe(true);
  });

  it('rings for a follow-up booked during a web call (channel "web") too', async () => {
    await CounsellingSessionModel.updateMany({ studentId: AISHA, status: { $in: ['pending', 'initiated', 'connecting', 'in_progress'] } }, { status: 'cancelled' });
    const mock = heyKoalaFetchMock({ body: {} });
    vi.stubGlobal('fetch', mock.fn);
    const f = await bookDue(AISHA);
    await FollowUpModel.updateOne({ _id: f._id }, { channel: 'web' });
    expect((await runFollowUpTick()).called).toEqual([String(f._id)]);
    expect(mock.calls[0]!.url).toMatch(/\/call$/);
  });

  it('closes a quiet web call (end event lost) that would block the follow-up call', async () => {
    await CounsellingSessionModel.updateMany({ studentId: AISHA, status: { $in: ['pending', 'initiated', 'connecting', 'in_progress'] } }, { status: 'cancelled' });
    await FollowUpModel.updateMany({ studentId: AISHA, status: 'scheduled' }, { status: 'cancelled' });
    const mock = heyKoalaFetchMock();
    vi.stubGlobal('fetch', mock.fn);
    const web = await (await as(AISHA)).post(`/api/students/${AISHA}/request-call`, { channel: 'web' });
    const webId = web.body.data.sessionId;
    await api().post(`/api/voice/config?key=${WEBHOOK_KEY}`).send({ room_name: web.body.data.room_name, metadata: { studentId: AISHA, sessionId: webId } });
    // The call went quiet 5 minutes ago and its end never arrived.
    await CounsellingSessionModel.updateOne({ sessionId: webId }, { startedAt: new Date(Date.now() - 5 * 60_000) });
    const f = await bookDue(AISHA);
    await FollowUpModel.updateOne({ _id: f._id }, { sessionId: webId });

    expect((await runFollowUpTick()).called).toEqual([String(f._id)]);
    expect((await CounsellingSessionModel.findOne({ sessionId: webId }))!.endReason).toBe('no_end_event_received');
    await waitForPipelines();
  });

  it('"Call my phone now" rings the student from the follow-up card, once a minute at most', async () => {
    await CounsellingSessionModel.updateMany({ studentId: AISHA, status: { $in: ['pending', 'initiated', 'connecting', 'in_progress'] } }, { status: 'cancelled' });
    await FollowUpModel.updateMany({ studentId: AISHA, status: 'scheduled' }, { status: 'cancelled' });
    const mock = heyKoalaFetchMock({ body: {} });
    vi.stubGlobal('fetch', mock.fn);
    const f = await bookDue(AISHA);
    const student = await as(AISHA);
    const res = await student.post(`/api/follow-ups/${f._id}/call-me`, {});
    expect(res.status).toBe(200);
    expect(res.body.data.sessionId).toMatch(/^CS-/);
    expect(mock.calls.at(-1)!.url).toMatch(/\/call$/);
    const again = await student.post(`/api/follow-ups/${f._id}/call-me`, {});
    expect(again.body.error?.code ?? again.body.code).toBeDefined();
    expect(again.status).toBe(429);
    const rahul = await as(RAHUL);
    expect((await rahul.post(`/api/follow-ups/${f._id}/call-me`, {})).status).toBe(403);
  });
});

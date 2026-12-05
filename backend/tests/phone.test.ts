import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CounsellingSessionModel } from '../src/models';
import { onSessionEvent, type LiveEvent } from '../src/sockets/sessionSocket';
import { setMockResponder } from '../src/services/bedrockService';
import { waitForPipelines } from '../src/services/counsellingService';
import { parseTranscriptFile, pickArtifactUrls } from '../src/services/callArtifactsService';
import { AISHA, RAHUL, WEBHOOK_KEY, api, as, cannedAnalysis, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);
afterEach(() => {
  vi.unstubAllGlobals();
  setMockResponder(undefined);
});

const configHook = (body: object) => api().post(`/api/voice/config?key=${WEBHOOK_KEY}`).send(body);
const tool = (url: string, body: object) => {
  const path = new URL(url).pathname;
  return api().post(path).set('x-webhook-key', WEBHOOK_KEY).send(body);
};
const attemptToolUrl = (cfg: any, name: string) => cfg.tools.find((t: any) => t.name === name).url as string;

describe('phone call with a one-time code', () => {
  let sessionId: string;
  let code: string;
  let gate: any;

  it('gives the student the number to dial and a short-lived code', async () => {
    const res = await (await as(AISHA)).post(`/api/students/${AISHA}/request-call`, { channel: 'phone' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ channel: 'phone', dialNumber: '+91 80000 12345', expiresInSeconds: 300 });
    expect(res.body.data.code).toMatch(/^\d{6}$/);
    sessionId = res.body.data.sessionId;
    code = res.body.data.code;
    const s = await CounsellingSessionModel.findOne({ sessionId }).select('+phoneCodeHash').lean();
    expect(s).toMatchObject({ channel: 'phone', direction: 'inbound', status: 'initiated' });
    expect(s!.phoneCodeHash).not.toContain(code); // only an HMAC is stored
  });

  it('can issue a new code while waiting', async () => {
    const res = await (await as(AISHA)).post(`/api/sessions/${sessionId}/phone-code`);
    expect(res.status).toBe(200);
    expect(res.body.data.code).toMatch(/^\d{6}$/);
    code = res.body.data.code;
  });

  it('asks an unknown caller for the code before revealing anything', async () => {
    const res = await configHook({ room_name: 'sip-room-1', phone_number: '+91 90000 11111', metadata: {} });
    expect(res.status).toBe(200);
    gate = res.body;
    expect(gate.first_message).toMatch(/six-digit code/);
    expect(gate.first_message).toMatch(/I'm an AI career guide/);
    expect(gate.system_prompt).toContain('verify_code');
    expect(gate.system_prompt).not.toContain('Aisha');
    expect(gate.tools.map((t: any) => t.name)).toEqual(['verify_code', 'report_concern', 'switch_language', 'career_insight', 'schedule_follow_up']);
    expect(gate.metadata.attemptId).toMatch(/^PA-/);

    const early = await tool(attemptToolUrl(gate, 'career_insight'), { question: 'What is biotech?' });
    expect(early.body.answer).toMatch(/verify_code/);
  });

  it('rejects a wrong code and counts down', async () => {
    const wrong = code === '000000' ? '111111' : '000000';
    const res = await tool(attemptToolUrl(gate, 'verify_code'), { code: wrong });
    expect(res.body).toMatchObject({ verified: false, attempts_left: 2 });
    const short = await tool(attemptToolUrl(gate, 'verify_code'), { code: '12' });
    expect(short.body).toMatchObject({ verified: false, attempts_left: 1 });
  });

  it('accepts the right code (spoken with spaces) and hands over the student context', async () => {
    const events: LiveEvent[] = [];
    const off = onSessionEvent((e) => events.push(e));
    const spoken = `${code.slice(0, 3)} ${code.slice(3)}`;
    const res = await tool(attemptToolUrl(gate, 'verify_code'), { code: spoken });
    off();
    expect(res.body).toMatchObject({ verified: true, student_first_name: 'Aisha', returning_student: true });
    expect(res.body.student_context).toContain('[Institution] Biology: 88/100');

    const s = await CounsellingSessionModel.findOne({ sessionId }).select('+phoneCodeHash').lean();
    expect(s).toMatchObject({ status: 'in_progress', identityVerified: true, roomName: 'sip-room-1', callStatus: 'connected' });
    expect(s!.phoneCodeHash).toBeUndefined();
    expect(events.find((e) => e.type === 'identity_verified')?.payload.method).toBe('phone_one_time_code');

    // Bedrock tool now works for this call.
    setMockResponder(() => 'Biotechnology uses living cells to make useful products.');
    const answer = await tool(attemptToolUrl(gate, 'career_insight'), { question: 'What is biotech?' });
    expect(answer.body.answer).toMatch(/living cells/);
  });

  it('a code works only once', async () => {
    const other = await configHook({ room_name: 'sip-room-2', phone_number: '+91 90000 22222' });
    const res = await tool(attemptToolUrl(other.body, 'verify_code'), { code });
    expect(res.body.verified).toBe(false);
  });

  it('expired codes are refused and the caller is cut off after too many tries', async () => {
    const r = await (await as(RAHUL)).post(`/api/students/${RAHUL}/request-call`, { channel: 'phone' });
    await CounsellingSessionModel.updateOne({ sessionId: r.body.data.sessionId }, { phoneCodeExpiresAt: new Date(Date.now() - 1000) });
    const call = await configHook({ room_name: 'sip-room-3', phone_number: '+91 90000 33333' });
    const url = attemptToolUrl(call.body, 'verify_code');
    expect((await tool(url, { code: r.body.data.code })).body).toMatchObject({ verified: false, attempts_left: 2 });
    await tool(url, { code: '999999' });
    await tool(url, { code: '999998' });
    const last = await tool(url, { code: r.body.data.code });
    expect(last.body).toMatchObject({ verified: false, attempts_left: 0 });
    await (await as(RAHUL)).post(`/api/sessions/${r.body.data.sessionId}/end`);
  });

  it('ignores call events for a caller who never verified', async () => {
    const res = await api().post(`/api/voice/events?key=${WEBHOOK_KEY}`).send({ event: 'room_finished', room_name: 'sip-room-2' });
    expect(res.status).toBe(200);
    expect(res.body.data.ignored).toBe(true);
  });

  it('refuses a phone session when the line number does not match the student (outbound safety check)', async () => {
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
    await CounsellingSessionModel.deleteOne({ _id: s._id });
  });
});

describe('post-call transcript and recording from Hey Koala', () => {
  it('reads the URLs and transcript formats flexibly', () => {
    expect(pickArtifactUrls({ recording_url: 'https://s3/r.ogg', transcript_url: null, expires_in: 3600 })).toEqual({
      recordingUrl: 'https://s3/r.ogg',
      expiresIn: 3600,
    });
    const livekitItems = JSON.stringify({ items: [
      { type: 'message', role: 'assistant', content: ['Hello Aisha!'] },
      { type: 'message', role: 'user', content: ['Hi, I like', 'biology.'] },
    ] });
    expect(parseTranscriptFile(livekitItems, 'x').map((t) => [t.speaker, t.text])).toEqual([
      ['assistant', 'Hello Aisha!'],
      ['student', 'Hi, I like biology.'],
    ]);
    expect(parseTranscriptFile('Agent: Hello\nUser: Hi', 'y').map((t) => t.speaker)).toEqual(['assistant', 'student']);
  });

  it('after the phone call ends, fetches the transcript (retrying until it exists) and builds the summary', async () => {
    const session = await CounsellingSessionModel.findOne({ studentId: AISHA, channel: 'phone', status: 'in_progress' }).lean();
    const sessionId = session!.sessionId;
    let lookups = 0;
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const u = String(url);
      if (u.startsWith('https://heykoala.test/api/test-artifacts')) {
        lookups++;
        expect(u).toContain('room_name=sip-room-1');
        const ready = lookups > 1;
        return Response.json({
          recording_url: 'https://s3.test/rec.ogg?sig=1',
          transcript_url: ready ? 'https://s3.test/transcript.json?sig=1' : null,
          expires_in: 900,
        });
      }
      if (u.startsWith('https://s3.test/transcript.json')) {
        return Response.json({ items: [
          { type: 'message', role: 'assistant', content: ['Hello Aisha, welcome back!'] },
          { type: 'message', role: 'user', content: ['I want to talk about music therapy.'] },
        ] });
      }
      throw new Error(`unexpected fetch ${u}`);
    });
    setMockResponder(() => cannedAnalysis());

    const end = await api().post(`/api/voice/events?key=${WEBHOOK_KEY}`).send({ event: 'room_finished', room_name: 'sip-room-1' });
    expect(end.status).toBe(200);
    await waitForPipelines();

    expect(lookups).toBe(2);
    const s = await CounsellingSessionModel.findOne({ sessionId }).lean();
    expect(s).toMatchObject({ status: 'completed', pipelineStatus: 'completed', recordingAvailable: true, transcriptKind: 'post_call' });

    const aisha = await as(AISHA);
    const t = await aisha.get(`/api/sessions/${sessionId}/transcript`);
    expect(t.body.data.messages.map((m: any) => m.speaker)).toEqual(['assistant', 'student']);
    expect((await aisha.get(`/api/sessions/${sessionId}/summary`)).status).toBe(200);
    const rec = await aisha.get(`/api/sessions/${sessionId}/recording`);
    expect(rec.body.data).toEqual({ url: 'https://s3.test/rec.ogg?sig=1', expiresIn: 900 });
    expect((await (await as('admin@nexus.example')).get(`/api/sessions/${sessionId}/recording`)).status).toBe(403);
  });
});

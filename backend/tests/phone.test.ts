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

  it('after a phone call ends, fetches the transcript (retrying until it exists) and builds the summary', async () => {
    const session = await CounsellingSessionModel.findOne({ studentId: AISHA, channel: 'phone' }).lean();
    const sessionId = session!.sessionId;
    let lookups = 0;
    vi.stubGlobal('fetch', async (url: string | URL) => {
      const u = String(url);
      if (u.startsWith('https://heykoala.test/api/test-artifacts')) {
        lookups++;
        expect(u).toContain('room_name=sip-room-1');
        const ready = lookups > 1; // first lookup: transcript not uploaded yet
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
    expect(t.body.data).toMatchObject({ kind: 'post_call' });
    expect(t.body.data.messages.map((m: any) => m.speaker)).toEqual(['assistant', 'student']);
    expect((await aisha.get(`/api/sessions/${sessionId}/summary`)).status).toBe(200);

    const rec = await aisha.get(`/api/sessions/${sessionId}/recording`);
    expect(rec.body.data).toEqual({ url: 'https://s3.test/rec.ogg?sig=1', expiresIn: 900 });
    expect((await (await as('admin@nexus.example')).get(`/api/sessions/${sessionId}/recording`)).status).toBe(403);
  });
});

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CareerRecommendationModel,
  ConversationMessageModel,
  CounsellingSessionModel,
  SessionSummaryModel,
  StudentMemoryModel,
} from '../src/models';
import { setMockResponder } from '../src/services/bedrockService';
import { waitForPipelines } from '../src/services/counsellingService';
import { onSessionEvent, type LiveEvent } from '../src/sockets/sessionSocket';
import { AISHA, RAHUL, WEBHOOK_KEY, api, as, cannedAnalysis, heyKoalaFetchMock, setupDatabase, teardownDatabase } from './helpers';

beforeAll(setupDatabase);
afterAll(teardownDatabase);
afterEach(() => {
  vi.unstubAllGlobals();
  setMockResponder(undefined);
});

const configHook = (body: object, key = WEBHOOK_KEY) => api().post(`/api/voice/config?key=${key}`).send(body);
const eventHook = (body: object, key = WEBHOOK_KEY) => api().post(`/api/voice/events?key=${key}`).send(body);

async function requestCall(studentId = AISHA) {
  const mock = heyKoalaFetchMock();
  vi.stubGlobal('fetch', mock.fn);
  const res = await (await as(studentId)).post(`/api/students/${studentId}/request-call`, { channel: 'web' });
  return { res, mock };
}

describe('request a call', () => {
  let sessionId: string;
  let roomName: string;

  it('creates the Hey Koala web call with the documented request and returns join details', async () => {
    const { res, mock } = await requestCall();
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      sessionId: 'CS-0005',
      token: 'lk-test-token',
      room_name: 'webcall-heykoala-1',
      agent_name: 'careersaathi-agent',
      livekit_url: 'wss://livekit.test',
    });
    sessionId = res.body.data.sessionId;
    roomName = res.body.data.room_name;

    expect(mock.calls).toHaveLength(1);
    const { url, init } = mock.calls[0];
    expect(url).toBe('https://heykoala.test/api/webCall');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-API-Key']).toBe('test-heykoala-key');
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      participant_name: 'Aisha Sharma',
      participant_identity: `student-${AISHA}-CS-0005`,
      webhook_url: `https://api.careersaathi.test/api/voice/config?key=${WEBHOOK_KEY}`,
      metadata: { studentId: AISHA, sessionId: 'CS-0005' },
      noise_cancellation: true,
      noise_cancellation_provider: 'krisp_viva',
      noise_cancellation_level: 75,
    });

    // The provider key never reaches the browser.
    expect(JSON.stringify(res.body)).not.toContain('test-heykoala-key');

    const stored = await CounsellingSessionModel.findOne({ sessionId }).lean();
    expect(stored).toMatchObject({ status: 'initiated', roomName, provider: 'heykoala', studentId: AISHA });
  });

  it('replaces a call that was requested but never joined', async () => {
    const { res, mock } = await requestCall();
    expect(res.status).toBe(201);
    expect(mock.calls).toHaveLength(1);
    const old = await CounsellingSessionModel.findOne({ sessionId }).lean();
    expect(old).toMatchObject({ status: 'cancelled', endReason: 'replaced_by_new_request' });
    sessionId = res.body.data.sessionId;
    roomName = res.body.data.room_name;
  });

  it('only lets the student request their own call', async () => {
    const res = await (await as(RAHUL)).post(`/api/students/${AISHA}/request-call`, { channel: 'web' });
    expect(res.status).toBe(403);
  });

  describe('agent configuration webhook', () => {
    it('rejects requests without the webhook key', async () => {
      const res = await configHook({ room_name: roomName, metadata: { studentId: AISHA, sessionId } }, 'wrong');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_WEBHOOK_KEY');
    });

    it('refuses mismatched metadata with the documented {"allow": false}', async () => {
      const cases: [object, string][] = [
        [{ room_name: roomName, metadata: { studentId: RAHUL, sessionId } }, 'METADATA_MISMATCH'],
        [{ room_name: 'other-room', metadata: { studentId: AISHA, sessionId } }, 'METADATA_MISMATCH'],
        [{ room_name: roomName, metadata: { studentId: AISHA, sessionId: 'CS-9999' } }, 'SESSION_NOT_FOUND'],
        [{}, 'INVALID_METADATA'],
      ];
      for (const [body, reason] of cases) {
        const res = await configHook(body);
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ allow: false, reason });
      }
    });

    it('returns the agent configuration with source-labelled student context', async () => {
      const events: LiveEvent[] = [];
      const off = onSessionEvent((e) => events.push(e));
      const started = Date.now();
      const res = await configHook({ room_name: roomName, phone_number: 'unknown', metadata: { studentId: AISHA, sessionId } });
      off();
      expect(Date.now() - started).toBeLessThan(10000);
      expect(res.status).toBe(200);

      const cfg = res.body;
      expect(cfg.success).toBeUndefined(); // raw config, not the API envelope
      expect(cfg).toMatchObject({
        model_type: 'standard',
        uninterruptible_greeting: false,
        stt_config: { provider: 'sarvam', config: { model: 'saaras:v3', language: 'en-IN' } },
        tts_config: { provider: 'sarvam', config: { model: 'bulbul:v3', target_language_code: 'en-IN', speaker: 'shubh' } },
        vad_config: { min_silence_duration: 0.55, min_interruption_words: 0, resume_false_interruption: true },
        tools: [
          {
            name: 'career_insight',
            method: 'POST',
            url: `https://api.careersaathi.test/api/voice/tools/${sessionId}/career-insight`,
            headers: { 'x-webhook-key': WEBHOOK_KEY },
            parameters: [
              expect.objectContaining({ name: 'question', required: true, location: 'body' }),
              expect.objectContaining({ name: 'what_we_learned', location: 'body' }),
            ],
          },
          expect.objectContaining({ name: 'schedule_follow_up', method: 'POST' }),
          expect.objectContaining({ name: 'report_concern', method: 'POST' }),
          expect.objectContaining({ name: 'switch_language', method: 'POST' }),
        ],
        first_message: expect.stringMatching(/^Hello Aisha, welcome back! It's CareerSaathi, your AI career guide\./),
        thinking_sound: true,
        background_sound: false,
        max_call_duration: 480,
        max_silence_seconds: 60,
        inactivity_timeout: 20,
        inactivity_message: expect.stringContaining('still there'),
        llm_config: { provider: 'inference', config: { model: 'openai/gpt-5.4-mini', temperature: 0.4 } },
        call_event_webhook: {
          webhook_url: `https://api.careersaathi.test/api/voice/events?key=${WEBHOOK_KEY}&session=${sessionId}`,
          call_events: ['room_started', 'room_finished', 'participant_joined', 'participant_left'],
        },
        metadata: { sessionId, studentId: AISHA },
      });

      const prompt: string = cfg.system_prompt;
      expect(prompt).toContain('You are CareerSaathi');
      expect(prompt).toContain('[Institution] Name: Aisha Sharma. Class 10');
      expect(prompt).toContain('[Institution] Biology: 88/100');
      expect(prompt).toContain('[Institution] Mathematics: 79/100');
      expect(prompt).toContain('[Student said] Interests: Biology, Music, Painting, Cricket.');
      expect(prompt).toContain('[Student said] Hobbies (questionnaire): Biology, Music, Painting, Cricket.');
      expect(prompt).toContain('[AI hypothesis] (insight) May enjoy work that combines scientific and creative skills');
      expect(prompt).toContain('Compare research and applied science');
      expect(prompt).toContain('Biotechnology: exploring');
      expect(prompt).not.toMatch(/\+91|9999900024/); // no phone number in the prompt
      expect(prompt).toContain('career_insight');
      expect(prompt).toContain('UNDERSTAND FIRST, SUGGEST LATER');
      expect(prompt).toContain('GO THREE LAYERS DEEP');

      const stored = await CounsellingSessionModel.findOne({ sessionId }).lean();
      expect(stored).toMatchObject({ status: 'in_progress', identityVerified: true, callStatus: 'connected' });
      expect(events.map((e) => e.type)).toEqual(['identity_verified', 'call_status']);
    });
  });

  it('refuses a second call once the first one is connected', async () => {
    const { res, mock } = await requestCall();
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CALL_IN_PROGRESS', details: { sessionId } });
    expect(mock.calls).toHaveLength(0);
  });

  describe('career_insight tool (AWS Bedrock during the call)', () => {
    const tool = (body: object, key = WEBHOOK_KEY) =>
      api().post(`/api/voice/tools/${sessionId}/career-insight`).set('x-webhook-key', key).send(body);

    it('answers with the reasoning engine, scrubbing fees and salaries', async () => {
      let seenPrompt = '';
      setMockResponder((opts) => {
        seenPrompt = opts.prompt;
        return '**Biotechnology** uses living cells to make medicines and better crops. Fees are about ₹3 lakh a year. Biology and chemistry help most.';
      });
      const res = await tool({ question: 'What does a biotechnologist do?' });
      expect(res.status).toBe(200);
      expect(res.body.answer).toBe('Biotechnology uses living cells to make medicines and better crops. Biology and chemistry help most.');
      expect(seenPrompt).toContain('Class 10 student');
      expect(seenPrompt).toContain('What does a biotechnologist do?');
      // Not part of the spoken transcript, but kept for the summary.
      const stored = await ConversationMessageModel.findOne({ sessionId, source: 'bedrock_tool' }).lean();
      expect(stored!.speaker).toBe('system');
    });

    it('rejects a wrong key and falls back gracefully when the engine fails', async () => {
      expect((await tool({ question: 'Hi there' }, 'wrong')).status).toBe(401);
      setMockResponder(() => {
        throw new Error('timeout');
      });
      const res = await tool({ question: 'What is data science?' });
      expect(res.status).toBe(200);
      expect(res.body.answer).toMatch(/official websites/);
    });
  });

  describe('call event webhook', () => {
    it('stores provider transcript turns once and broadcasts them', async () => {
      const events: LiveEvent[] = [];
      const off = onSessionEvent((e) => events.push(e));
      const turn = {
        event: 'transcript',
        room_name: roomName,
        metadata: { sessionId, studentId: AISHA },
        event_id: 'evt-1',
        role: 'user',
        text: 'I really enjoy biology practicals.',
      };
      expect((await eventHook(turn)).status).toBe(200);
      expect((await eventHook(turn)).status).toBe(200); // duplicate delivery
      await eventHook({ ...turn, event_id: 'evt-2', role: 'assistant', text: 'What do you enjoy most about them?' });
      await eventHook({ ...turn, event_id: 'evt-3', text: 'I enjoy', final: false }); // interim
      off();

      const stored = await ConversationMessageModel.find({ sessionId, speaker: { $ne: 'system' } }).sort({ timestamp: 1 }).lean();
      expect(stored.map((m) => [m.speaker, m.text, m.kind])).toEqual([
        ['student', 'I really enjoy biology practicals.', 'live'],
        ['assistant', 'What do you enjoy most about them?', 'live'],
      ]);
      expect(events.map((e) => [e.type, e.payload.speaker, e.payload.final])).toEqual([
        ['transcript', 'student', true],
        ['ai_response', 'assistant', true],
        ['transcript', 'student', false],
      ]);
      expect(events[0].payload.source).toBe('heykoala_webhook');
    });

    it('lets the student read the live transcript', async () => {
      const res = await (await as(AISHA)).get(`/api/sessions/${sessionId}/transcript`);
      expect(res.status).toBe(200);
      expect(res.body.data.kind).toBe('live');
      expect(res.body.data.messages).toHaveLength(2);
    });

    it('rejects events for another student', async () => {
      const res = await eventHook({ event: 'call_ended', metadata: { sessionId, studentId: RAHUL } });
      expect(res.status).toBe(403);
    });

    it('on call end stores duration and generates summary, memory and recommendations', async () => {
      setMockResponder(() => cannedAnalysis('m3'));
      const events: LiveEvent[] = [];
      const off = onSessionEvent((e) => events.push(e));

      const res = await eventHook({
        event: 'call_completed',
        room_name: roomName,
        call_id: 'hk-call-123',
        duration: 412,
        metadata: { sessionId, studentId: AISHA },
      });
      expect(res.status).toBe(200);
      await waitForPipelines();
      off();

      const session = await CounsellingSessionModel.findOne({ sessionId }).lean();
      expect(session).toMatchObject({
        status: 'completed',
        durationSeconds: 412,
        providerCallId: 'hk-call-123',
        pipelineStatus: 'completed',
        callStatus: 'summary_ready',
      });
      expect(session!.summaryId).toBeTruthy();
      expect(session!.recordingUrl).toBeUndefined();

      const summary = await SessionSummaryModel.findOne({ sessionId }).lean();
      expect(summary).toMatchObject({ topicsDiscussed: ['Biology', 'Music'], isMock: true });

      // Volatile facts (fees) are scrubbed from recommendations.
      const rec = await CareerRecommendationModel.findOne({ sessionId }).lean();
      expect(rec!.pathways[0].requirements).toEqual(['Check current details on the official website.']);
      expect(rec!.pathways[0].needsVerification).toBe(true);

      const memory = await StudentMemoryModel.findOne({ studentId: AISHA }).lean();
      const items = memory!.memoryItems;
      expect(items.find((i) => i.itemId === 'm3')).toMatchObject({ status: 'superseded' });
      expect(items.find((i) => i.itemId === 'm1')).toMatchObject({ verifiedByStudent: true, confidence: 'confirmed' });
      const inference = items.find((i) => i.text.startsWith('May enjoy careers that combine science'));
      expect(inference).toMatchObject({ sourceType: 'exploratory_inference', confidence: 'tentative' });

      const types = events.map((e) => e.type);
      expect(types[0]).toBe('call_status');
      expect(events[0].payload.status).toBe('ended');
      expect(types).toContain('profile_updated');
      expect(types).toContain('memory_saved');
      expect(types.slice(-2)).toEqual(['summary_generated', 'call_status']);
    });

    it('serves the summary, history and recommendations to the student', async () => {
      const aisha = await as(AISHA);
      const summary = await aisha.get(`/api/sessions/${sessionId}/summary`);
      expect(summary.status).toBe(200);
      expect(summary.body.data).toMatchObject({ visibility: 'full', duration: 412, studentInsights: ['Seems to enjoy hands-on experiments'] });

      const history = await aisha.get(`/api/students/${AISHA}/sessions`);
      expect(history.body.data[0]).toMatchObject({ sessionId, status: 'completed', summaryAvailable: true, transcriptAvailable: true });

      const recs = await aisha.get(`/api/students/${AISHA}/recommendations`);
      expect(recs.body.data.pathways[0]).toMatchObject({ title: 'Music therapy', sessionId });
      expect(recs.body.data.pathways.map((p: any) => p.title)).toContain('Biotechnology');

      const voice = await aisha.get(`/api/voice/sessions/${sessionId}`);
      expect(voice.body.data).toMatchObject({ callStatus: 'summary_ready', room_name: roomName });
    });

    it('layers the profile changes from the call over the questionnaire', async () => {
      const aisha = await as(AISHA);
      const q = await aisha.get(`/api/students/${AISHA}/interests`);
      // Questionnaire answers themselves are unchanged...
      expect(q.body.data.difficultSubjects).toEqual(['Mathematics']);
      expect(q.body.data.curiousCareers).toEqual(['Doctor', 'Biotechnology', 'Music']);
      const evo = q.body.data.profileEvolution;
      const pick = (f: string) => evo[f].map((i: any) => `${i.value}:${i.origin}:${i.status}`);
      // ...and the evolution shows original, new and dropped items.
      expect(pick('interests')).toEqual([
        'Biology:questionnaire:current',
        'Music:questionnaire:current',
        'Painting:questionnaire:current',
        'Music therapy:conversation:current',
        'Cricket:questionnaire:removed',
      ]);
      expect(pick('favoriteSubjects')).toContain('Chemistry:conversation:current');
      expect(pick('difficultSubjects')).toEqual(['Mathematics:questionnaire:removed']);
      expect(pick('curiousCareers')).toEqual([
        'Biotechnology:questionnaire:current',
        'Music:questionnaire:current',
        'Music therapist:conversation:current',
        'Doctor:questionnaire:removed',
      ]);
      expect(evo.interests.find((i: any) => i.value === 'Cricket')).toMatchObject({ reason: 'Stopped playing', sessionId });
      expect(q.body.data.focusAreas).toEqual([expect.objectContaining({ area: 'Chemistry practicals', sessionId })]);

      // The student card shows what applies now.
      const s = await aisha.get(`/api/students/${AISHA}`);
      expect(s.body.data.interests).toEqual(['Biology', 'Music', 'Painting', 'Music therapy']);
      expect(s.body.data.favoriteSubjects).toEqual(['Biology', 'English', 'Chemistry']);
    });

    it('stays private from staff until the student shares it', async () => {
      const admin = await as('admin@nexus.example');
      expect((await admin.get(`/api/sessions/${sessionId}/summary`)).body.error.code).toBe('SUMMARY_NOT_SHARED');
      expect((await admin.get(`/api/sessions/${sessionId}/recommendations`)).status).toBe(403);

      const share = await (await as(AISHA)).put(`/api/sessions/${sessionId}/share`, { shared: true });
      expect(share.body.data.summaryShared).toBe(true);
      const now = await admin.get(`/api/sessions/${sessionId}/summary`);
      expect(now.status).toBe(200);
      expect(now.body.data).toMatchObject({ visibility: 'shared', studentInsights: [], changesToProfile: [] });
    });
  });
});

describe('calls without transcripts and provider failures', () => {
  it('does not invent a summary when no transcript was received', async () => {
    const { res } = await requestCall(RAHUL);
    const sessionId = res.body.data.sessionId;
    await configHook({ room_name: res.body.data.room_name, metadata: { studentId: RAHUL, sessionId } });
    const end = await (await as(RAHUL)).post(`/api/sessions/${sessionId}/end`);
    expect(end.body.data).toMatchObject({ status: 'completed', callStatus: 'ended' });
    await waitForPipelines();

    const session = await CounsellingSessionModel.findOne({ sessionId }).lean();
    expect(session!.pipelineStatus).toBe('skipped_no_transcript');
    const summary = await (await as(RAHUL)).get(`/api/sessions/${sessionId}/summary`);
    expect(summary.status).toBe(404);
    expect(summary.body.error.code).toBe('SUMMARY_NOT_READY');
  });

  it('accepts a post-call transcript delivered after the end event and labels it post_call', async () => {
    setMockResponder(() => cannedAnalysis());
    const session = await CounsellingSessionModel.findOne({ studentId: RAHUL }).sort({ requestedAt: -1 });
    const res = await eventHook({
      event: 'call_ended',
      metadata: { sessionId: session!.sessionId, studentId: RAHUL },
      transcript: [
        { role: 'assistant', content: 'Hello Rahul!' },
        { role: 'user', content: 'Hi, I like debating.' },
      ],
    });
    expect(res.status).toBe(200);
    await waitForPipelines();
    const transcript = await (await as(RAHUL)).get(`/api/sessions/${session!.sessionId}/transcript`);
    expect(transcript.body.data.kind).toBe('post_call');
    expect(transcript.body.data.messages).toHaveLength(2);
    const after = await CounsellingSessionModel.findById(session!._id).lean();
    expect(after!.pipelineStatus).toBe('completed');
  });

  it('marks the session failed and returns 502 when Hey Koala rejects the call', async () => {
    const mock = heyKoalaFetchMock({ status: 500, body: { message: 'boom' } });
    vi.stubGlobal('fetch', mock.fn);
    const res = await (await as('1230057')).post('/api/students/1230057/request-call', { channel: 'web' });
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('VOICE_PROVIDER_ERROR');
    const s = await CounsellingSessionModel.findOne({ studentId: '1230057' }).sort({ requestedAt: -1 }).lean();
    expect(s).toMatchObject({ status: 'failed' });
  });

  it('accepts LiveKit transcript segments relayed by the student during the call', async () => {
    const { res } = await requestCall('1230057');
    const sessionId = res.body.data.sessionId;
    await configHook({ room_name: res.body.data.room_name, metadata: { studentId: '1230057', sessionId } });
    const fatima = await as('1230057');
    const sent = await fatima.post(`/api/sessions/${sessionId}/transcript-segments`, {
      segments: [
        { id: 'seg-1', speaker: 'assistant', text: 'Hi Fatima!', final: true },
        { id: 'seg-1', speaker: 'assistant', text: 'Hi Fatima!', final: true },
        { id: 'seg-2', speaker: 'student', text: 'Hel', final: false },
      ],
    });
    expect(sent.body.data.stored).toBe(1);
    const other = await (await as(AISHA)).post(`/api/sessions/${sessionId}/transcript-segments`, {
      segments: [{ speaker: 'student', text: 'not mine', final: true }],
    });
    expect(other.status).toBe(403);
  });
});

describe('streamed segments', () => {
  it('keeps the fuller text when the same segment is delivered again', async () => {
    const { res } = await requestCall('1230031');
    const sessionId = res.body.data.sessionId;
    await configHook({ room_name: res.body.data.room_name, metadata: { studentId: '1230031', sessionId } });
    const rahul = await as('1230031');
    const send = (text: string) =>
      rahul.post(`/api/sessions/${sessionId}/transcript-segments`, { segments: [{ id: 'agent-1', speaker: 'assistant', text, final: true }] });
    await send('Hello Rahul,');
    await send('Hello Rahul, what would you like to explore today?');
    await send('Hello');
    const t = await rahul.get(`/api/sessions/${sessionId}/transcript`);
    expect(t.body.data.messages.map((m: any) => m.text)).toEqual(['Hello Rahul, what would you like to explore today?']);
    await rahul.post(`/api/sessions/${sessionId}/end`);
  });
});

describe('privacy of profile changes from calls', () => {
  it('staff see questionnaire answers only, not what the student changed in private calls', async () => {
    const admin = await as('admin@nexus.example');
    const detail = await admin.get(`/api/institution/students/${AISHA}`);
    expect(detail.body.data.student.interests).toEqual(['Biology', 'Music', 'Painting', 'Cricket']);
    expect(detail.body.data.interests.focusAreas).toEqual([]);
    const evo = detail.body.data.interests.profileEvolution;
    expect(evo.interests.every((i: any) => i.origin === 'questionnaire' && i.status === 'current')).toBe(true);
    const q = await admin.get(`/api/students/${AISHA}/interests`);
    expect(q.body.data.focusAreas).toEqual([]);
    const list = await admin.get('/api/students');
    expect(list.body.data.find((s: any) => s.studentId === AISHA).interests).toContain('Cricket');
  });

  it('the next call starts with the updated profile and what changed', async () => {
    const { res } = await requestCall(AISHA);
    const cfg = await configHook({ room_name: res.body.data.room_name, metadata: { studentId: AISHA, sessionId: res.body.data.sessionId } });
    const prompt: string = cfg.body.system_prompt;
    expect(prompt).toContain('[Student said] Interests: Biology, Music, Painting, Music therapy.');
    expect(prompt).toContain('CHANGED IN EARLIER CALLS');
    expect(prompt).toContain('Interests: no longer Cricket');
    expect(prompt).toContain('- Chemistry practicals: Needed for biotechnology');
    await (await as(AISHA)).post(`/api/sessions/${res.body.data.sessionId}/end`);
  });
});

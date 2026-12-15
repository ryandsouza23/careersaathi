import { describe, expect, it } from 'vitest';
import { redactUrl } from '../src/app';
import { postCallAnalysisSchema, scrubVolatileFacts } from '../src/agents/profileExtractor';
import { extractJson } from '../src/services/bedrockService';
import { buildWebCallBody, mapSpeaker, normaliseCallEvent } from '../src/services/heykoalaService';
import { buildStudentId, maskMobile } from '../src/utils/ids';
import { buildInboundBody } from '../scripts/configureInboundNumber';
import { parseTranscriptFile } from '../src/services/callArtifactsService';

describe('ids', () => {
  it('combines codes as strings and keeps leading zeros', () => {
    expect(buildStudentId('123', '0024')).toBe('1230024');
    expect(buildStudentId('007', '0001')).toBe('0070001');
  });
  it('masks mobile numbers', () => {
    expect(maskMobile('+919876543210')).toBe('+91 ••••• ••210');
    expect(maskMobile('9876543210')).toBe('••••• ••210');
    expect(maskMobile(undefined)).toBeUndefined();
  });
});

describe('Hey Koala helpers', () => {
  it('builds the documented webCall body', () => {
    expect(
      buildWebCallBody({ participantName: 'A', participantIdentity: 'student-1', metadata: { studentId: '1', sessionId: 'CS-1' } }),
    ).toEqual({
      participant_name: 'A',
      participant_identity: 'student-1',
      webhook_url: 'https://api.careersaathi.test/api/voice/config?key=test-webhook-secret',
      metadata: { studentId: '1', sessionId: 'CS-1' },
      noise_cancellation: true,
      noise_cancellation_provider: 'krisp_viva',
      noise_cancellation_level: 75,
    });
  });

  it('maps the guide\'s call events', () => {
    expect(normaliseCallEvent({ event: 'room_started' }).kind).toBe('started');
    expect(normaliseCallEvent({ event: 'participant_joined' }).kind).toBe('started');
    expect(normaliseCallEvent({ event: 'room_finished' }).kind).toBe('ended');
    expect(normaliseCallEvent({ event: 'participant_left' }).kind).toBe('unknown');
  });

  it('normalises end events with duration', () => {
    const e = normaliseCallEvent({ event: 'call_ended', duration: '95', room_name: 'r1', metadata: { sessionId: 'CS-1', studentId: '1' } });
    expect(e).toMatchObject({ kind: 'ended', durationSeconds: 95, roomName: 'r1', sessionId: 'CS-1', studentId: '1' });
  });

  it('treats a bare duration payload as call completion', () => {
    expect(normaliseCallEvent({ duration: 30, metadata: { sessionId: 'CS-1' } }).kind).toBe('ended');
  });

  it('parses transcript arrays and text transcripts', () => {
    const arr = normaliseCallEvent({ type: 'call_completed', call_id: 'c1', transcript: [{ role: 'agent', content: 'Hi' }, { role: 'user', text: 'Hello' }] });
    expect(arr.turns).toEqual([
      expect.objectContaining({ speaker: 'assistant', text: 'Hi', providerEventId: 'c1-0' }),
      expect.objectContaining({ speaker: 'student', text: 'Hello', providerEventId: 'c1-1' }),
    ]);
    const txt = normaliseCallEvent({ event: 'end', transcript: 'Agent: Hi there\nUser: Hey' });
    expect(txt.turns.map((t) => t.speaker)).toEqual(['assistant', 'student']);
  });

  it('marks unrecognised events as unknown', () => {
    expect(normaliseCallEvent({ something: 'else' }).kind).toBe('unknown');
  });

  it('maps speakers conservatively', () => {
    expect(mapSpeaker('user')).toBe('student');
    expect(mapSpeaker('agent')).toBe('assistant');
    expect(mapSpeaker('moderator')).toBeUndefined();
  });
});

describe('post-call analysis guards', () => {
  it('extracts JSON from fenced model output', () => {
    expect(extractJson('Sure!\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it('defaults unknown memory sources to exploratory_inference', () => {
    const parsed = postCallAnalysisSchema.parse({
      summary: { sessionSummary: 'x' },
      memory: { newDiscoveries: [{ insight: 'Likes maths', source: 'fact' }] },
    });
    expect(parsed.memory.newDiscoveries[0].source).toBe('exploratory_inference');
  });

  it('accepts plain text where objects are asked for, and drops only unusable items', () => {
    const parsed = postCallAnalysisSchema.parse({
      summary: { sessionSummary: 'x'.repeat(2500), nextSteps: [{ text: 'Talk to the counsellor' }, 42] },
      memory: {
        interests: ['Robotics', { name: 'Cricket', source: 'student_stated' }],
        newDiscoveries: ['May enjoy building things'],
        changesSinceLastSession: ['No longer interested in law'],
        confirmedItemIds: 'item-1',
      },
      safety: { flags: ['Asked an off-topic question'], agentFollowedRules: 'yes' },
      profile: {
        interestsAdded: [{ value: '', reason: '' }],
        interestsRemoved: ['Law'],
        favoriteSubjectsAdded: ['Physics', 'Maths'],
        favoriteSubjectsRemoved: ['History'],
        careersAdded: Array.from({ length: 12 }, (_, i) => ({ value: `Career ${i}` })),
        focusAreas: ['Speaking confidence'],
      },
      recommendations: { pathways: ['Mechanical engineering', { title: 'Design', sources: ['NID', { label: 'NIFT', url: 'not a url' }] }] },
    });
    expect(parsed.summary.sessionSummary).toHaveLength(2000);
    expect(parsed.summary.nextSteps).toEqual(['Talk to the counsellor']);
    expect(parsed.memory.interests.map((i) => i.topic)).toEqual(['Robotics', 'Cricket']);
    expect(parsed.memory.interests[1].source).toBe('student_stated');
    expect(parsed.memory.newDiscoveries[0]).toEqual({ insight: 'May enjoy building things', source: 'exploratory_inference' });
    expect(parsed.memory.changesSinceLastSession[0]).toEqual({ change: 'No longer interested in law', supersedesItemIds: [] });
    expect(parsed.memory.confirmedItemIds).toEqual(['item-1']);
    expect(parsed.safety.flags[0]).toMatchObject({ category: 'other', severity: 'medium', summary: 'Asked an off-topic question' });
    expect(parsed.safety.agentFollowedRules).toBe(true);
    expect(parsed.profile.interestsAdded).toEqual([]);
    expect(parsed.profile.interestsRemoved).toEqual([{ value: 'Law', reason: undefined }]);
    expect(parsed.profile.favoriteSubjectsAdded.map((s) => s.value)).toEqual(['Physics', 'Maths']);
    expect(parsed.profile.favoriteSubjectsRemoved.map((s) => s.value)).toEqual(['History']);
    expect(parsed.profile.careersAdded).toHaveLength(8);
    expect(parsed.profile.focusAreas[0].area).toBe('Speaking confidence');
    expect(parsed.recommendations.pathways.map((p) => p.title)).toEqual(['Mechanical engineering', 'Design']);
    expect(parsed.recommendations.pathways[1].sources).toEqual([{ label: 'NID' }, { label: 'NIFT', url: undefined }]);
  });

  it('scrubs fees and salaries', () => {
    const parsed = postCallAnalysisSchema.parse({
      summary: { sessionSummary: 'x', nextSteps: ['Save ₹50,000 for coaching'] },
      recommendations: { pathways: [{ title: 'Law', description: 'Lawyers earn 12 LPA', requirements: ['CLAT'] }] },
    });
    const clean = scrubVolatileFacts(parsed);
    expect(clean.summary.nextSteps[0]).toMatch(/official website/);
    expect(clean.recommendations.pathways[0].description).toMatch(/official website/);
    expect(clean.recommendations.pathways[0].requirements).toEqual(['CLAT']);
  });
});

describe('logging', () => {
  it('redacts secrets in URLs', () => {
    expect(redactUrl('/api/voice/config?key=abc&x=1')).toBe('/api/voice/config?key=[redacted]&x=1');
    expect(redactUrl('/ws/sessions/CS-1?token=jwt')).toBe('/ws/sessions/CS-1?token=[redacted]');
  });
});

describe('inbound phone number setup', () => {
  it('builds the documented request body', () => {
    expect(buildInboundBody()).toMatchObject({
      webhook_url: 'https://api.careersaathi.test/api/voice/config?key=test-webhook-secret',
      provider: 'plivo',
      noise_cancellation: true,
      noise_cancellation_provider: 'krisp_viva',
      noise_cancellation_level: 75,
      recording_disclosure: true,
    });
  });
});

describe('model output repair', () => {
  it('repairs a reply that was cut off mid-array', () => {
    const cut = '{"summary":{"sessionSummary":"Talked about design","topicsDiscussed":["Design","Mus';
    expect(extractJson(cut)).toMatchObject({ summary: { sessionSummary: 'Talked about design', topicsDiscussed: ['Design', 'Mus'] } });
  });
  it('repairs a missing comma between array items', () => {
    expect(extractJson('{"a":["x" "y"]}')).toEqual({ a: ['x', 'y'] });
  });
});

describe("Hey Koala's text transcript format", () => {
  const file = [
    '[13:40:12] AGENT: Hello, welcome to CareerSaathi! Please tell me the six-digit code.',
    '[13:40:20] USER: 5 5 8 9 6 9',
    '[13:40:21] TOOL CALL: verify_code {"code": "558969"}',
    '[13:40:21] TOOL RESULT: verify_code (ok, 425.4ms) {"verified":true,"student_context":"[Institution] Name: Aisha"}',
    '  "more": "tool output on a second line"}',
    '[13:40:25] AGENT: Thanks Aisha! What have you enjoyed lately?',
    '[13:40:40] USER: I like designing posters,',
    'especially movie posters.',
  ].join('\n');

  it('reads timed AGENT/USER lines, skips tool lines and masks the spoken code', () => {
    const start = new Date('2026-12-05T13:40:00Z');
    const turns = parseTranscriptFile(file, 'x', start);
    expect(turns.map((t) => [t.speaker, t.text])).toEqual([
      ['assistant', 'Hello, welcome to CareerSaathi! Please tell me the six-digit code.'],
      ['student', '[one-time code]'],
      ['assistant', 'Thanks Aisha! What have you enjoyed lately?'],
      ['student', 'I like designing posters, especially movie posters.'],
    ]);
    expect(JSON.stringify(turns)).not.toContain('student_context');
    // Times keep the call's spacing: 28 seconds between the first and last turn.
    expect(+turns[3].timestamp! - +turns[0].timestamp!).toBeGreaterThanOrEqual(28000);
  });
});

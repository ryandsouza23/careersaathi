/**
 * DEVELOPMENT-ONLY scripted event stream so the live screen can be built without the backend.
 * Every event here is fictional. The UI shows a "Mock mode" banner whenever this is active.
 */
import type { RealtimeConnection, RealtimeHandlers } from '../voiceService';
import type { LiveEvent, LiveEventType } from '@/types/voice';
import { db } from './mockData';

type Step = [delayMs: number, type: LiveEventType, payload: Record<string, unknown>];

const SCRIPT: Step[] = [
  [600, 'call_status', { status: 'connecting' }],
  [1400, 'call_status', { status: 'connected', language: 'English' }],
  [800, 'identity_verified', { method: 'authenticated_web_session' }],
  [600, 'call_status', { status: 'speaking', topic: 'Getting started', progress: { stage: 'Rapport', index: 1, total: 9 } }],
  [900, 'ai_response', { speaker: 'assistant', text: "Hi Aisha! It's good to talk again. Last time you said you were curious about biotechnology. How has that been going?", source: 'bedrock' }],
  [3200, 'call_status', { status: 'listening' }],
  [3800, 'transcript', { speaker: 'student', text: "Good! I watched a video about how vaccines are made. But lately I've also been enjoying chemistry a lot.", source: 'provider' }],
  [400, 'call_status', { status: 'thinking', topic: 'Changing interests', progress: { stage: 'Interests', index: 2, total: 9 } }],
  [1500, 'call_status', { status: 'speaking' }],
  [300, 'ai_response', { speaker: 'assistant', text: "That's a nice discovery — interests often grow like that. What is it about chemistry that you've been enjoying?", source: 'bedrock' }],
  [3000, 'call_status', { status: 'listening' }],
  [3600, 'transcript', { speaker: 'student', text: 'I like doing reactions in the lab and figuring out why they happen.', source: 'provider' }],
  [500, 'profile_updated', { field: 'interests', text: 'Added interest: Chemistry (lab reactions)', source: 'student_stated' }],
  [300, 'call_status', { status: 'thinking', topic: 'Academics', progress: { stage: 'Academics', index: 3, total: 9 } }],
  [1600, 'call_status', { status: 'speaking' }],
  [300, 'ai_response', { speaker: 'assistant', text: 'So you enjoy hands-on experiments and understanding the "why". Both biotechnology and chemistry have lots of that. Would you like to explore how the two connect?', source: 'bedrock' }],
  [900, 'memory_saved', { type: 'change', text: 'Now also curious about chemistry, especially lab work', source: 'student_stated', confidence: 'confirmed' }],
  [2600, 'call_status', { status: 'listening' }],
  [3000, 'transcript', { speaker: 'student', text: 'Yes, I did not know they were connected.', source: 'provider' }],
  [400, 'call_status', { status: 'thinking', topic: 'Career discovery', progress: { stage: 'Career discovery', index: 6, total: 9 } }],
  [1800, 'call_status', { status: 'speaking' }],
  [300, 'ai_response', { speaker: 'assistant', text: 'They overlap a lot — for example in biochemistry, pharmaceutical research and chemical engineering. None of these needs to be decided now; they are just possibilities to look into.', source: 'bedrock' }],
  [800, 'memory_saved', { type: 'insight', text: 'May enjoy careers at the overlap of chemistry and biology', source: 'exploratory_inference', confidence: 'tentative' }],
  [3500, 'call_status', { status: 'listening' }],
];

const END: Step[] = [
  [300, 'call_status', { status: 'ended', reason: 'Call ended' }],
  [2500, 'summary_generated', { summaryAvailable: true }],
];

type Entry = { emit: (s: Step) => void; ended: boolean; timers: ReturnType<typeof setTimeout>[] };
/** Open scripted connections per session (StrictMode can briefly open two, in either order). */
const active = new Map<string, Entry[]>();

function storeSummary(sessionId: string) {
  const s = db.sessions.find((x) => x.sessionId === sessionId);
  if (!s) return;
  s.status = 'completed';
  s.endedAt = new Date().toISOString();
  s.duration = Math.round((Date.parse(s.endedAt) - Date.parse(s.startedAt ?? s.endedAt)) / 1000);
  s.topics = ['Biotechnology', 'Chemistry', 'Changing interests'];
  s.summaryAvailable = true;
  s.summaryShared = false;
  s.transcriptAvailable = true;
  db.summaries[sessionId] = {
    sessionSummary: '[MOCK] Aisha shared a new interest in chemistry and explored how it connects with biotechnology.',
    topicsDiscussed: ['Biotechnology', 'Chemistry', 'Changing interests'],
    studentInsights: ['Enjoys hands-on lab experiments'],
    careerPathsExplored: ['Biochemistry', 'Pharmaceutical research', 'Chemical engineering'],
    nextSteps: ['Read about biochemistry as a field', 'Ask the chemistry teacher about extra lab activities'],
    openQuestions: ['How are biotechnology and chemistry courses different?'],
    changesToProfile: ['Added interest: Chemistry'],
  };
}

/** Called by the voice layer when the user presses End Call in mock mode. */
export function mockEndCall(sessionId: string) {
  const list = active.get(sessionId) ?? [];
  const a = list[list.length - 1];
  if (!a || a.ended) return;
  a.ended = true;
  a.timers.forEach(clearTimeout);
  a.timers = [];
  let t = 0;
  END.forEach((step) => {
    t += step[0];
    a.timers.push(setTimeout(() => a.emit(step), t));
  });
}

export function connectMockRealtime(sessionId: string, h: RealtimeHandlers): RealtimeConnection {
  h.onStatus('connecting');
  const session = db.sessions.find((x) => x.sessionId === sessionId);
  const emit = (step: Step) => {
    const ev: LiveEvent = {
      type: step[1],
      sessionId,
      timestamp: new Date().toISOString(),
      eventId: `${sessionId}-${Math.random().toString(36).slice(2)}`,
      payload: step[2],
    };
    if (ev.type === 'transcript' || ev.type === 'ai_response') {
      (db.transcripts[sessionId] ??= []).push({ ...(step[2] as any), timestamp: ev.timestamp, id: ev.eventId });
    }
    if (ev.type === 'summary_generated') storeSummary(sessionId);
    h.onEvent(ev);
  };
  const entry: Entry = { emit, ended: false, timers: [] };
  const open = setTimeout(() => h.onStatus('open'), 300);
  entry.timers.push(open);

  if (session?.status === 'in_progress') {
    active.set(sessionId, [...(active.get(sessionId) ?? []), entry]);
    let t = 300;
    SCRIPT.forEach((step) => {
      t += step[0];
      entry.timers.push(setTimeout(() => emit(step), t));
    });
  }
  return {
    close() {
      entry.timers.forEach(clearTimeout);
      // Remove only this connection; another one for the same session may still be open.
      const rest = (active.get(sessionId) ?? []).filter((e) => e !== entry);
      if (rest.length) active.set(sessionId, rest);
      else active.delete(sessionId);
      h.onStatus('closed');
    },
  };
}

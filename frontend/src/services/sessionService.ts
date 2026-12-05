import { api, asList, enc } from './api';
import type { SessionMeta, SessionSummary, SessionTranscript, TranscriptMessage } from '@/types/session';
import type { CareerRecommendations } from '@/types/student';
import type { TranscriptSegmentsRequest } from '@/types/voice';

const EMPTY_SUMMARY: Omit<SessionSummary, 'sessionSummary'> = {
  topicsDiscussed: [],
  studentInsights: [],
  careerPathsExplored: [],
  nextSteps: [],
  openQuestions: [],
  changesToProfile: [],
};

export const sessionService = {
  forStudent: async (studentId: string) =>
    asList<SessionMeta>(
      await api.get<unknown>(`/api/students/${enc(studentId)}/sessions`),
      'sessions',
    ),

  get: (sessionId: string) => api.get<SessionMeta>(`/api/sessions/${enc(sessionId)}`),

  summary: async (sessionId: string): Promise<SessionSummary> => {
    const data = await api.get<Partial<SessionSummary>>(`/api/sessions/${enc(sessionId)}/summary`);
    return { ...EMPTY_SUMMARY, sessionSummary: '', ...data } as SessionSummary;
  },

  transcript: async (sessionId: string): Promise<SessionTranscript> => {
    const data = await api.get<SessionTranscript | TranscriptMessage[]>(
      `/api/sessions/${enc(sessionId)}/transcript`,
    );
    if (Array.isArray(data)) return { sessionId, messages: data };
    return { ...data, sessionId, messages: data?.messages ?? [] };
  },

  /** Asks the backend to build the summary again (e.g. after the AI was briefly unavailable). */
  regenerateSummary: (sessionId: string) =>
    api.post<unknown>(`/api/sessions/${enc(sessionId)}/summary/regenerate`),

  /** Tells the backend the student pressed End call, so the summary starts right away. */
  end: (sessionId: string) => api.post<unknown>(`/api/sessions/${enc(sessionId)}/end`),

  /** Relays LiveKit transcription segments when the provider doesn't push transcripts to the backend. */
  relayTranscript: (sessionId: string, segments: TranscriptSegmentsRequest['segments']) =>
    api.post<unknown>(`/api/sessions/${enc(sessionId)}/transcript-segments`, { segments }),

  recommendations: async (sessionId: string): Promise<CareerRecommendations> => {
    const data = await api.get<CareerRecommendations | null>(
      `/api/sessions/${enc(sessionId)}/recommendations`,
    );
    return { ...data, pathways: data?.pathways ?? [] };
  },
};

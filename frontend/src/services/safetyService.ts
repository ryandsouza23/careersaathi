import { api, enc } from './api';

/** GET /api/institution/safety-events (school admin only). No conversation text is included. */
export interface SafetyAlert {
  id: string;
  studentId?: string;
  studentName?: string;
  studentClass?: string;
  sessionId?: string;
  category: 'harmful_request' | 'profanity' | 'misuse' | 'jailbreak' | 'distress' | 'self_harm' | 'abuse' | 'personal_data' | 'other';
  severity: 'low' | 'medium' | 'high';
  source: 'agent' | 'live_filter' | 'post_call_review';
  note?: string;
  agentSlip: boolean;
  status: 'open' | 'reviewed';
  createdAt: string;
}

export const safetyService = {
  list: () => api.get<{ open: number; openHigh: number; items: SafetyAlert[] }>('/api/institution/safety-events'),
  review: (id: string) => api.patch<SafetyAlert>(`/api/institution/safety-events/${enc(id)}/review`),
};

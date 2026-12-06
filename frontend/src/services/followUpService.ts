import { api, enc } from './api';

/** A follow-up conversation booked by CareerSaathi during a call (GET /api/students/:id/follow-ups). */
export interface FollowUp {
  id: string;
  studentId: string;
  sessionId?: string;
  scheduledFor: string;
  /** e.g. "Tuesday 9 December at 5:00 pm" (India time). */
  whenText: string;
  timeZone: string;
  topics?: string[];
  channel: 'phone' | 'web' | 'either';
  status: 'scheduled' | 'cancelled' | 'completed' | 'missed';
  /** "dashboard" = reminder here; "call" = CareerSaathi phones them (FOLLOWUP_AUTO_CALL=true). */
  reminder: 'dashboard' | 'call';
}

export const followUpService = {
  list: (studentId: string) =>
    api.get<{ upcoming: FollowUp | null; items: FollowUp[] }>(`/api/students/${enc(studentId)}/follow-ups`),
  cancel: (id: string) => api.delete<FollowUp>(`/api/follow-ups/${enc(id)}`),
  /** Ring my registered mobile now for this follow-up. */
  callMe: (id: string) => api.post<{ sessionId: string; message: string }>(`/api/follow-ups/${enc(id)}/call-me`, {}),
};

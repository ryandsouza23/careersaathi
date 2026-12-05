import { api, asList, enc } from './api';
import type { ClassTeacher, RecordShare } from '@/types/session';

export interface ShareScope {
  summary: boolean;
  transcript: boolean;
}

/** Teacher requests and student shares of a session's summary / transcript (backend owns the rules). */
export const shareService = {
  forSession: async (sessionId: string) =>
    asList<RecordShare>(await api.get<unknown>(`/api/sessions/${enc(sessionId)}/access`)),

  request: (sessionId: string, input: ShareScope & { reason?: string }) =>
    api.post<RecordShare>(`/api/sessions/${enc(sessionId)}/access-requests`, input),

  share: (sessionId: string, input: ShareScope & { teacherId: string }) =>
    api.post<RecordShare>(`/api/sessions/${enc(sessionId)}/shares`, input),

  respond: (shareId: string, approve: boolean) =>
    api.put<RecordShare>(`/api/record-shares/${enc(shareId)}/respond`, { approve }),

  withdraw: (shareId: string) => api.delete<RecordShare>(`/api/record-shares/${enc(shareId)}`),

  classTeachers: async (studentId: string) =>
    asList<ClassTeacher>(await api.get<unknown>(`/api/students/${enc(studentId)}/teachers`)),

  pendingForStudent: async (studentId: string) =>
    asList<RecordShare>(await api.get<unknown>(`/api/students/${enc(studentId)}/access-requests`)),

  forTeacher: async () => asList<RecordShare>(await api.get<unknown>('/api/institution/record-shares')),
};

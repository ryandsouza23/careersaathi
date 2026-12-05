import { useQuery } from '@tanstack/react-query';
import { sessionService } from '@/services/sessionService';
import { studentService } from '@/services/studentService';

export const sessionKeys = {
  forStudent: (id: string) => ['students', id, 'sessions'] as const,
  institution: ['institution', 'sessions'] as const,
  session: (id: string) => ['sessions', id] as const,
  summary: (id: string) => ['sessions', id, 'summary'] as const,
  transcript: (id: string) => ['sessions', id, 'transcript'] as const,
  recommendations: (id: string) => ['sessions', id, 'recommendations'] as const,
};

export const useStudentSessions = (studentId: string) =>
  useQuery({
    queryKey: sessionKeys.forStudent(studentId),
    queryFn: () => sessionService.forStudent(studentId),
    enabled: !!studentId,
  });

export const useInstitutionSessions = () =>
  useQuery({ queryKey: sessionKeys.institution, queryFn: studentService.institutionSessions });

export const useSession = (sessionId: string) =>
  useQuery({
    queryKey: sessionKeys.session(sessionId),
    queryFn: () => sessionService.get(sessionId),
    enabled: !!sessionId,
  });

export const useSessionSummary = (sessionId: string, enabled = true) =>
  useQuery({
    queryKey: sessionKeys.summary(sessionId),
    queryFn: () => sessionService.summary(sessionId),
    enabled: !!sessionId && enabled,
  });

export const useSessionTranscript = (sessionId: string, enabled = true) =>
  useQuery({
    queryKey: sessionKeys.transcript(sessionId),
    queryFn: () => sessionService.transcript(sessionId),
    enabled: !!sessionId && enabled,
  });

export const useSessionRecommendations = (sessionId: string, enabled = true) =>
  useQuery({
    queryKey: sessionKeys.recommendations(sessionId),
    queryFn: () => sessionService.recommendations(sessionId),
    enabled: !!sessionId && enabled,
  });

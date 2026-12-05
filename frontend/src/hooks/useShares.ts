import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { shareService } from '@/services/shareService';

export const shareKeys = {
  all: ['shares'] as const,
  session: (id: string) => ['shares', 'session', id] as const,
  teachers: (studentId: string) => ['shares', 'teachers', studentId] as const,
  pending: (studentId: string) => ['shares', 'pending', studentId] as const,
  teacher: ['shares', 'teacher'] as const,
};

export const useSessionShares = (sessionId: string, enabled = true) =>
  useQuery({ queryKey: shareKeys.session(sessionId), queryFn: () => shareService.forSession(sessionId), enabled: !!sessionId && enabled });

export const useClassTeachers = (studentId: string | undefined) =>
  useQuery({ queryKey: shareKeys.teachers(studentId ?? ''), queryFn: () => shareService.classTeachers(studentId!), enabled: !!studentId });

export const usePendingRequests = (studentId: string | undefined) =>
  useQuery({ queryKey: shareKeys.pending(studentId ?? ''), queryFn: () => shareService.pendingForStudent(studentId!), enabled: !!studentId });

export const useTeacherShares = (enabled = true) =>
  useQuery({ queryKey: shareKeys.teacher, queryFn: shareService.forTeacher, enabled });

/** Refreshes every sharing list plus the session's summary/transcript, since access may have changed. */
export function useShareMutation<TArgs>(fn: (args: TArgs) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: shareKeys.all });
      qc.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
}

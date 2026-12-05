import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { studentService } from '@/services/studentService';
import type {
  CreateAcademicRecordInput,
  CreateStudentInput,
  StudentInterests,
} from '@/types/student';

export const studentKeys = {
  dashboard: ['institution', 'dashboard'] as const,
  institutionStudents: ['institution', 'students'] as const,
  institutionStudent: (id: string) => ['institution', 'students', id] as const,
  student: (id: string) => ['students', id] as const,
  interests: (id: string) => ['students', id, 'interests'] as const,
  records: (id: string) => ['students', id, 'academic-records'] as const,
  memory: (id: string) => ['students', id, 'memory'] as const,
  recommendations: (id: string) => ['students', id, 'recommendations'] as const,
};

export const useInstitutionDashboard = () =>
  useQuery({ queryKey: studentKeys.dashboard, queryFn: studentService.dashboard });

export const useInstitutionStudents = () =>
  useQuery({ queryKey: studentKeys.institutionStudents, queryFn: studentService.institutionStudents });

export const useInstitutionStudent = (id: string) =>
  useQuery({
    queryKey: studentKeys.institutionStudent(id),
    queryFn: () => studentService.institutionStudent(id),
    enabled: !!id,
  });

export const useStudent = (id: string) =>
  useQuery({ queryKey: studentKeys.student(id), queryFn: () => studentService.get(id), enabled: !!id });

export const useStudentInterests = (id: string) =>
  useQuery({
    queryKey: studentKeys.interests(id),
    queryFn: () => studentService.interests(id),
    enabled: !!id,
  });

export const useAcademicRecords = (id: string) =>
  useQuery({
    queryKey: studentKeys.records(id),
    queryFn: () => studentService.academicRecords(id),
    enabled: !!id,
  });

export const useStudentMemory = (id: string) =>
  useQuery({ queryKey: studentKeys.memory(id), queryFn: () => studentService.memory(id), enabled: !!id });

export const useRecommendations = (id: string) =>
  useQuery({
    queryKey: studentKeys.recommendations(id),
    queryFn: () => studentService.recommendations(id),
    enabled: !!id,
  });

export function useSaveInterests(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: StudentInterests) => studentService.saveInterests(id, data),
    onSuccess: (saved) => {
      qc.setQueryData(studentKeys.interests(id), saved);
      qc.invalidateQueries({ queryKey: studentKeys.student(id) });
    },
  });
}

export function useCreateStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateStudentInput) => studentService.createStudent(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: studentKeys.institutionStudents });
      qc.invalidateQueries({ queryKey: studentKeys.dashboard });
    },
  });
}

export function useAddAcademicRecord(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAcademicRecordInput) => studentService.addAcademicRecord(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: studentKeys.records(id) }),
  });
}

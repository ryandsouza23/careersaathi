import { api, asList, enc } from './api';
import type {
  AcademicRecord,
  CareerRecommendations,
  CreateAcademicRecordInput,
  CreateStudentInput,
  CreateStudentResponse,
  InstitutionStudentDetail,
  Student,
  StudentInterests,
  StudentMemory,
} from '@/types/student';
import type { InstitutionDashboard, SessionMeta } from '@/types/session';

export const studentService = {
  // ---- Institution ----
  dashboard: () => api.get<InstitutionDashboard>('/api/institution/dashboard'),

  institutionStudents: async () =>
    asList<Student>(await api.get<unknown>('/api/institution/students'), 'students'),

  institutionStudent: async (studentId: string): Promise<InstitutionStudentDetail> => {
    const data = await api.get<InstitutionStudentDetail | Student>(
      `/api/institution/students/${enc(studentId)}`,
    );
    // Accept either { student, ... } or a bare student object.
    return 'student' in (data as object)
      ? (data as InstitutionStudentDetail)
      : { student: data as Student };
  },

  institutionSessions: async () =>
    asList<SessionMeta>(await api.get<unknown>('/api/institution/sessions'), 'sessions'),

  createStudent: async (input: CreateStudentInput): Promise<CreateStudentResponse> => {
    const data = await api.post<CreateStudentResponse | Student>('/api/students', input);
    // Accept { student, temporaryPassword? } or a bare student object.
    return 'student' in (data as object) ? (data as CreateStudentResponse) : { student: data as Student };
  },

  // ---- Students ----
  get: (studentId: string) => api.get<Student>(`/api/students/${enc(studentId)}`),

  update: (studentId: string, patch: Partial<Student>) =>
    api.put<Student>(`/api/students/${enc(studentId)}`, patch),

  interests: (studentId: string) =>
    api.get<StudentInterests | null>(`/api/students/${enc(studentId)}/interests`),

  saveInterests: (studentId: string, interests: StudentInterests) =>
    api.put<StudentInterests>(`/api/students/${enc(studentId)}/interests`, interests),

  academicRecords: async (studentId: string) =>
    asList<AcademicRecord>(
      await api.get<unknown>(`/api/students/${enc(studentId)}/academic-records`),
      'records',
      'academicRecords',
    ),

  addAcademicRecord: (studentId: string, input: CreateAcademicRecordInput) =>
    api.post<AcademicRecord>(`/api/students/${enc(studentId)}/academic-records`, input),

  memory: async (studentId: string): Promise<StudentMemory> => {
    const data = await api.get<StudentMemory | StudentMemory['items']>(
      `/api/students/${enc(studentId)}/memory`,
    );
    return Array.isArray(data) ? { items: data } : { ...data, items: data?.items ?? [] };
  },

  recommendations: async (studentId: string): Promise<CareerRecommendations> => {
    const data = await api.get<CareerRecommendations | null>(
      `/api/students/${enc(studentId)}/recommendations`,
    );
    return { ...data, pathways: data?.pathways ?? [] };
  },
};

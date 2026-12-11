import { api, enc } from './api';
import type { AuthUser, OtpRequestResponse, OtpVerifyResponse } from '@/types/api';
import type { Student } from '@/types/student';
import type {
  ActivityEntry,
  AdminDashboard,
  Announcement,
  AppNotification,
  Assessment,
  AssessmentResult,
  BoardResult,
  CareerMatch,
  ClassAnalytics,
  ColumnMapping,
  ConnectionTestResult,
  ConsentRecord,
  CounsellingBooking,
  CounsellingNote,
  Exam,
  GradingScale,
  ImportSummary,
  IntegrationConnection,
  IntegrationProvider,
  Invoice,
  MarksSheet,
  MarksSheetDetail,
  MessageTemplate,
  NavBadges,
  OnboardingState,
  PlatformStats,
  PromotionPreview,
  PublishStatus,
  ReportCardImport,
  ReportPreview,
  ReportType,
  ResolveConflictsInput,
  SaveMarksInput,
  SchoolClass,
  SchoolProfile,
  SchoolSummary,
  StaffMember,
  StudentDocument,
  StudentExamResult,
  Subject,
  SyncConflict,
  SyncPreview,
  SyncRun,
  TeacherAssignment,
} from '@/types/admin';

export interface SchoolStructure {
  profile: SchoolProfile;
  classes: SchoolClass[];
  subjects: Subject[];
  staff: StaffMember[];
  scale: GradingScale;
  exams: Exam[];
  currentExamId: string;
  myAssignments: TeacherAssignment[];
}

export interface Invite {
  email: string;
  name?: string;
  role: string;
  schoolName: string;
  invitedBy: string;
  assignments: TeacherAssignment[];
}

export interface ReportCardData {
  student: Student;
  school: SchoolProfile;
  exam?: StudentExamResult;
  attendance: number;
  classSize: number;
  remarks: string;
}

export type BulkAction = 'assign_assessment' | 'send_consent' | 'promote' | 'archive';
const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();
  return p ? `?${p}` : '';
};

export const adminService = {
  // Auth
  requestOtp: (email: string) => api.post<OtpRequestResponse>('/api/auth/otp/request', { email }, { silent401: true }),
  verifyOtp: (challengeId: string, code: string) => api.post<OtpVerifyResponse>('/api/auth/otp/verify', { challengeId, code }, { silent401: true }),
  verify2fa: (challengeId: string, code: string) => api.post<OtpVerifyResponse>('/api/auth/2fa/verify', { challengeId, code }, { silent401: true }),
  invite: (token: string) => api.get<Invite>(`/api/invites/${enc(token)}`, { silent401: true }),
  acceptInvite: (token: string, body: { name: string; agree: boolean }) =>
    api.post<{ user: AuthUser }>(`/api/invites/${enc(token)}/accept`, body, { silent401: true }),

  // Structure, dashboard
  structure: () => api.get<SchoolStructure>('/api/admin/structure'),
  dashboard: () => api.get<AdminDashboard>('/api/admin/dashboard'),
  badges: () => api.get<NavBadges>('/api/admin/badges'),
  notifications: () => api.get<AppNotification[]>('/api/admin/notifications'),
  markNotificationsRead: () => api.post<null>('/api/admin/notifications/read'),

  // Onboarding & settings
  onboarding: () => api.get<OnboardingState>('/api/admin/onboarding'),
  saveOnboarding: (patch: Partial<OnboardingState>) => api.put<OnboardingState>('/api/admin/onboarding', patch),
  saveSchool: (patch: Partial<SchoolProfile>) => api.put<SchoolProfile>('/api/admin/school', patch),
  addClass: (grade: string, section: string) => api.post<SchoolClass[]>('/api/admin/classes', { grade, section }),
  removeClass: (id: string) => api.delete<SchoolClass[]>(`/api/admin/classes/${enc(id)}`),
  addSubject: (name: string, grades: string[]) => api.post<Subject[]>('/api/admin/subjects', { name, grades }),
  updateSubject: (id: string, patch: Partial<Subject>) => api.put<Subject[]>(`/api/admin/subjects/${enc(id)}`, patch),
  inviteStaff: (body: { name: string; email: string; role: string; assignments?: TeacherAssignment[] }) => api.post<StaffMember>('/api/admin/staff/invite', body),
  updateStaff: (id: string, patch: Partial<StaffMember>) => api.put<StaffMember>(`/api/admin/staff/${enc(id)}`, patch),
  invoices: () => api.get<Invoice[]>('/api/admin/invoices'),
  dataRequest: (type: 'export' | 'deletion') => api.post<{ id: string; eta: string }>('/api/admin/data-requests', { type }),
  mapping: (type: string) => api.get<ColumnMapping | null>(`/api/admin/mappings/${enc(type)}`),
  saveMapping: (type: string, m: ColumnMapping) => api.put<ColumnMapping>(`/api/admin/mappings/${enc(type)}`, m),

  // Students
  createStudent: (body: Record<string, unknown>) => api.post<{ student: Student; temporaryPassword?: string }>('/api/admin/students', body),
  updateStudent: (id: string, patch: Partial<Student>) => api.put<Student>(`/api/admin/students/${enc(id)}`, patch),
  bulkStudents: (body: { action: BulkAction; studentIds: string[]; channel?: string }) => api.post<{ done: number; skipped: number }>('/api/admin/students/bulk', body),
  importStudents: (body: { rows: Record<string, string>[]; fileName: string; skipped: number; failed: number }) => api.post<ImportSummary>('/api/admin/students/import', body),
  results: (id: string) => api.get<StudentExamResult[]>(`/api/admin/students/${enc(id)}/results`),
  studentDocuments: (id: string) => api.get<StudentDocument[]>(`/api/admin/students/${enc(id)}/documents`),
  studentBoardResults: (id: string) => api.get<BoardResult[]>(`/api/admin/students/${enc(id)}/board-results`),
  notes: (id: string) => api.get<CounsellingNote[]>(`/api/admin/students/${enc(id)}/notes`),
  addNote: (id: string, body: { text: string; followUpDue?: string }) => api.post<CounsellingNote>(`/api/admin/students/${enc(id)}/notes`, body),
  updateNote: (noteId: string, body: { done: boolean }) => api.put<CounsellingNote>(`/api/admin/notes/${enc(noteId)}`, body),
  matches: (id: string) => api.get<CareerMatch[]>(`/api/admin/students/${enc(id)}/matches`),
  studentActivity: (id: string) => api.get<ActivityEntry[]>(`/api/admin/students/${enc(id)}/activity`),
  studentAssessments: (id: string) =>
    api.get<{ assessmentId: string; name: string; status: string; dueDate: string; topInterests?: string[]; cluster?: string }[]>(`/api/admin/students/${enc(id)}/assessments`),

  // Exams & marks
  createExam: (e: Omit<Exam, 'id' | 'source'>) => api.post<Exam>('/api/admin/exams', e),
  updateExam: (id: string, e: Partial<Exam>) => api.put<Exam>(`/api/admin/exams/${enc(id)}`, e),
  deleteExam: (id: string) => api.delete<null>(`/api/admin/exams/${enc(id)}`),
  grading: () => api.get<{ scale: GradingScale; presets: Record<string, GradingScale> }>('/api/admin/grading'),
  saveGrading: (s: GradingScale) => api.put<GradingScale>('/api/admin/grading', s),
  sheets: (examId?: string) => api.get<MarksSheet[]>(`/api/admin/marks/sheets${qs({ examId })}`),
  sheet: (id: string) => api.get<MarksSheetDetail>(`/api/admin/marks/sheets/${enc(id)}`),
  saveSheet: (id: string, body: SaveMarksInput) => api.put<{ sheet: MarksSheet; savedAt: string }>(`/api/admin/marks/sheets/${enc(id)}`, body),
  sheetAction: (id: string, action: 'submit' | 'approve' | 'lock' | 'return', reason?: string) =>
    api.post<MarksSheet>(`/api/admin/marks/sheets/${enc(id)}/${action}`, { reason }),
  bulkSheets: (sheetIds: string[], action: 'approve' | 'lock') => api.post<{ done: number; skipped: number }>('/api/admin/marks/bulk', { sheetIds, action }),
  importMarks: (body: { examId: string; fileName: string; failed: number; rows: { studentId: string; subjectId: string; components: Record<string, number | null>; code?: string }[] }) =>
    api.post<ImportSummary>('/api/admin/marks/import', body),
  reportCardImports: () => api.get<ReportCardImport[]>('/api/admin/report-card-imports'),
  uploadReportCards: (examId: string, files: { name: string }[]) => api.post<ReportCardImport[]>('/api/admin/report-card-imports', { examId, files }),
  updateReportCardImport: (id: string, body: { studentId?: string; fields?: ReportCardImport['fields']; approve?: boolean }) =>
    api.put<ReportCardImport>(`/api/admin/report-card-imports/${enc(id)}`, body),
  boardResults: () => api.get<BoardResult[]>('/api/admin/board-results'),
  addBoardResult: (b: Omit<BoardResult, 'id' | 'studentName' | 'uploadedAt' | 'source'>) => api.post<BoardResult>('/api/admin/board-results', b),
  reportCard: (studentId: string, examId?: string) => api.get<ReportCardData>(`/api/admin/report-card/${enc(studentId)}${qs({ examId })}`),
  publishStatus: (classId?: string) => api.get<PublishStatus[]>(`/api/admin/publish${qs({ classId })}`),
  publish: (body: { studentIds: string[]; channel: string; examName: string }) => api.post<{ done: number; blocked: number }>('/api/admin/publish', body),
  analytics: (classId: string, examId: string) => api.get<ClassAnalytics>(`/api/admin/analytics${qs({ classId, examId })}`),

  // Integrations
  integrations: () => api.get<{ providers: IntegrationProvider[]; connection: IntegrationConnection | null }>('/api/admin/integrations'),
  testConnection: (body: Record<string, unknown>) => api.post<ConnectionTestResult>('/api/admin/integrations/test', body),
  previewSync: (body: { classMap: Record<string, string>; entities: string[] }) => api.post<SyncPreview>('/api/admin/integrations/preview', body),
  connect: (body: Record<string, unknown>) => api.post<IntegrationConnection>('/api/admin/integrations/connect', body),
  saveSyncSettings: (patch: Partial<IntegrationConnection>) => api.put<IntegrationConnection>('/api/admin/integrations/settings', patch),
  syncNow: () => api.post<SyncRun>('/api/admin/integrations/sync'),
  disconnect: () => api.delete<null>('/api/admin/integrations'),
  syncRuns: () => api.get<SyncRun[]>('/api/admin/integrations/runs'),
  conflicts: () => api.get<SyncConflict[]>('/api/admin/integrations/conflicts'),
  resolveConflicts: (body: ResolveConflictsInput) => api.post<{ done: number }>('/api/admin/integrations/conflicts/resolve', body),

  // Documents & consent
  documents: () => api.get<StudentDocument[]>('/api/admin/documents'),
  uploadDocuments: (body: { files: { name: string; sizeKb: number; mime: string }[]; type: string; year: string }) =>
    api.post<{ matched: number; unmatched: number }>('/api/admin/documents/upload', body),
  updateDocument: (id: string, patch: { studentId?: string; type?: string; year?: string }) => api.put<StudentDocument>(`/api/admin/documents/${enc(id)}`, patch),
  deleteDocument: (id: string) => api.delete<null>(`/api/admin/documents/${enc(id)}`),
  consent: () => api.get<ConsentRecord[]>('/api/admin/consent'),
  sendConsent: (studentIds: string[], channel: string) => api.post<{ sent: number; skipped: number }>('/api/admin/consent/send', { studentIds, channel }),

  // Assessments & counselling
  assessments: () => api.get<Assessment[]>('/api/admin/assessments'),
  assignAssessment: (id: string, body: { grades: string[]; sections: string[]; dueDate?: string }) =>
    api.post<{ assigned: number; alreadyAssigned: number }>(`/api/admin/assessments/${enc(id)}/assign`, body),
  remindAssessment: (id: string) => api.post<{ reminded: number }>(`/api/admin/assessments/${enc(id)}/remind`),
  assessmentResults: (id: string) => api.get<AssessmentResult[]>(`/api/admin/assessments/${enc(id)}/results`),
  bookings: () => api.get<CounsellingBooking[]>('/api/admin/bookings'),
  book: (body: { studentId: string; at: string; mode: string; purpose: string }) => api.post<CounsellingBooking>('/api/admin/bookings', body),
  updateBooking: (id: string, patch: Partial<CounsellingBooking>) => api.put<CounsellingBooking>(`/api/admin/bookings/${enc(id)}`, patch),
  followUps: () => api.get<(CounsellingNote & { studentName?: string })[]>('/api/admin/followups'),

  // Reports, comms, activity, promotion, schools
  reportPreview: (type: ReportType, filters: Record<string, string>) => api.post<ReportPreview>('/api/admin/reports/preview', { type, filters }),
  announcements: () => api.get<Announcement[]>('/api/admin/announcements'),
  sendAnnouncement: (body: Omit<Announcement, 'id' | 'sentAt' | 'sentBy' | 'recipients'>) => api.post<Announcement>('/api/admin/announcements', body),
  templates: () => api.get<MessageTemplate[]>('/api/admin/templates'),
  saveTemplate: (t: Partial<MessageTemplate>) => (t.id ? api.put<MessageTemplate>(`/api/admin/templates/${enc(t.id)}`, t) : api.post<MessageTemplate>('/api/admin/templates', t)),
  activity: () => api.get<ActivityEntry[]>('/api/admin/activity'),
  promotionPreview: () => api.get<PromotionPreview>('/api/admin/promotion/preview'),
  promote: (body: { holdIds: string[]; confirmText: string }) => api.post<{ promoted: number; alumni: number; held: number }>('/api/admin/promotion/confirm', body),
  schools: () => api.get<{ schools: SchoolSummary[]; stats: PlatformStats }>('/api/admin/schools'),
  schoolAction: (id: string, action: 'approve' | 'suspend') => api.post<SchoolSummary>(`/api/admin/schools/${enc(id)}/${action}`),
};

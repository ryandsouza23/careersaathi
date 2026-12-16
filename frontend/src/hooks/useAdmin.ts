import type { PlanFeature } from '@/types/admin';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { adminService } from '@/services/adminService';
import { studentKeys } from './useStudents';

/** Query keys for the admin portal. Every key starts with 'admin' so a single invalidate refreshes all. */
export const adminKeys = {
  all: ['admin'] as const,
  structure: ['admin', 'structure'] as const,
  dashboard: ['admin', 'dashboard'] as const,
  badges: ['admin', 'badges'] as const,
  notifications: ['admin', 'notifications'] as const,
  onboarding: ['admin', 'onboarding'] as const,
  invoices: ['admin', 'invoices'] as const,
  mapping: (t: string) => ['admin', 'mapping', t] as const,
  results: (id: string) => ['admin', 'student', id, 'results'] as const,
  studentDocs: (id: string) => ['admin', 'student', id, 'documents'] as const,
  studentBoard: (id: string) => ['admin', 'student', id, 'board'] as const,
  notes: (id: string) => ['admin', 'student', id, 'notes'] as const,
  matches: (id: string) => ['admin', 'student', id, 'matches'] as const,
  studentActivity: (id: string) => ['admin', 'student', id, 'activity'] as const,
  studentAssessments: (id: string) => ['admin', 'student', id, 'assessments'] as const,
  grading: ['admin', 'grading'] as const,
  sheets: (examId?: string) => ['admin', 'sheets', examId ?? 'all'] as const,
  sheet: (id: string) => ['admin', 'sheet', id] as const,
  rcImports: ['admin', 'rc-imports'] as const,
  board: ['admin', 'board'] as const,
  reportCard: (id: string, examId?: string) => ['admin', 'report-card', id, examId ?? ''] as const,
  publish: (classId?: string) => ['admin', 'publish', classId ?? 'all'] as const,
  analytics: (c: string, e: string) => ['admin', 'analytics', c, e] as const,
  integrations: ['admin', 'integrations'] as const,
  runs: ['admin', 'runs'] as const,
  conflicts: ['admin', 'conflicts'] as const,
  documents: ['admin', 'documents'] as const,
  consent: ['admin', 'consent'] as const,
  assessments: ['admin', 'assessments'] as const,
  assessmentResults: (id: string) => ['admin', 'assessments', id] as const,
  bookings: ['admin', 'bookings'] as const,
  followUps: ['admin', 'followups'] as const,
  announcements: ['admin', 'announcements'] as const,
  templates: ['admin', 'templates'] as const,
  activity: ['admin', 'activity'] as const,
  promotion: ['admin', 'promotion'] as const,
};

const q = <T,>(queryKey: QueryKey, queryFn: () => Promise<T>, enabled = true) => ({ queryKey, queryFn, enabled });

export const useStructure = (enabled = true) => useQuery({ ...q(adminKeys.structure, adminService.structure, enabled), staleTime: 60_000 });
export const useAdminDashboard = () => useQuery(q(adminKeys.dashboard, adminService.dashboard));
export const useBanners = (enabled = true) => useQuery({ ...q(['admin', 'banners'], adminService.banners, enabled), staleTime: 5 * 60_000, refetchInterval: 5 * 60_000 });

/**
 * Whether the school's Raahi plan includes a feature (plan + overrides, from the structure profile).
 * Until the profile loads, or if the backend doesn't send `features`, everything counts as on.
 * Pass `enabled = false` where no staff member is signed in (students may not read the school structure).
 */
export function usePlanFeature(enabled = true) {
  const { data } = useStructure(enabled);
  const f = data?.profile.features;
  return (key: PlanFeature) => !f || f.includes(key);
}

/** WhatsApp and SMS are plan features; email, portal and links are always available. */
export function useChannelAllowed() {
  const has = usePlanFeature();
  return (channel: string) => (channel === 'whatsapp' ? has('whatsapp') : channel === 'sms' ? has('sms') : true);
}

export const useBadges = (enabled = true) => useQuery({ ...q(adminKeys.badges, adminService.badges, enabled), refetchInterval: 60_000 });
export const useNotifications = () => useQuery(q(adminKeys.notifications, adminService.notifications));
export const useOnboarding = () => useQuery(q(adminKeys.onboarding, adminService.onboarding));
export const useInvoices = () => useQuery(q(adminKeys.invoices, adminService.invoices));
export const useMapping = (t: string) => useQuery(q(adminKeys.mapping(t), () => adminService.mapping(t)));
export const useResults = (id: string) => useQuery(q(adminKeys.results(id), () => adminService.results(id), !!id));
export const useStudentDocuments = (id: string) => useQuery(q(adminKeys.studentDocs(id), () => adminService.studentDocuments(id), !!id));
export const useStudentBoardResults = (id: string) => useQuery(q(adminKeys.studentBoard(id), () => adminService.studentBoardResults(id), !!id));
export const useNotes = (id: string, enabled = true) => useQuery(q(adminKeys.notes(id), () => adminService.notes(id), !!id && enabled));
export const useMatches = (id: string) => useQuery(q(adminKeys.matches(id), () => adminService.matches(id), !!id));
export const useStudentActivity = (id: string) => useQuery(q(adminKeys.studentActivity(id), () => adminService.studentActivity(id), !!id));
export const useStudentAssessments = (id: string) => useQuery(q(adminKeys.studentAssessments(id), () => adminService.studentAssessments(id), !!id));
export const useGrading = () => useQuery(q(adminKeys.grading, adminService.grading));
export const useSheets = (examId?: string) => useQuery(q(adminKeys.sheets(examId), () => adminService.sheets(examId)));
export const useSheet = (id: string) => useQuery({ ...q(adminKeys.sheet(id), () => adminService.sheet(id), !!id), refetchOnWindowFocus: false });
export const useReportCardImports = () => useQuery(q(adminKeys.rcImports, adminService.reportCardImports));
export const useBoardResults = () => useQuery(q(adminKeys.board, adminService.boardResults));
export const useReportCard = (id: string, examId?: string) => useQuery(q(adminKeys.reportCard(id, examId), () => adminService.reportCard(id, examId), !!id));
export const usePublishStatus = (classId?: string) => useQuery(q(adminKeys.publish(classId), () => adminService.publishStatus(classId)));
export const useAnalytics = (c: string, e: string) => useQuery(q(adminKeys.analytics(c, e), () => adminService.analytics(c, e), !!c && !!e));
export const useIntegrations = () => useQuery(q(adminKeys.integrations, adminService.integrations));
export const useSyncRuns = () => useQuery(q(adminKeys.runs, adminService.syncRuns));
export const useConflicts = () => useQuery(q(adminKeys.conflicts, adminService.conflicts));
export const useDocuments = () => useQuery(q(adminKeys.documents, adminService.documents));
export const useConsent = () => useQuery(q(adminKeys.consent, adminService.consent));
export const useAssessments = () => useQuery(q(adminKeys.assessments, adminService.assessments));
export const useAssessmentResults = (id: string) => useQuery(q(adminKeys.assessmentResults(id), () => adminService.assessmentResults(id), !!id));
export const useBookings = () => useQuery(q(adminKeys.bookings, adminService.bookings));
export const useFollowUps = () => useQuery(q(adminKeys.followUps, adminService.followUps));
export const useAnnouncements = () => useQuery(q(adminKeys.announcements, adminService.announcements));
export const useTemplates = () => useQuery(q(adminKeys.templates, adminService.templates));
export const useActivity = () => useQuery(q(adminKeys.activity, adminService.activity));
export const usePromotionPreview = () => useQuery(q(adminKeys.promotion, adminService.promotionPreview));

/**
 * Mutation that refreshes all admin data (and the student directory) when it succeeds.
 * Admin data is small and inter-related (a sync resolution changes marks, badges and the dashboard).
 */
export function useAdminMutation<TVars, TData>(fn: (v: TVars) => Promise<TData>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: adminKeys.all });
      qc.invalidateQueries({ queryKey: studentKeys.institutionStudents });
      qc.invalidateQueries({ queryKey: studentKeys.dashboard });
    },
  });
}

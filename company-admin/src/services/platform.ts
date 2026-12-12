import { api, enc, qs } from './api';
import type {
  ActivityEntry, Announcement, AnnouncementInput, AuditEntry, BillingSummary, CompanyRole, CompanySettings, CreateSchoolInput, Dashboard,
  DataRequest, FeatureKey, FeatureState, InviteInfo, Invoice, InvoiceLine, InvoiceRow, InvoiceTotals, LoginStep, MfaSetup, MfaVerifyResult,
  Paged, Payment, Plan, PlanInput, PlatformHealth, PlatformUser, SchoolDetail, SchoolNote, SchoolRow, SchoolStaff, SchoolStatusAction,
  SchoolUsage, Subscription, SubscriptionChange, SupportSession, TeamMember,
} from '@/types';

/** Every call the panel makes. Paths are relative to /api/platform (see docs/COMPANY_ADMIN_API.md). */
const q = { quiet: true };

export const auth = {
  me: () => api.get<{ user: PlatformUser }>('/auth/me', q),
  login: (email: string, password: string) => api.post<LoginStep>('/auth/login', { email, password }, q),
  mfaSetup: (challengeId: string) => api.post<MfaSetup>('/auth/mfa/setup', { challengeId }, q),
  mfaVerify: (challengeId: string, code: string) => api.post<MfaVerifyResult>('/auth/mfa/verify', { challengeId, code }, q),
  recovery: (challengeId: string, code: string) => api.post<MfaVerifyResult>('/auth/recovery', { challengeId, code }, q),
  logout: (everywhere = false) => api.post<null>('/auth/logout', { everywhere }, q),
  changePassword: (currentPassword: string, newPassword: string) => api.post<null>('/auth/password', { currentPassword, newPassword }),
  invite: (token: string) => api.get<InviteInfo>(`/invites/${enc(token)}`, q),
  acceptInvite: (token: string, name: string, password: string) => api.post<LoginStep>(`/invites/${enc(token)}/accept`, { name, password }, q),
};

export interface SchoolFilters {
  search?: string;
  status?: string;
  plan?: string;
  board?: string;
  city?: string;
  trialEnding?: boolean;
  overdue?: boolean;
  page?: number;
  pageSize?: number;
}

export interface InvoiceFilters {
  status?: string;
  schoolId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditFilters {
  actor?: string;
  schoolId?: string;
  action?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export const platform = {
  dashboard: () => api.get<Dashboard>('/dashboard'),

  // Schools
  schools: (f: SchoolFilters) => api.get<Paged<SchoolRow>>(`/schools${qs({ ...f })}`),
  nextCode: () => api.get<{ code: string }>('/schools/next-code'),
  createSchool: (body: CreateSchoolInput) => api.post<SchoolDetail>('/schools', body),
  school: (id: string) => api.get<SchoolDetail>(`/schools/${enc(id)}`),
  updateSchool: (id: string, body: Partial<SchoolDetail>) => api.patch<SchoolDetail>(`/schools/${enc(id)}`, body),
  schoolAction: (id: string, action: SchoolStatusAction, body: { reason: string; confirmName?: string; exportFirst?: boolean }) =>
    api.post<SchoolDetail>(`/schools/${enc(id)}/${action}`, body),
  staff: (id: string) => api.get<SchoolStaff[]>(`/schools/${enc(id)}/staff`),
  inviteSchoolAdmin: (id: string, body: { name: string; email: string }) => api.post<SchoolStaff>(`/schools/${enc(id)}/staff/invite`, body),
  staffAction: (id: string, userId: string, action: 'resend-invite' | 'disable' | 'enable') =>
    api.post<SchoolStaff>(`/schools/${enc(id)}/staff/${enc(userId)}/${action}`),
  usage: (id: string) => api.get<SchoolUsage>(`/schools/${enc(id)}/usage`),
  activity: (id: string) => api.get<Paged<ActivityEntry>>(`/schools/${enc(id)}/activity`),
  notes: (id: string) => api.get<SchoolNote[]>(`/schools/${enc(id)}/notes`),
  addNote: (id: string, text: string) => api.post<SchoolNote>(`/schools/${enc(id)}/notes`, { text }),

  // Support sessions
  supportSessions: () => api.get<SupportSession[]>('/support-sessions'),
  startSupport: (id: string, body: { reason: string; minutes: number }) => api.post<SupportSession>(`/schools/${enc(id)}/support-sessions`, body),
  endSupport: (sessionId: string) => api.delete<null>(`/support-sessions/${enc(sessionId)}`),

  // Plans
  plans: () => api.get<Plan[]>('/plans'),
  createPlan: (body: PlanInput) => api.post<Plan>('/plans', body),
  updatePlan: (id: string, body: Partial<PlanInput>) => api.patch<Plan>(`/plans/${enc(id)}`, body),
  planStatus: (id: string, action: 'activate' | 'deactivate') => api.post<Plan>(`/plans/${enc(id)}/${action}`),

  // Subscriptions and features
  subscription: (id: string) => api.get<Subscription | null>(`/schools/${enc(id)}/subscription`),
  changeSubscription: (id: string, body: SubscriptionChange) => api.patch<Subscription>(`/schools/${enc(id)}/subscription`, body),
  extendTrial: (id: string, body: { days: number; reason: string }) => api.post<Subscription>(`/schools/${enc(id)}/subscription/extend-trial`, body),
  cancelSubscription: (id: string, body: { when: 'period_end' | 'now'; reason: string }) => api.post<Subscription>(`/schools/${enc(id)}/subscription/cancel`, body),
  reactivateSubscription: (id: string, body: { reason: string }) => api.post<Subscription>(`/schools/${enc(id)}/subscription/reactivate`, body),
  features: (id: string) => api.get<FeatureState[]>(`/schools/${enc(id)}/features`),
  setFeatures: (id: string, overrides: { key: FeatureKey; enabled: boolean | null; reason?: string; expiresAt?: string }[]) =>
    api.put<FeatureState[]>(`/schools/${enc(id)}/features`, { overrides }),

  // Billing
  invoices: (f: InvoiceFilters) => api.get<Paged<InvoiceRow> & { totals: InvoiceTotals }>(`/invoices${qs({ ...f })}`),
  invoice: (id: string) => api.get<Invoice>(`/invoices/${enc(id)}`),
  createInvoice: (body: { schoolId: string; fromSubscription?: boolean }) => api.post<Invoice>('/invoices', body),
  updateInvoice: (id: string, body: { lines?: Omit<InvoiceLine, 'id' | 'amount'>[]; notes?: string; dueDate?: string }) => api.patch<Invoice>(`/invoices/${enc(id)}`, body),
  issueInvoice: (id: string) => api.post<Invoice>(`/invoices/${enc(id)}/issue`),
  voidInvoice: (id: string, reason: string) => api.post<Invoice>(`/invoices/${enc(id)}/void`, { reason }),
  sendInvoice: (id: string) => api.post<Invoice>(`/invoices/${enc(id)}/send`),
  recordPayment: (id: string, body: Omit<Payment, 'id' | 'recordedBy'>) => api.post<Invoice>(`/invoices/${enc(id)}/payments`, body),
  billingSummary: () => api.get<BillingSummary>('/billing/summary'),

  // Data requests
  dataRequests: (status?: string) => api.get<Paged<DataRequest>>(`/data-requests${qs({ status })}`),
  dataRequestAction: (id: string, action: 'start' | 'complete' | 'reject', body?: { reason?: string; confirmUnpaid?: boolean }) =>
    api.post<DataRequest>(`/data-requests/${enc(id)}/${action}`, body ?? {}),

  // Announcements
  announcements: () => api.get<Announcement[]>('/announcements'),
  createAnnouncement: (body: AnnouncementInput) => api.post<Announcement>('/announcements', body),
  updateAnnouncement: (id: string, body: Partial<AnnouncementInput> & { end?: boolean }) => api.patch<Announcement>(`/announcements/${enc(id)}`, body),

  health: () => api.get<PlatformHealth>('/health'),

  // Team, settings, audit
  team: () => api.get<TeamMember[]>('/team'),
  inviteMember: (body: { name: string; email: string; role: CompanyRole }) => api.post<TeamMember>('/team', body),
  updateMember: (id: string, body: { role: CompanyRole }) => api.patch<TeamMember>(`/team/${enc(id)}`, body),
  memberAction: (id: string, action: 'disable' | 'enable' | 'reset-mfa') => api.post<TeamMember>(`/team/${enc(id)}/${action}`),
  settings: () => api.get<CompanySettings>('/settings'),
  saveSettings: (body: Omit<CompanySettings, 'consentVersions'>) => api.put<CompanySettings>('/settings', body),
  audit: (f: AuditFilters) => api.get<Paged<AuditEntry>>(`/audit${qs({ ...f })}`),
  auditCsvPath: (f: AuditFilters) => `/audit.csv${qs({ ...f, page: undefined, pageSize: undefined })}`,
};

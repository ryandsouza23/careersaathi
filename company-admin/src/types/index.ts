/**
 * Types for the Raahi Ops panel (company admin). They follow docs/prompts/company-admin-backend.md
 * and docs/COMPANY_ADMIN_API.md. Money is always in paise (integer), dates are ISO strings (UTC).
 */

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  error: { code: string; details?: unknown } | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ------------------------------------------------------------------ company staff

export type CompanyRole = 'owner' | 'admin' | 'finance' | 'support' | 'viewer';
export type MemberStatus = 'invited' | 'active' | 'disabled';

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  role: CompanyRole;
}

export interface TeamMember extends PlatformUser {
  status: MemberStatus;
  mfaEnabled: boolean;
  lastActiveAt?: string;
  invitedBy?: string;
  createdAt: string;
}

/** POST /auth/login and POST /invites/:token/accept. */
export interface LoginStep {
  step: 'mfa' | 'enrol';
  challengeId: string;
}

export interface MfaSetup {
  otpauthUrl: string;
  /** The same secret, for typing in by hand (base32, grouped). */
  secret: string;
}

export interface MfaVerifyResult {
  user: PlatformUser;
  /** Only when enrolling: 10 one-time codes, shown once. */
  recoveryCodes?: string[];
}

export interface InviteInfo {
  email: string;
  role: CompanyRole;
  invitedBy: string;
  expiresAt: string;
}

// ------------------------------------------------------------------ plans

export type FeatureKey = 'voice_calls' | 'phone_calls' | 'integrations' | 'report_card_reading' | 'whatsapp' | 'sms' | 'assessments' | 'analytics';

export interface PlanLimits {
  voiceMinutes: number;
  staffAccounts: number;
  storageGb: number;
}

export interface Plan {
  id: string;
  name: string;
  code: string;
  description: string;
  price: number;
  period: 'yearly' | 'monthly';
  pricingModel: 'per_student' | 'flat';
  includedSeats: number;
  limits: PlanLimits;
  features: FeatureKey[];
  status: 'active' | 'inactive';
  isTrial: boolean;
  schoolCount: number;
}

export type PlanInput = Omit<Plan, 'id' | 'status' | 'schoolCount'>;

// ------------------------------------------------------------------ schools

export type SchoolStatus = 'pending_approval' | 'active' | 'suspended' | 'offboarding' | 'offboarded';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';
export type Board = 'CBSE' | 'ICSE' | 'State' | 'IB' | 'IGCSE' | 'Other';

export interface SchoolRow {
  id: string;
  name: string;
  code: string;
  city: string;
  state: string;
  board: Board;
  status: SchoolStatus;
  planId: string;
  planName: string;
  subscriptionStatus: SubscriptionStatus;
  seatsUsed: number;
  seatsTotal: number;
  renewsOn?: string;
  trialEndsAt?: string;
  lastActiveAt?: string;
  students: number;
  overdueAmount: number;
  hasDemoData: boolean;
}

export interface SchoolDetail extends SchoolRow {
  address: string;
  academicYear: string;
  grades: number[];
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingName: string;
  gstin?: string;
  staffCount: number;
  createdAt: string;
  offboarding?: { requestedAt: string; deleteAfter: string; exportFirst: boolean; reason: string };
  features: FeatureKey[];
}

export interface CreateSchoolInput {
  name: string;
  code: string;
  board: Board;
  address: string;
  city: string;
  state: string;
  academicYear: string;
  grades: number[];
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  planId: string;
  seats: number;
  startDate?: string;
  trialDays?: number;
  priceOverride?: number;
  priceOverrideReason?: string;
  admin: { name: string; email: string };
}

export type SchoolStatusAction = 'activate' | 'suspend' | 'reactivate' | 'offboard' | 'cancel-offboard';

export interface SchoolStaff {
  id: string;
  name: string;
  email: string;
  role: 'institution_admin' | 'instructor' | 'counsellor';
  status: MemberStatus;
  lastActiveAt?: string;
}

export interface SchoolNote {
  id: string;
  text: string;
  by: string;
  at: string;
}

export interface ActivityEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

export interface UsageMonth {
  month: string;
  students: number;
  staff: number;
  voiceMinutes: number;
  calls: number;
  phoneCalls: number;
  messages: number;
  storageGb: number;
  syncs: number;
  syncFailures: number;
}

export interface SchoolUsage {
  months: UsageMonth[];
  limits: PlanLimits & { seats: number };
}

// ------------------------------------------------------------------ subscriptions and features

export interface Subscription {
  id: string;
  schoolId: string;
  planId: string;
  planName: string;
  seats: number;
  /** Price for one period, after any discount. */
  price: number;
  listPrice: number;
  discountReason?: string;
  period: Plan['period'];
  startedAt: string;
  currentPeriodEnd: string;
  trialEndsAt?: string;
  status: SubscriptionStatus;
  autoRenew: boolean;
  cancelAt?: string;
  pendingChange?: { planName: string; seats: number; effective: 'renewal'; at: string };
  history: { at: string; by: string; action: string; detail?: string }[];
}

export interface SubscriptionChange {
  planId: string;
  seats: number;
  effective: 'now' | 'renewal';
  priceOverride?: number;
  reason?: string;
}

export interface FeatureState {
  key: FeatureKey;
  inPlan: boolean;
  override?: { enabled: boolean; reason: string; expiresAt?: string; by: string; at: string };
  effective: boolean;
}

// ------------------------------------------------------------------ support sessions

export interface SupportSession {
  id: string;
  schoolId: string;
  schoolName: string;
  staffName: string;
  reason: string;
  startedAt: string;
  endsAt: string;
  /** One-time link into the school portal; only in the response that creates it. */
  link?: string;
}

// ------------------------------------------------------------------ billing

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'overdue' | 'void';
export type PaymentMethod = 'bank_transfer' | 'upi' | 'cheque' | 'card' | 'other';

export interface InvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface Payment {
  id: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  reference?: string;
  recordedBy: string;
}

export interface InvoiceRow {
  id: string;
  number?: string;
  schoolId: string;
  schoolName: string;
  status: InvoiceStatus;
  issueDate?: string;
  dueDate?: string;
  total: number;
  balance: number;
}

export interface Invoice extends InvoiceRow {
  /** Raahi's legal details from settings, printed on the invoice. */
  seller: { legalName: string; address: string; gstin: string; state: string };
  billingName: string;
  billingAddress: string;
  gstin?: string;
  placeOfSupply: string;
  sacCode: string;
  /** true = CGST + SGST, false = IGST. */
  intraState: boolean;
  lines: InvoiceLine[];
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  paid: number;
  payments: Payment[];
  voidReason?: string;
  sentAt?: string;
  notes?: string;
}

export interface InvoiceTotals {
  outstanding: number;
  overdue: number;
}

export interface BillingSummary {
  mrr: number;
  arr: number;
  outstanding: number;
  overdue: number;
  revenueByMonth: { month: string; amount: number }[];
  renewals: { days: 30 | 60 | 90; count: number; amount: number }[];
  upcomingRenewals: { schoolId: string; schoolName: string; renewsOn: string; amount: number }[];
}

// ------------------------------------------------------------------ data requests, announcements, health

export type DataRequestStatus = 'open' | 'in_progress' | 'completed' | 'rejected' | 'scheduled';

export interface DataRequest {
  id: string;
  schoolId: string;
  schoolName: string;
  type: 'export' | 'deletion';
  status: DataRequestStatus;
  requestedAt: string;
  requestedBy: string;
  assignee?: string;
  /** Deletion: the date the data is deleted (30 days after Complete). */
  deleteAfter?: string;
  /** Export: ready to download until this date. */
  downloadExpiresAt?: string;
  rejectReason?: string;
  hasUnpaidInvoice?: boolean;
}

export type AnnouncementLevel = 'info' | 'warning' | 'maintenance';

export interface Announcement {
  id: string;
  title: string;
  message: string;
  audience: { type: 'all' | 'schools' | 'plans'; ids: string[] };
  channels: ('notification' | 'banner')[];
  level: AnnouncementLevel;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'live' | 'ended';
  createdBy: string;
  reach: number;
}

export type AnnouncementInput = Pick<Announcement, 'title' | 'message' | 'audience' | 'channels' | 'level' | 'startsAt' | 'endsAt'>;

export interface PlatformHealth {
  checkedAt: string;
  services: { key: string; name: string; status: 'ok' | 'degraded' | 'down'; latencyMs?: number; errorRate?: number; detail?: string }[];
  queue: { waiting: number; running: number; failed24h: number };
  storage: { usedGb: number; totalGb: number };
  errors: { lastHour: number; last24h: number; byHour: { hour: string; count: number }[] };
  syncFailures: { schoolId: string; schoolName: string; count: number; lastError: string }[];
}

// ------------------------------------------------------------------ settings, audit, dashboard

export interface CompanySettings {
  legalName: string;
  address: string;
  gstin: string;
  state: string;
  sacCode: string;
  invoicePrefix: string;
  paymentTermsDays: number;
  defaultTrialDays: number;
  supportEmail: string;
  supportPhone: string;
  consentVersions: { version: string; publishedAt: string; current: boolean }[];
}

export interface AuditEntry {
  id: string;
  at: string;
  actorName: string;
  actorRole: CompanyRole | 'system';
  action: string;
  schoolId?: string;
  schoolName?: string;
  reason?: string;
  ip?: string;
}

export interface Dashboard {
  schoolsByStatus: Record<SchoolStatus, number>;
  students: number;
  staff: number;
  callsThisMonth: number;
  voiceMinutesThisMonth: number;
  mrr: number;
  arr: number;
  overdueAmount: number;
  trialsEnding7d: number;
  renewals30d: number;
  openDataRequests: number;
  syncFailures24h: number;
  revenueByMonth: { month: string; amount: number }[];
  attention: { kind: 'overdue' | 'trial' | 'sync' | 'pending'; schoolId: string; schoolName: string; detail: string }[];
  recentActivity: AuditEntry[];
}

/**
 * School Admin Portal types (Raahi). Mirrored in shared/types/admin.ts (copied from frontend/src/types).
 * Every list endpoint returns the standard envelope { success, message, data, error }.
 */
import type { Role } from './api';
import type { Student } from './student';

/** Where a record came from. Shown on students, marks and report cards. */
export type DataSource = 'synced' | 'imported' | 'manual';

export type ConsentStatus = 'not_sent' | 'sent' | 'accepted' | 'declined';
export type AssessmentStatus = 'not_assigned' | 'assigned' | 'in_progress' | 'completed';
export type Channel = 'sms' | 'email' | 'whatsapp';

// ---------------------------------------------------------------- School structure

export interface SchoolClass {
  /** "10-A" */
  id: string;
  grade: string;
  section: string;
  stream?: Student['stream'];
  classTeacherId?: string;
  studentCount?: number;
}

export interface Subject {
  id: string;
  name: string;
  grades: string[];
  /** Restrict to a stream in grades 11–12. */
  streams?: NonNullable<Student['stream']>[];
}

export interface TeacherAssignment {
  classId: string;
  subjectId: string;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'active' | 'invited' | 'disabled';
  assignments: TeacherAssignment[];
  lastActiveAt?: string;
}

export interface SchoolProfile {
  id: string;
  name: string;
  code: string;
  board: 'CBSE' | 'ICSE' | 'State';
  address?: string;
  city?: string;
  state?: string;
  principalName?: string;
  phone?: string;
  academicYear: string;
  grades: string[];
  brandColor?: string;
  reportCard: {
    showRank: boolean;
    showAttendance: boolean;
    showRemarks: boolean;
    signatureName: string;
  };
  plan: { name: string; seats: number; used: number; renewsOn: string };
  onboardingComplete: boolean;
  /** From the school's Raahi plan plus overrides (company admin panel). Missing = everything on. */
  features?: PlanFeature[];
  limits?: { seats: number; voiceMinutes: number; staffAccounts: number; storageGb: number };
  subscriptionStatus?: 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled' | 'expired';
  trialEndsAt?: string;
}

export type PlanFeature = 'voice_calls' | 'phone_calls' | 'integrations' | 'report_card_reading' | 'whatsapp' | 'sms' | 'assessments' | 'analytics';

/** GET /api/admin/banners: announcements from Raahi shown at the top of the school portal. */
export interface PortalBanner {
  id: string;
  level: 'info' | 'warning' | 'maintenance';
  title: string;
  message: string;
  endsAt: string;
}

export interface Invoice {
  id: string;
  number: string;
  date: string;
  amount: number;
  status: 'paid' | 'due';
}

// ---------------------------------------------------------------- Onboarding

export interface OnboardingState {
  /** Index of the furthest step the school has saved. */
  step: number;
  completed: boolean;
  school: { name: string; city: string; state: string; principalName: string; phone: string };
  board: SchoolProfile['board'];
  grades: string[];
  sections: Record<string, string[]>;
  subjects: Record<string, string[]>;
  invites: { name: string; email: string; role: Role; assignments: TeacherAssignment[] }[];
  integration: { providerId?: string; skipped: boolean };
  studentsUploaded: boolean;
}

// ---------------------------------------------------------------- Marks

export type ExamKind = 'unit_test' | 'half_yearly' | 'pre_board' | 'final';

export interface ExamComponent {
  id: string;
  label: string;
  max: number;
}

export interface Exam {
  id: string;
  name: string;
  kind: ExamKind;
  academicYear: string;
  grades: string[];
  startDate: string;
  endDate?: string;
  /** Total maximum per subject (sum of components). */
  maxMarks: number;
  passMarks: number;
  components: ExamComponent[];
  source: DataSource;
}

export type SheetStatus = 'not_started' | 'in_progress' | 'submitted' | 'approved' | 'locked';

/** One class + subject + exam: the unit a teacher fills in and an admin approves. */
export interface MarksSheet {
  id: string;
  examId: string;
  examName: string;
  classId: string;
  subjectId: string;
  subjectName: string;
  teacherId?: string;
  teacherName?: string;
  status: SheetStatus;
  entered: number;
  total: number;
  updatedAt?: string;
  submittedAt?: string;
  lockedAt?: string;
  source: DataSource;
}

export type MarkCode = 'AB' | 'EX' | 'ML';

export interface MarkEntry {
  studentId: string;
  /** Component id → marks (null = not entered). */
  components: Record<string, number | null>;
  /** Absent / Exempt / Medical. */
  code?: MarkCode | null;
  total?: number | null;
  grade?: string;
  source: DataSource;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MarksSheetDetail {
  sheet: MarksSheet;
  exam: Exam;
  students: Pick<Student, 'studentId' | 'name' | 'studentCode' | 'institutionCode'>[];
  entries: MarkEntry[];
  scale: GradingScale;
}

export interface SaveMarksInput {
  entries: Pick<MarkEntry, 'studentId' | 'components' | 'code'>[];
  /** Required when the sheet is locked. */
  reason?: string;
}

export interface GradeBand {
  grade: string;
  min: number;
  max: number;
  point?: number;
  remark?: string;
}

export interface GradingScale {
  id: string;
  name: string;
  preset: 'CBSE' | 'ICSE' | 'State' | 'Custom';
  bands: GradeBand[];
}

/** One student's marks for one exam, used on the profile Academics tab. */
export interface StudentExamResult {
  examId: string;
  examName: string;
  academicYear: string;
  date: string;
  subjects: { subjectId: string; subject: string; marks: number | null; max: number; grade?: string; code?: MarkCode | null; source: DataSource }[];
  percentage: number | null;
  rank?: number;
  status: SheetStatus;
}

export interface BoardResult {
  id: string;
  studentId: string;
  studentName: string;
  board: string;
  year: string;
  rollNo: string;
  percentage: number;
  fileName: string;
  uploadedAt: string;
  source: DataSource;
}

export interface ExtractedField {
  subject: string;
  marks: number | null;
  max: number;
  /** 0–1 */
  confidence: number;
}

export interface ReportCardImport {
  id: string;
  fileName: string;
  studentId?: string;
  studentName?: string;
  matchedBy?: 'filename' | 'document' | 'manual';
  examId: string;
  status: 'needs_review' | 'approved' | 'unmatched';
  fields: ExtractedField[];
  uploadedAt: string;
}

export interface PublishStatus {
  studentId: string;
  studentName: string;
  classId: string;
  consent: ConsentStatus;
  status: 'not_published' | 'published' | 'viewed' | 'blocked_no_consent';
  channel?: Channel | 'link';
  publishedAt?: string;
}

export interface ClassAnalytics {
  classId: string;
  examId: string;
  subjectAverages: { subject: string; average: number; previous?: number; passRate: number }[];
  topPerformers: { studentId: string; name: string; percentage: number }[];
  belowPass: { studentId: string; name: string; subject: string; marks: number; passMarks: number }[];
}

// ---------------------------------------------------------------- Integrations

export type SyncEntity = 'students' | 'classes' | 'teachers' | 'subjects' | 'exams' | 'marks' | 'attendance' | 'report_cards';
export type SyncFrequency = 'realtime' | 'hourly' | 'daily' | 'manual';

export interface IntegrationProvider {
  id: string;
  name: string;
  description: string;
  auth: 'oauth' | 'api_key' | 'file';
  supports: SyncEntity[];
  realtime: boolean;
}

export interface IntegrationConnection {
  id: string;
  providerId: string;
  providerName: string;
  displayName: string;
  status: 'connected' | 'error' | 'paused';
  connectedAt: string;
  connectedBy: string;
  entities: SyncEntity[];
  direction: 'read_only' | 'two_way';
  frequency: SyncFrequency;
  lastSyncAt?: string;
  lastSyncStatus?: 'ok' | 'partial' | 'failed';
  nextSyncAt?: string;
  classMap: Record<string, string>;
  fieldMap: Record<string, string>;
  /** Promotion is handled by the school system. */
  handlesPromotion: boolean;
}

export interface SyncRun {
  id: string;
  startedAt: string;
  finishedAt: string;
  trigger: 'scheduled' | 'manual' | 'file_drop';
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  conflicts: number;
  errors: { record: string; message: string }[];
}

export interface SyncConflict {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  type: 'marks' | 'contact' | 'profile';
  field: string;
  label: string;
  subjectId?: string;
  examId?: string;
  raahiValue: string;
  raahiChangedBy: string;
  raahiChangedAt: string;
  schoolValue: string;
  schoolChangedBy: string;
  schoolChangedAt: string;
  status: 'open' | 'resolved';
  resolution?: { choice: 'raahi' | 'school' | 'custom'; value: string; note?: string; by: string; at: string };
}

export interface ResolveConflictsInput {
  ids: string[];
  choice: 'raahi' | 'school' | 'custom';
  value?: string;
  note?: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  checks: { label: string; ok: boolean; detail?: string }[];
  /** Classes found in the school system, e.g. "X-A". */
  remoteClasses: string[];
  remoteFields: string[];
}

export interface SyncPreview {
  students: { add: number; update: number; unchanged: number };
  classes: number;
  teachers: number;
  marks: number;
  sample: { name: string; remoteClass: string; mappedClass: string; action: 'add' | 'update' }[];
}

// ---------------------------------------------------------------- Imports

export interface ImportRowResult {
  row: number;
  status: 'add' | 'update' | 'skip' | 'error';
  messages: string[];
}

export interface ImportSummary {
  added: number;
  updated: number;
  skipped: number;
  failed: number;
  /** Backend: rows the server's own validation refused (1-based row numbers of the rows sent). */
  errors?: { row: number; message: string }[];
}

// ---------------------------------------------------------------- Signed uploads (backend addition)

/** POST /api/admin/uploads { purpose, files } → one of these per file. PUT the raw bytes to uploadUrl. */
export interface UploadTarget {
  uploadId: string;
  name: string;
  uploadUrl: string;
  method: 'PUT';
  expiresAt: string;
}

export type UploadPurpose = 'document' | 'report_card' | 'board_result' | 'logo' | 'sync_drop';

/** Saved column mapping, remembered per import type. */
export type ColumnMapping = Record<string, string>;

// ---------------------------------------------------------------- Documents & consent

export type DocumentType = 'report_card' | 'marksheet' | 'id_proof' | 'certificate' | 'medical' | 'other';

export interface StudentDocument {
  id: string;
  studentId?: string;
  studentName?: string;
  fileName: string;
  type: DocumentType;
  year: string;
  sizeKb: number;
  mime: 'application/pdf' | 'image/jpeg' | 'image/png';
  uploadedAt: string;
  uploadedBy: string;
  source: DataSource;
  matched: boolean;
  /** Backend: true when the file itself was uploaded (download via /api/admin/documents/:id/download). */
  hasFile?: boolean;
}

export interface ConsentRecord {
  studentId: string;
  studentName: string;
  classId: string;
  guardianName: string;
  guardianMobile: string;
  status: ConsentStatus;
  channel?: Channel;
  sentAt?: string;
  respondedAt?: string;
  reminders: number;
}

// ---------------------------------------------------------------- Assessments, counselling, comms

export interface Assessment {
  id: string;
  name: string;
  description: string;
  durationMin: number;
  audience: { grades: string[]; sections: string[]; studentIds?: string[] };
  dueDate: string;
  assigned: number;
  completed: number;
  inProgress: number;
  createdAt: string;
}

export interface AssessmentResult {
  studentId: string;
  name: string;
  classId: string;
  status: AssessmentStatus;
  completedAt?: string;
  topInterests?: string[];
  cluster?: string;
}

export interface CounsellingNote {
  id: string;
  studentId: string;
  authorName: string;
  authorRole: Role;
  text: string;
  createdAt: string;
  followUp?: { due: string; done: boolean };
}

export interface CareerMatch {
  cluster: string;
  fit: number;
  why: string;
  source: 'ai_generated';
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: { grades: string[]; sections: string[] };
  channels: (Channel | 'portal')[];
  sentAt: string;
  sentBy: string;
  recipients: number;
}

export interface MessageTemplate {
  id: string;
  name: string;
  channel: Channel;
  body: string;
}

export interface ActivityEntry {
  id: string;
  at: string;
  actorName: string;
  actorRole: Role | 'system';
  category: 'sync' | 'marks' | 'students' | 'consent' | 'documents' | 'settings' | 'auth' | 'integrations';
  action: string;
  target?: string;
  reason?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  at: string;
  read: boolean;
  link?: string;
}

export interface NavBadges {
  conflicts: number;
  marksToReview: number;
  consentMissing: number;
  unmatchedDocuments: number;
}

export interface SearchResult {
  type: 'student' | 'page' | 'class';
  id: string;
  label: string;
  sublabel?: string;
  to: string;
}

// ---------------------------------------------------------------- Dashboard & reports

export interface AdminDashboard {
  totals: {
    students: number;
    consentRate: number;
    assessmentCompletion: number;
    marksProgress: { examName: string; entered: number; total: number };
    upcomingSessions: number;
    conflicts: number;
  };
  sync?: { providerName: string; lastSyncAt?: string; status?: IntegrationConnection['lastSyncStatus'] };
  interestDistribution: { interest: string; count: number }[];
  clustersByGrade: { grade: string; [cluster: string]: number | string }[];
  clusters: string[];
  nextSteps: { id: string; label: string; done: boolean; to: string }[];
}

export type ReportType = 'class_marks' | 'consent' | 'assessment' | 'career_interest' | 'student_list';

export interface ReportPreview {
  title: string;
  columns: string[];
  rows: (string | number)[][];
}

export interface PromotionPreview {
  moves: { from: string; to: string; count: number }[];
  held: { studentId: string; name: string; classId: string; reason: string }[];
  handledBySync: boolean;
}

/** A follow-up meeting booked by a counsellor or admin (the counselling itself stays the voice AI). */
export interface CounsellingBooking {
  id: string;
  studentId: string;
  studentName: string;
  classId: string;
  at: string;
  mode: 'in_person' | 'phone' | 'voice_ai';
  withName: string;
  purpose: string;
  status: 'scheduled' | 'done' | 'cancelled';
}

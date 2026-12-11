/** Where a piece of information came from. Must always be shown to the user. */
export type InfoSource =
  | 'institution'
  | 'student_stated'
  | 'ai_generated'
  | 'exploratory_inference';

export type ProfileStatus = 'not_started' | 'in_progress' | 'completed';

export interface Student {
  _id?: string;
  /** Combined display ID, e.g. "1230024". Used in routes. */
  studentId: string;
  institutionId?: string;
  institutionCode: string;
  /** Keep as string: preserves leading zeros ("0024"). */
  studentCode: string;
  institutionName?: string;
  name: string;
  class: string;
  section?: string;
  /** Backend should send a masked value, e.g. "+91 ••••• ••210". */
  registeredMobile?: string;
  preferredLanguage?: string;
  profileStatus: ProfileStatus;
  /** 0–100 if the backend computes it. */
  profileCompletion?: number;
  interests?: string[];
  favoriteSubjects?: string[];
  extracurriculars?: string[];
  needsFollowUp?: boolean;
  lastSessionAt?: string;
  sessionCount?: number;
  createdAt?: string;
  // ---- School admin fields (all optional so the student portal is unaffected) ----
  /** Admission number used by the school. Same as studentCode for Nexus. */
  admissionNo?: string;
  dob?: string;
  gender?: 'female' | 'male' | 'other';
  stream?: 'Science' | 'Commerce' | 'Humanities';
  guardianName?: string;
  /** Always masked by the backend. */
  guardianMobile?: string;
  guardianEmail?: string;
  consentStatus?: import('./admin').ConsentStatus;
  assessmentStatus?: import('./admin').AssessmentStatus;
  /** Where the record came from: Synced / Imported / Entered manually. */
  dataSource?: import('./admin').DataSource;
  archived?: boolean;
  /** "Alumni" after Grade 12 promotion. */
  alumni?: boolean;
}

export interface CreateStudentInput {
  name: string;
  class: string;
  section?: string;
  studentCode: string;
  registeredMobile: string;
  preferredLanguage?: string;
}

/** POST /api/students. temporaryPassword is shown once so staff can hand it to the student. */
export interface CreateStudentResponse {
  student: Student;
  temporaryPassword?: string;
}

export interface AcademicRecord {
  _id?: string;
  id?: string;
  studentId?: string;
  subject: string;
  assessmentName?: string;
  marks?: number;
  maxMarks?: number;
  grade?: string;
  date?: string;
  source?: string;
  uploadedBy?: string;
  notes?: string;
  dataSource?: import('./admin').DataSource;
}

export interface CreateAcademicRecordInput {
  subject: string;
  assessmentName: string;
  marks?: number;
  maxMarks?: number;
  grade?: string;
  date: string;
  source: string;
  notes?: string;
}

/** Questionnaire answers (student-provided). Stored in student_interests. */
/** One item of the student's profile: from the questionnaire or a call, still true or not. */
export interface ProfileEvolutionItem {
  value: string;
  origin: 'questionnaire' | 'conversation';
  status: 'current' | 'removed';
  sessionId?: string;
  changedAt?: string;
  reason?: string;
}

export type ProfileEvolutionField = 'interests' | 'favoriteSubjects' | 'difficultSubjects' | 'curiousCareers';

export interface FocusArea {
  area: string;
  why?: string;
  sessionId?: string;
  at?: string;
}

export interface StudentInterests {
  /** Questionnaire answers with changes from calls layered on top (backend-computed). */
  profileEvolution?: Record<ProfileEvolutionField, ProfileEvolutionItem[]>;
  /** Where the student agreed to focus in their latest call. */
  focusAreas?: FocusArea[];
  studentId?: string;
  preferredLanguage?: string;
  hobbies: string[];
  favoriteSubjects: string[];
  difficultSubjects: string[];
  enjoyLearningAbout?: string;
  extracurriculars?: string;
  projects?: string;
  competitions?: string;
  skills?: string;
  practiceExamples?: string;
  curiousCareers: string[];
  wantToExplore?: string;
  isUncertain?: boolean;
  careerValues: string[];
  status?: ProfileStatus;
  lastCompletedStep?: number;
  updatedAt?: string;
}

export interface MemoryItem {
  id?: string;
  _id?: string;
  type: 'interest' | 'goal' | 'open_question' | 'insight' | 'change' | string;
  text: string;
  reason?: string;
  source: InfoSource | string;
  confidence?: 'confirmed' | 'tentative' | string;
  verifiedByStudent?: boolean;
  status?: 'active' | 'superseded' | 'rejected';
  sessionId?: string;
  createdAt?: string;
}

export interface StudentMemory {
  studentId?: string;
  items: MemoryItem[];
  updatedAt?: string;
}

export interface SourceRef {
  label: string;
  url?: string;
}

export interface CareerPathway {
  id?: string;
  title: string;
  description?: string;
  rationale?: string;
  relevantSubjects?: string[];
  educationRoutes?: string[];
  requirements?: string[];
  skills?: string[];
  nextSteps?: string[];
  sources?: SourceRef[];
  needsVerification?: boolean;
  status?: 'exploring' | 'interested' | 'worth_researching' | 'set_aside' | string;
  sessionId?: string;
}

export interface CareerRecommendations {
  studentId?: string;
  sessionId?: string;
  pathways: CareerPathway[];
  nextSteps?: string[];
  skillsToDevelop?: string[];
  openQuestions?: string[];
  subjectsDiscussed?: string[];
  interestsExplored?: string[];
  generatedAt?: string;
}

/** Shape returned by GET /api/institution/students/:studentId. */
export interface InstitutionStudentDetail {
  student: Student;
  interests?: StudentInterests | null;
  aiInsights?: MemoryItem[];
  careerPathwaysExplored?: string[];
}

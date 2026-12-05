export type SessionStatus =
  | 'pending'
  | 'initiated'
  | 'connecting'
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface SessionMeta {
  _id?: string;
  sessionId: string;
  studentId: string;
  studentName?: string;
  studentClass?: string;
  institutionId?: string;
  status: SessionStatus;
  channel?: 'web' | 'phone';
  startedAt?: string;
  endedAt?: string;
  /** Seconds. */
  duration?: number;
  topics?: string[];
  summaryAvailable?: boolean;
  /** True when the student has shared the summary with the institution. */
  summaryShared?: boolean;
  transcriptAvailable?: boolean;
  identityVerified?: boolean;
  createdAt?: string;
}

export interface SessionSummary {
  sessionId?: string;
  date?: string;
  duration?: number;
  sessionSummary: string;
  topicsDiscussed: string[];
  studentInsights: string[];
  careerPathsExplored: string[];
  nextSteps: string[];
  openQuestions: string[];
  changesToProfile: string[];
  generatedAt?: string;
  /** Present on institution responses: whether this is a reduced/shared version. */
  visibility?: 'full' | 'shared';
}

export type Speaker = 'student' | 'assistant';

export interface TranscriptMessage {
  id?: string;
  _id?: string;
  providerEventId?: string;
  speaker: Speaker;
  text: string;
  timestamp: string;
  source?: string;
}

export interface SessionTranscript {
  sessionId: string;
  /** "live" if turns were captured during the call; "post_call" if delivered after it ended. */
  kind?: 'live' | 'post_call';
  messages: TranscriptMessage[];
}

export interface InstitutionDashboard {
  totals: {
    students: number;
    profilesCompleted: number;
    sessions: number;
    needsFollowUp: number;
  };
  recentActivity: ActivityItem[];
  recentSessions: SessionMeta[];
  /** Optional per-month counts; chart is only drawn when the backend sends this. */
  sessionsByMonth?: { month: string; count: number }[];
}

export interface ActivityItem {
  id: string;
  type: 'session_completed' | 'profile_completed' | 'student_created' | 'record_added' | string;
  studentId?: string;
  studentName?: string;
  description: string;
  timestamp: string;
}

export type RecordShareStatus = 'pending' | 'approved' | 'declined' | 'revoked' | 'cancelled';

/** A class teacher's request for, or a student's share of, one session's summary and/or transcript. */
export interface RecordShare {
  id: string;
  sessionId: string;
  studentId: string;
  studentName?: string;
  studentClass?: string;
  teacherId: string;
  teacherName?: string;
  summary: boolean;
  transcript: boolean;
  origin: 'teacher_request' | 'student_share';
  reason?: string;
  status: RecordShareStatus;
  createdAt?: string;
  respondedAt?: string;
}

export interface ClassTeacher {
  id: string;
  name: string;
}

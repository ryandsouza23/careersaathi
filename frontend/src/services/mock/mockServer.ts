/**
 * DEVELOPMENT-ONLY in-browser API. Active only when VITE_USE_MOCK=true.
 * Implements the same paths and response envelope as the backend contract.
 */
import { ApiError } from '../api';
import { safeSession } from '@/lib/storage';
import { db, INSTITUTION, mockUsers, teacherClasses } from './mockData';
import type { AuthUser } from '@/types/api';
import type { InstitutionDashboard, RecordShare, SessionMeta } from '@/types/session';
import type { Student } from '@/types/student';
import { createAdminRoutes, visibleStudents } from './adminRoutes';

const USER_KEY = 'cs.mockUser';
let memoryUser: AuthUser | null = null;

function currentUser(): AuthUser | null {
  if (memoryUser) return memoryUser;
  const raw = safeSession.get(USER_KEY);
  return raw ? (JSON.parse(raw) as AuthUser) : null;
}

function fail(status: number, message: string, code: string): never {
  throw new ApiError(message, status, code);
}

function requireUser(): AuthUser {
  const u = currentUser();
  if (!u) fail(401, 'Your session has ended. Please sign in again.', 'UNAUTHORIZED');
  return u;
}

function requireStaff(): AuthUser {
  const u = requireUser();
  if (u.role === 'student') fail(403, "You don't have permission to view this.", 'FORBIDDEN');
  return u;
}

/** Students may only access their own record. */
function requireStudentAccess(studentId: string): AuthUser {
  const u = requireUser();
  if (u.role === 'student' && u.studentId !== studentId)
    fail(403, "You don't have permission to view this.", 'FORBIDDEN');
  return u;
}

function findStudent(studentId: string): Student {
  const s = db.students.find((x) => x.studentId === studentId);
  if (!s) fail(404, 'Student not found.', 'STUDENT_NOT_FOUND');
  return s;
}

function findSession(sessionId: string): SessionMeta {
  const s = db.sessions.find((x) => x.sessionId === sessionId);
  if (!s) fail(404, 'Session not found.', 'SESSION_NOT_FOUND');
  requireStudentAccess(s.studentId);
  return s;
}

let nextSession = db.sessions.length + 1;
let nextShare = db.recordShares.length + 1;

function isClassTeacher(u: AuthUser, cls?: string) {
  return u.role === 'instructor' && !!cls && (teacherClasses[u.id] ?? []).includes(cls);
}

function classTeachers(cls?: string) {
  return mockUsers
    .filter((u) => u.role === 'instructor' && !!cls && (teacherClasses[u.id] ?? []).includes(cls))
    .map((u) => ({ id: u.id, name: u.name }));
}

/** What a teacher may read for a session, from approved shares. */
function teacherAccess(u: AuthUser, sessionId: string) {
  const approved = db.recordShares.filter((r) => r.sessionId === sessionId && r.teacherId === u.id && r.status === 'approved');
  return { summary: approved.some((r) => r.summary), transcript: approved.some((r) => r.transcript) };
}

function requireScope(body: any) {
  if (!body?.summary && !body?.transcript) fail(400, 'Choose the summary, the transcript or both.', 'VALIDATION_ERROR');
}

function findShare(id: string): RecordShare {
  const r = db.recordShares.find((x) => x.id === id);
  if (!r) fail(404, 'Request not found.', 'SHARE_NOT_FOUND');
  return r;
}

type Handler = (params: Record<string, string>, body: any) => unknown;
const routes: [string, string, Handler][] = [
  ['POST', '/api/auth/login', (_p, body) => {
    const id = String(body?.identifier ?? '').trim().toLowerCase();
    const user = mockUsers.find((u) => u.identifier.toLowerCase() === id);
    if (!user || !body?.password) fail(401, 'Incorrect ID/email or password.', 'INVALID_CREDENTIALS');
    const { identifier: _i, ...safe } = user;
    memoryUser = safe;
    safeSession.set(USER_KEY, JSON.stringify(safe));
    return { user: safe };
  }],
  ['POST', '/api/auth/logout', () => {
    memoryUser = null;
    safeSession.remove(USER_KEY);
    return null;
  }],
  ['GET', '/api/auth/me', () => requireUser()],

  ['GET', '/api/institution/dashboard', (): InstitutionDashboard => {
    requireStaff();
    const months = new Map<string, number>();
    db.sessions.forEach((s) => {
      const m = (s.startedAt ?? '').slice(0, 7);
      months.set(m, (months.get(m) ?? 0) + 1);
    });
    return {
      totals: {
        students: db.students.length,
        profilesCompleted: db.students.filter((s) => s.profileStatus === 'completed').length,
        sessions: db.sessions.length,
        needsFollowUp: db.students.filter((s) => s.needsFollowUp).length,
      },
      recentActivity: [...db.sessions]
        .filter((s) => s.status === 'completed')
        .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))
        .slice(0, 5)
        .map((s) => ({
          id: `act-${s.sessionId}`,
          type: 'session_completed',
          studentId: s.studentId,
          studentName: s.studentName,
          description: 'completed a counselling session',
          timestamp: s.endedAt ?? s.startedAt ?? '',
        })),
      recentSessions: [...db.sessions]
        .sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))
        .slice(0, 6),
      sessionsByMonth: [...months.entries()].sort().map(([month, count]) => ({ month, count })),
    };
  }],
  ['GET', '/api/institution/students', () => visibleStudents(requireStaff())],
  ['GET', '/api/institution/sessions', () => (requireStaff(), db.sessions)],
  ['GET', '/api/institution/students/:studentId', (p) => {
    requireStaff();
    const student = findStudent(p.studentId);
    return {
      student,
      interests: db.interests[p.studentId] ?? null,
      aiInsights: (db.memory[p.studentId] ?? []).filter((m) => m.source === 'exploratory_inference'),
      careerPathwaysExplored: (db.recommendations[p.studentId]?.pathways ?? []).map((x) => x.title),
    };
  }],

  ['GET', '/api/students', () => (requireStaff(), db.students)],
  ['POST', '/api/students', (_p, body) => {
    requireStaff();
    const code = String(body.studentCode).padStart(4, '0');
    if (db.students.some((s) => s.studentCode === code))
      fail(409, 'A student with this code already exists.', 'DUPLICATE_STUDENT');
    const s: Student = {
      studentId: `${INSTITUTION.code}${code}`,
      institutionId: INSTITUTION.id,
      institutionCode: INSTITUTION.code,
      institutionName: INSTITUTION.name,
      studentCode: code,
      name: body.name,
      class: body.class,
      section: body.section,
      registeredMobile: '+91 ••••• ••' + String(body.registeredMobile).slice(-3),
      preferredLanguage: body.preferredLanguage || 'English',
      profileStatus: 'not_started',
      profileCompletion: 0,
      interests: [],
      sessionCount: 0,
      createdAt: new Date().toISOString(),
    };
    db.students.push(s);
    return { student: s, temporaryPassword: 'MOCK-' + code };
  }],
  ['GET', '/api/students/:studentId', (p) => (requireStudentAccess(p.studentId), findStudent(p.studentId))],
  ['PUT', '/api/students/:studentId', (p, body) => {
    requireStudentAccess(p.studentId);
    const s = findStudent(p.studentId);
    Object.assign(s, { preferredLanguage: body.preferredLanguage ?? s.preferredLanguage });
    return s;
  }],
  ['GET', '/api/students/:studentId/interests', (p) => {
    requireStudentAccess(p.studentId);
    findStudent(p.studentId);
    return db.interests[p.studentId] ?? null;
  }],
  ['PUT', '/api/students/:studentId/interests', (p, body) => {
    requireStudentAccess(p.studentId);
    const s = findStudent(p.studentId);
    const saved = { ...body, studentId: p.studentId, updatedAt: new Date().toISOString() };
    db.interests[p.studentId] = saved;
    s.interests = [...(body.hobbies ?? [])];
    s.favoriteSubjects = body.favoriteSubjects ?? [];
    if (body.preferredLanguage) s.preferredLanguage = body.preferredLanguage;
    s.profileStatus = body.status === 'completed' ? 'completed' : 'in_progress';
    s.profileCompletion = Math.round(((body.lastCompletedStep ?? 0) / 6) * 100);
    return saved;
  }],
  ['GET', '/api/students/:studentId/academic-records', (p) => {
    requireStudentAccess(p.studentId);
    findStudent(p.studentId);
    return db.academicRecords[p.studentId] ?? [];
  }],
  ['POST', '/api/students/:studentId/academic-records', (p, body) => {
    const u = requireStaff();
    findStudent(p.studentId);
    const rec = { ...body, id: `ar-${Date.now()}`, studentId: p.studentId, uploadedBy: u.name };
    (db.academicRecords[p.studentId] ??= []).push(rec);
    return rec;
  }],
  ['GET', '/api/students/:studentId/memory', (p) => {
    requireStudentAccess(p.studentId);
    return { items: db.memory[p.studentId] ?? [] };
  }],
  ['GET', '/api/students/:studentId/recommendations', (p) => {
    requireStudentAccess(p.studentId);
    return db.recommendations[p.studentId] ?? { pathways: [] };
  }],
  ['GET', '/api/students/:studentId/sessions', (p) => {
    requireStudentAccess(p.studentId);
    return db.sessions.filter((s) => s.studentId === p.studentId);
  }],

  ['POST', '/api/students/:studentId/request-call', (p) => {
    const u = requireUser();
    if (u.role !== 'student' || u.studentId !== p.studentId)
      fail(403, 'Only the student can request their own call.', 'FORBIDDEN');
    const s = findStudent(p.studentId);
    const sessionId = `CS-${String(nextSession++).padStart(4, '0')}`;
    db.sessions.push({
      sessionId,
      studentId: s.studentId,
      studentName: s.name,
      studentClass: s.class,
      status: 'in_progress',
      channel: 'web',
      startedAt: new Date().toISOString(),
    });
    return { sessionId, token: 'mock-token', room_name: `mock-room-${sessionId}`, agent_name: 'careersaathi-agent' };
  }],
  ['GET', '/api/voice/sessions/:sessionId', (p) => findSession(p.sessionId)],

  ['GET', '/api/sessions/:sessionId', (p) => findSession(p.sessionId)],
  ['GET', '/api/sessions/:sessionId/summary', (p) => {
    const u = requireUser();
    const s = findSession(p.sessionId);
    const summary = db.summaries[p.sessionId];
    if (!summary) fail(404, 'The summary for this session is not ready yet.', 'SUMMARY_NOT_READY');
    if (u.role !== 'student') {
      if (!s.summaryShared && !teacherAccess(u, s.sessionId).summary)
        fail(403, 'The student has not shared this summary with the institution.', 'SUMMARY_NOT_SHARED');
      // Institution receives the shared version: no private insights / profile changes.
      return { ...summary, studentInsights: [], changesToProfile: [], visibility: 'shared', date: s.startedAt, duration: s.duration };
    }
    return { ...summary, visibility: 'full', date: s.startedAt, duration: s.duration };
  }],
  ['GET', '/api/sessions/:sessionId/transcript', (p) => {
    const u = requireUser();
    findSession(p.sessionId);
    if (u.role !== 'student' && !teacherAccess(u, p.sessionId).transcript)
      fail(403, 'Full transcripts are private to the student by default.', 'TRANSCRIPT_PRIVATE');
    return { sessionId: p.sessionId, kind: 'live', messages: db.transcripts[p.sessionId] ?? [] };
  }],

  ['GET', '/api/sessions/:sessionId/access', (p) => {
    const u = requireUser();
    findSession(p.sessionId);
    const all = db.recordShares.filter((r) => r.sessionId === p.sessionId).reverse();
    if (u.role === 'student') return all;
    if (u.role === 'instructor') return all.filter((r) => r.teacherId === u.id);
    return [];
  }],
  ['POST', '/api/sessions/:sessionId/access-requests', (p, body) => {
    const u = requireUser();
    const s = findSession(p.sessionId);
    if (!isClassTeacher(u, s.studentClass)) fail(403, "Only the student's class teachers can request their records.", 'FORBIDDEN');
    requireScope(body);
    if (s.status !== 'completed') fail(409, 'Records can only be shared after the session has finished.', 'SESSION_NOT_COMPLETED');
    if (db.recordShares.some((r) => r.sessionId === s.sessionId && r.teacherId === u.id && r.status === 'pending'))
      fail(409, 'You already have a request waiting for the student.', 'REQUEST_PENDING');
    const access = teacherAccess(u, s.sessionId);
    if ((!body.summary || access.summary) && (!body.transcript || access.transcript))
      fail(409, 'The student has already shared this with you.', 'ALREADY_SHARED');
    const r: RecordShare = {
      id: `rs-${nextShare++}`, sessionId: s.sessionId, studentId: s.studentId, studentName: s.studentName, studentClass: s.studentClass,
      teacherId: u.id, teacherName: u.name, summary: !!body.summary, transcript: !!body.transcript,
      origin: 'teacher_request', reason: body.reason || undefined, status: 'pending', createdAt: new Date().toISOString(),
    };
    db.recordShares.push(r);
    return r;
  }],
  ['POST', '/api/sessions/:sessionId/shares', (p, body) => {
    const u = requireUser();
    const s = findSession(p.sessionId);
    if (u.role !== 'student' || u.studentId !== s.studentId) fail(403, 'Only the student can share this.', 'FORBIDDEN');
    requireScope(body);
    if (s.status !== 'completed') fail(409, 'Records can only be shared after the session has finished.', 'SESSION_NOT_COMPLETED');
    const t = classTeachers(s.studentClass).find((x) => x.id === body.teacherId);
    if (!t) fail(400, 'Choose one of your class teachers.', 'VALIDATION_ERROR');
    const now = new Date().toISOString();
    const r: RecordShare = {
      id: `rs-${nextShare++}`, sessionId: s.sessionId, studentId: s.studentId, studentName: s.studentName, studentClass: s.studentClass,
      teacherId: t.id, teacherName: t.name, summary: !!body.summary, transcript: !!body.transcript,
      origin: 'student_share', status: 'approved', createdAt: now, respondedAt: now,
    };
    db.recordShares.push(r);
    return r;
  }],
  ['PUT', '/api/record-shares/:shareId/respond', (p, body) => {
    const u = requireUser();
    const r = findShare(p.shareId);
    if (u.role !== 'student' || u.studentId !== r.studentId) fail(403, "You don't have permission to do that.", 'FORBIDDEN');
    if (r.status !== 'pending') fail(409, 'This request has already been answered.', 'REQUEST_NOT_PENDING');
    r.status = body?.approve ? 'approved' : 'declined';
    r.respondedAt = new Date().toISOString();
    return r;
  }],
  ['DELETE', '/api/record-shares/:shareId', (p) => {
    const u = requireUser();
    const r = findShare(p.shareId);
    if (u.role === 'student' && u.studentId === r.studentId) {
      if (r.status === 'approved') r.status = 'revoked';
      else if (r.status === 'pending') r.status = 'declined';
      else fail(409, 'This is no longer shared.', 'SHARE_NOT_ACTIVE');
    } else if (u.role === 'instructor' && r.teacherId === u.id) {
      if (r.status !== 'pending') fail(409, 'Only a waiting request can be cancelled.', 'REQUEST_NOT_PENDING');
      r.status = 'cancelled';
    } else fail(403, "You don't have permission to do that.", 'FORBIDDEN');
    r.respondedAt = new Date().toISOString();
    return r;
  }],
  ['GET', '/api/students/:studentId/teachers', (p) => {
    requireStudentAccess(p.studentId);
    return classTeachers(findStudent(p.studentId).class);
  }],
  ['GET', '/api/students/:studentId/access-requests', (p) => {
    const u = requireUser();
    if (u.role !== 'student' || u.studentId !== p.studentId) fail(403, 'Only the student can see their requests.', 'FORBIDDEN');
    return db.recordShares.filter((r) => r.studentId === p.studentId && r.status === 'pending').reverse();
  }],
  ['GET', '/api/institution/record-shares', () => {
    const u = requireStaff();
    return u.role === 'instructor' ? db.recordShares.filter((r) => r.teacherId === u.id).reverse() : [];
  }],
  ['GET', '/api/sessions/:sessionId/recommendations', (p) => {
    const s = findSession(p.sessionId);
    const rec = db.recommendations[s.studentId];
    return { ...rec, pathways: (rec?.pathways ?? []).filter((x) => x.sessionId === p.sessionId) };
  }],
];

routes.push(
  ...createAdminRoutes({
    requireUser,
    requireStaff,
    fail,
    setSession: (u) => {
      memoryUser = u;
      if (u) safeSession.set(USER_KEY, JSON.stringify(u));
      else safeSession.remove(USER_KEY);
    },
  }),
);

function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/');
  const b = path.split('?')[0].split('/');
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export async function mockRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 250 + Math.random() * 250));
  for (const [m, pattern, handler] of routes) {
    if (m !== method) continue;
    const params = match(pattern, path);
    if (params) {
      // Query-string values are merged into params (path params win).
      new URLSearchParams(path.split('?')[1] ?? '').forEach((v, k) => (params[k] ??= v));
      return structuredClone(handler(params, body)) as T;
    }
  }
  fail(404, 'Not found.', 'NOT_FOUND');
}

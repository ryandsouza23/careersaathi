/**
 * DEVELOPMENT-ONLY mock endpoints for the School Admin Portal (VITE_USE_MOCK=true).
 * Same paths and envelope as docs/API_CONTRACT.md → "School Admin Portal".
 */
import { db, INSTITUTION, mockUsers } from './mockData';
import * as A from './adminData';
import type { AuthUser, Role } from '@/types/api';
import type { Student } from '@/types/student';
import type {
  ActivityEntry,
  AdminDashboard,
  ClassAnalytics,
  ConsentRecord,
  MarkEntry,
  MarksSheet,
  PublishStatus,
  ReportPreview,
  StudentExamResult,
  SyncRun,
} from '@/types/admin';

type Handler = (params: Record<string, string>, body: any) => unknown;
export interface MockHelpers {
  requireUser: () => AuthUser;
  requireStaff: () => AuthUser;
  fail: (status: number, message: string, code: string) => never;
  setSession: (u: AuthUser | null) => void;
}

const ADMIN_ROLES: Role[] = ['institution_admin', 'institution', 'admin', 'super_admin'];
export const isAdmin = (u?: AuthUser | null) => !!u && ADMIN_ROLES.includes(u.role);
const isTeacher = (u: AuthUser) => u.role === 'instructor' || u.role === 'staff';
const now = () => new Date().toISOString();
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Students a user may see. Teachers: only classes they teach. */
export function visibleStudents(u: AuthUser): Student[] {
  if (isTeacher(u)) {
    const cls = new Set(A.assignmentsFor(u.id).map((a) => a.classId));
    return db.students.filter((s) => cls.has(A.classOf(s)) && !s.archived);
  }
  return db.students;
}

function log(u: { name: string; role: Role | 'system' }, category: ActivityEntry['category'], action: string, target?: string, reason?: string) {
  A.activity.unshift({ id: `ac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: now(), actorName: u.name, actorRole: u.role, category, action, target, reason });
}

function entryTotal(e: MarkEntry | undefined): number | null {
  if (!e || e.code) return null;
  const vals = Object.values(e.components);
  if (!vals.length || vals.some((v) => v == null)) return null;
  return vals.reduce<number>((s, v) => s + (v ?? 0), 0);
}

function decorate(e: MarkEntry, max: number): MarkEntry {
  const total = entryTotal(e);
  return { ...e, total, grade: total == null ? undefined : A.gradeFor(Math.round((total / max) * 100)) };
}

function refreshSheet(sheet: MarksSheet) {
  const roster = A.studentsIn(sheet.classId);
  sheet.total = roster.length;
  sheet.entered = roster.filter((s) => {
    const e = A.marks.get(A.markKey(sheet.examId, sheet.subjectId, s.studentId));
    return e && (e.code || entryTotal(e) != null);
  }).length;
}

function studentResults(studentId: string): StudentExamResult[] {
  const s = db.students.find((x) => x.studentId === studentId);
  if (!s) return [];
  const classId = A.classOf(s);
  const subs = A.subjectsForClass(classId);
  return A.exams
    .filter((e) => e.startDate <= '2026-12-11')
    .map((exam) => {
      const rows = subs.map((sub) => {
        const e = A.marks.get(A.markKey(exam.id, sub.id, studentId));
        const total = entryTotal(e);
        return {
          subjectId: sub.id,
          subject: sub.name,
          marks: total,
          max: exam.maxMarks,
          code: e?.code ?? null,
          grade: total == null ? undefined : A.gradeFor(Math.round((total / exam.maxMarks) * 100)),
          source: e?.source ?? 'manual',
        };
      });
      const scored = rows.filter((r) => r.marks != null);
      const percentage = scored.length ? Math.round((scored.reduce((a, r) => a + (r.marks ?? 0), 0) / (scored.length * exam.maxMarks)) * 1000) / 10 : null;
      const sheetStatuses = A.sheets.filter((x) => x.examId === exam.id && x.classId === classId).map((x) => x.status);
      const status = sheetStatuses.every((x) => x === 'locked') ? 'locked' : sheetStatuses.every((x) => ['approved', 'locked'].includes(x)) ? 'approved' : 'in_progress';
      return { examId: exam.id, examName: exam.name, academicYear: exam.academicYear, date: exam.startDate, subjects: rows, percentage, status, rank: rankOf(studentId, exam.id) } as StudentExamResult;
    })
    .filter((r) => r.subjects.some((x) => x.marks != null || x.code));
}

function classPercentages(classId: string, examId: string) {
  const exam = A.exams.find((e) => e.id === examId)!;
  const subs = A.subjectsForClass(classId);
  return A.studentsIn(classId)
    .map((s) => {
      const totals = subs.map((sub) => entryTotal(A.marks.get(A.markKey(examId, sub.id, s.studentId)))).filter((v): v is number => v != null);
      return { studentId: s.studentId, name: s.name, percentage: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / (totals.length * exam.maxMarks)) * 1000) / 10 : null };
    })
    .filter((x): x is { studentId: string; name: string; percentage: number } => x.percentage != null)
    .sort((a, b) => b.percentage - a.percentage);
}

function rankOf(studentId: string, examId: string) {
  const s = db.students.find((x) => x.studentId === studentId);
  if (!s) return undefined;
  const i = classPercentages(A.classOf(s), examId).findIndex((x) => x.studentId === studentId);
  return i >= 0 ? i + 1 : undefined;
}

function consentRecords(list: Student[]): ConsentRecord[] {
  return list.map((s) => {
    const l = A.consentLog.get(s.studentId);
    return {
      studentId: s.studentId,
      studentName: s.name,
      classId: A.classOf(s),
      guardianName: s.guardianName ?? '—',
      guardianMobile: s.guardianMobile ?? '—',
      status: s.consentStatus ?? 'not_sent',
      channel: l?.channel,
      sentAt: l?.sentAt,
      respondedAt: l?.respondedAt,
      reminders: l?.reminders ?? 0,
    };
  });
}

function assessmentCounts() {
  A.assessments.forEach((a) => {
    const target = db.students.filter((s) => a.audience.grades.includes(s.class) && a.audience.sections.includes(s.section ?? '') && !s.archived);
    a.assigned = target.filter((s) => s.assessmentStatus !== 'not_assigned').length;
    a.completed = target.filter((s) => s.assessmentStatus === 'completed').length;
    a.inProgress = target.filter((s) => s.assessmentStatus === 'in_progress').length;
  });
  return A.assessments;
}

function careerMatches(s: Student) {
  const counts = new Map<string, number>();
  (s.interests ?? []).forEach((i) => {
    const c = A.clusterFor({ ...s, interests: [i] }) ?? A.CLUSTERS[5];
    counts.set(c, (counts.get(c) ?? 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cluster, n], i) => ({
      cluster,
      fit: Math.min(92, 58 + n * 14 - i * 6),
      why: `Based on interest in ${(s.interests ?? []).filter((x) => A.clusterFor({ ...s, interests: [x] }) === cluster).join(', ')} from the questionnaire and calls.`,
      source: 'ai_generated' as const,
    }));
}

/** Parses "10234_marksheet.pdf" → student by admission number. */
function matchFile(name: string) {
  const m = name.match(/(?:^|[^0-9])(\d{3,4})(?=[_\-. ])/);
  if (!m) return undefined;
  const code = m[1].padStart(4, '0');
  return db.students.find((s) => s.studentCode === code || s.admissionNo === code);
}

export function createAdminRoutes(h: MockHelpers): [string, string, Handler][] {
  const { requireUser, requireStaff, fail, setSession } = h;
  const challenges = new Map<string, { user: AuthUser & { identifier: string }; step: 'otp' | '2fa' }>();

  const requireAdmin = () => {
    const u = requireStaff();
    if (!isAdmin(u)) fail(403, 'Only school admins can do this.', 'FORBIDDEN');
    return u;
  };
  const requireNotTeacher = () => {
    const u = requireStaff();
    if (isTeacher(u)) fail(403, "Teachers can't view this.", 'FORBIDDEN');
    return u;
  };
  const findStudent = (id: string) => db.students.find((s) => s.studentId === id) ?? fail(404, 'Student not found.', 'STUDENT_NOT_FOUND');
  const findSheet = (id: string) => A.sheets.find((s) => s.id === id) ?? fail(404, 'Marks sheet not found.', 'SHEET_NOT_FOUND');
  const canEditSheet = (u: AuthUser, sheet: MarksSheet) => isAdmin(u) || (isTeacher(u) && sheet.teacherId === u.id);

  return [
    // ---------------------------------------------------------------- Auth (staff: email + one-time code)
    ['POST', '/api/auth/otp/request', (_p, body) => {
      const email = String(body?.email ?? '').trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Enter a valid email address, for example name@school.edu.', 'VALIDATION_ERROR');
      const user = mockUsers.find((u) => u.email?.toLowerCase() === email && u.role !== 'student');
      if (!user) return fail(404, "We couldn't find a staff account with that email. Ask your school admin to invite you.", 'USER_NOT_FOUND');
      const challengeId = `ch-${Date.now()}`;
      challenges.set(challengeId, { user, step: 'otp' });
      const [name, domain] = email.split('@');
      return { challengeId, maskedEmail: `${name.slice(0, 2)}•••@${domain}`, expiresInSeconds: 300 };
    }],
    ['POST', '/api/auth/otp/verify', (_p, body) => {
      const c = challenges.get(body?.challengeId);
      if (!c) return fail(400, 'This code has expired. Please ask for a new one.', 'CHALLENGE_EXPIRED');
      if (!/^\d{6}$/.test(String(body?.code ?? ''))) fail(400, 'Enter the 6-digit code from your email.', 'INVALID_CODE');
      if (body.code === '000000') fail(400, "That code isn't right. Check the latest email and try again.", 'INVALID_CODE');
      if (isAdmin(c.user)) {
        c.step = '2fa';
        return { twoFactorRequired: true, challengeId: body.challengeId };
      }
      challenges.delete(body.challengeId);
      const { identifier: _i, ...safe } = c.user;
      setSession(safe);
      log(safe, 'auth', 'Signed in with one-time code');
      return { user: safe };
    }],
    ['POST', '/api/auth/2fa/verify', (_p, body) => {
      const c = challenges.get(body?.challengeId);
      if (!c || c.step !== '2fa') return fail(400, 'Please start signing in again.', 'CHALLENGE_EXPIRED');
      if (!/^\d{6}$/.test(String(body?.code ?? ''))) fail(400, 'Enter the 6-digit code from your authenticator app.', 'INVALID_CODE');
      challenges.delete(body.challengeId);
      const { identifier: _i, ...safe } = c.user;
      setSession(safe);
      log(safe, 'auth', 'Signed in with one-time code and 2-step check');
      return { user: safe };
    }],
    ['GET', '/api/invites/:token', (p) => {
      if (p.token !== 'demo-invite') fail(404, 'This invite link has expired or was already used. Ask your school admin for a new one.', 'INVITE_NOT_FOUND');
      return { email: 'pooja.bhat@nexus.example', name: 'Pooja Bhat', role: 'instructor', schoolName: INSTITUTION.name, invitedBy: 'Meera Nair', assignments: [{ classId: '8-A', subjectId: 'eng' }, { classId: '8-B', subjectId: 'eng' }] };
    }],
    ['POST', '/api/invites/:token/accept', (p, body) => {
      if (p.token !== 'demo-invite') fail(404, 'This invite link has expired.', 'INVITE_NOT_FOUND');
      if (!body?.agree) fail(400, 'Please accept the data protection terms to continue.', 'VALIDATION_ERROR');
      const st = A.staff.find((s) => s.id === 'u-t12');
      if (st) Object.assign(st, { status: 'active', name: body.name || st.name, assignments: [{ classId: '8-A', subjectId: 'eng' }, { classId: '8-B', subjectId: 'eng' }] });
      const user: AuthUser = { id: 'u-t12', name: body.name || 'Pooja Bhat', email: 'pooja.bhat@nexus.example', role: 'instructor', institutionId: INSTITUTION.id, institutionName: INSTITUTION.name, institutionCode: INSTITUTION.code };
      if (!mockUsers.some((u) => u.id === user.id)) mockUsers.push({ ...user, identifier: user.email! });
      setSession(user);
      log(user, 'auth', 'Accepted staff invite');
      return { user };
    }],

    // ---------------------------------------------------------------- Structure, dashboard, badges
    ['GET', '/api/admin/structure', () => {
      const u = requireStaff();
      const teacher = isTeacher(u);
      return {
        profile: { ...A.profile, plan: { ...A.profile.plan, used: db.students.filter((s) => !s.archived).length } },
        classes: A.classes,
        subjects: A.subjects,
        staff: A.staff,
        scale: A.admin.scale,
        exams: A.exams,
        currentExamId: A.CURRENT_EXAM,
        myAssignments: teacher ? A.assignmentsFor(u.id) : [],
      };
    }],
    ['GET', '/api/admin/dashboard', (): AdminDashboard => {
      const u = requireStaff();
      const list = visibleStudents(u).filter((s) => !s.archived);
      const sheets = A.sheets.filter((s) => s.examId === A.CURRENT_EXAM && (!isTeacher(u) || s.teacherId === u.id));
      const assigned = list.filter((s) => s.assessmentStatus !== 'not_assigned');
      const interests = new Map<string, number>();
      list.forEach((s) => s.interests?.forEach((i) => interests.set(i, (interests.get(i) ?? 0) + 1)));
      const open = A.conflicts.filter((c) => c.status === 'open').length;
      const submitted = A.sheets.filter((s) => s.status === 'submitted').length;
      const noConsent = list.filter((s) => s.consentStatus === 'not_sent').length;
      const unmatched = A.documents.filter((d) => !d.matched).length;
      const notDone = list.filter((s) => s.assessmentStatus === 'assigned').length;
      return {
        totals: {
          students: list.length,
          consentRate: pct(list.filter((s) => s.consentStatus === 'accepted').length, list.length),
          assessmentCompletion: pct(assigned.filter((s) => s.assessmentStatus === 'completed').length, assigned.length),
          marksProgress: { examName: 'Half-Yearly', entered: sheets.reduce((a, s) => a + s.entered, 0), total: sheets.reduce((a, s) => a + s.total, 0) },
          upcomingSessions: A.bookings.filter((b) => b.status === 'scheduled').length,
          conflicts: isAdmin(u) ? open : 0,
        },
        sync: A.integration.connection
          ? { providerName: A.integration.connection.displayName, lastSyncAt: A.integration.connection.lastSyncAt, status: A.integration.connection.lastSyncStatus }
          : undefined,
        interestDistribution: [...interests.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([interest, count]) => ({ interest, count })),
        clusters: A.CLUSTERS,
        clustersByGrade: A.GRADES.map((g) => {
          const row: { grade: string; [k: string]: number | string } = { grade: `Grade ${g}` };
          A.CLUSTERS.forEach((c) => (row[c] = 0));
          list.filter((s) => s.class === g).forEach((s) => {
            const c = A.clusterFor(s);
            if (c) row[c] = (row[c] as number) + 1;
          });
          return row;
        }),
        nextSteps: isTeacher(u)
          ? sheets.filter((s) => s.status === 'in_progress' || s.status === 'not_started').slice(0, 4).map((s) => ({ id: s.id, label: `Finish ${s.classId} ${s.subjectName} marks (${s.entered}/${s.total})`, done: false, to: `/institution/marks/entry/${encodeURIComponent(s.id)}` }))
          : [
              { id: 'ns-conf', label: open ? `Review ${open} sync conflicts` : 'No sync conflicts to review', done: !open, to: '/institution/integrations/conflicts' },
              { id: 'ns-marks', label: submitted ? `Approve ${submitted} submitted marks sheets` : 'All submitted marks approved', done: !submitted, to: '/institution/marks?status=submitted' },
              { id: 'ns-consent', label: noConsent ? `Send consent requests to ${noConsent} guardians` : 'Consent requests sent to everyone', done: !noConsent, to: '/institution/consent?status=not_sent' },
              { id: 'ns-docs', label: unmatched ? `Match ${unmatched} unmatched documents` : 'All documents matched', done: !unmatched, to: '/institution/documents?view=unmatched' },
              { id: 'ns-assess', label: notDone ? `Remind ${notDone} students to start their assessment` : 'Assessments on track', done: !notDone, to: '/institution/assessments' },
            ],
      };
    }],
    ['GET', '/api/admin/badges', () => {
      const u = requireStaff();
      const admin = isAdmin(u);
      return {
        conflicts: admin ? A.conflicts.filter((c) => c.status === 'open').length : 0,
        marksToReview: admin ? A.sheets.filter((s) => s.status === 'submitted').length : 0,
        consentMissing: admin ? db.students.filter((s) => s.consentStatus === 'not_sent' && !s.archived).length : 0,
        unmatchedDocuments: admin ? A.documents.filter((d) => !d.matched).length : 0,
      };
    }],
    ['GET', '/api/admin/notifications', () => {
      const u = requireStaff();
      return isAdmin(u) ? A.notifications : A.notifications.filter((n) => n.id === 'nt-2');
    }],
    ['POST', '/api/admin/notifications/read', () => {
      requireStaff();
      A.notifications.forEach((n) => (n.read = true));
      return null;
    }],

    // ---------------------------------------------------------------- Onboarding & settings
    ['GET', '/api/admin/onboarding', () => (requireAdmin(), A.onboarding)],
    ['PUT', '/api/admin/onboarding', (_p, body) => {
      const u = requireAdmin();
      Object.assign(A.onboarding, body);
      if (body?.completed) {
        A.profile.onboardingComplete = true;
        log(u, 'settings', 'Finished school setup');
      }
      return A.onboarding;
    }],
    ['PUT', '/api/admin/school', (_p, body) => {
      const u = requireAdmin();
      Object.assign(A.profile, body);
      log(u, 'settings', 'Updated school profile');
      return A.profile;
    }],
    ['POST', '/api/admin/classes', (_p, body) => {
      const u = requireAdmin();
      const id = `${body.grade}-${String(body.section).toUpperCase()}`;
      if (A.classes.some((c) => c.id === id)) fail(409, `Class ${id} already exists.`, 'DUPLICATE_CLASS');
      A.classes.push({ id, grade: body.grade, section: String(body.section).toUpperCase(), studentCount: 0 });
      log(u, 'settings', `Added class ${id}`);
      return A.classes;
    }],
    ['DELETE', '/api/admin/classes/:id', (p) => {
      const u = requireAdmin();
      const c = A.classes.find((x) => x.id === p.id) ?? fail(404, 'Class not found.', 'NOT_FOUND');
      if (A.studentsIn(c.id).length) fail(409, `Class ${c.id} still has ${A.studentsIn(c.id).length} students. Move them first.`, 'CLASS_NOT_EMPTY');
      A.classes.splice(A.classes.indexOf(c), 1);
      log(u, 'settings', `Removed class ${c.id}`);
      return A.classes;
    }],
    ['POST', '/api/admin/subjects', (_p, body) => {
      const u = requireAdmin();
      const id = String(body.name).toLowerCase().replace(/[^a-z]/g, '').slice(0, 6) + Date.now().toString().slice(-3);
      A.subjects.push({ id, name: body.name, grades: body.grades ?? [] });
      log(u, 'settings', `Added subject ${body.name}`);
      return A.subjects;
    }],
    ['PUT', '/api/admin/subjects/:id', (p, body) => {
      const u = requireAdmin();
      const s = A.subjects.find((x) => x.id === p.id) ?? fail(404, 'Subject not found.', 'NOT_FOUND');
      Object.assign(s, body);
      log(u, 'settings', `Updated subject ${s.name}`);
      return A.subjects;
    }],
    ['POST', '/api/admin/staff/invite', (_p, body) => {
      const u = requireAdmin();
      const email = String(body?.email ?? '').toLowerCase();
      if (A.staff.some((s) => s.email === email)) fail(409, `${email} is already on your staff list.`, 'DUPLICATE_STAFF');
      const st = { id: `u-inv-${Date.now()}`, name: body.name, email, role: body.role as Role, status: 'invited' as const, assignments: body.assignments ?? [] };
      A.staff.push(st);
      log(u, 'settings', `Invited ${st.name} as ${st.role === 'instructor' ? 'Teacher' : st.role === 'counsellor' ? 'Counsellor' : 'School admin'}`, 'Staff & roles');
      return st;
    }],
    ['PUT', '/api/admin/staff/:id', (p, body) => {
      const u = requireAdmin();
      const st = A.staff.find((s) => s.id === p.id) ?? fail(404, 'Staff member not found.', 'NOT_FOUND');
      if (st.id === u.id && body.role && body.role !== st.role) fail(409, "You can't change your own role.", 'SELF_ROLE');
      Object.assign(st, body);
      A.sheets.forEach((s) => {
        const t = A.teacherFor(s.classId, s.subjectId);
        s.teacherId = t?.id;
        s.teacherName = t?.name;
      });
      log(u, 'settings', `Updated ${st.name}`, 'Staff & roles');
      return st;
    }],
    ['GET', '/api/admin/invoices', () => (requireAdmin(), A.invoices)],
    ['POST', '/api/admin/data-requests', (_p, body) => {
      const u = requireAdmin();
      log(u, 'settings', body.type === 'deletion' ? 'Requested deletion of school data' : 'Requested a full data export');
      return { id: `dr-${Date.now()}`, type: body.type, status: 'received', eta: body.type === 'deletion' ? '30 days' : '24 hours' };
    }],
    ['GET', '/api/admin/mappings/:type', (p) => (requireStaff(), A.savedMappings[p.type] ?? null)],
    ['PUT', '/api/admin/mappings/:type', (p, body) => {
      requireStaff();
      A.savedMappings[p.type] = body;
      return body;
    }],

    // ---------------------------------------------------------------- Students
    ['POST', '/api/admin/students', (_p, body) => {
      const u = requireAdmin();
      const code = String(body.studentCode).padStart(4, '0');
      if (db.students.some((s) => s.studentCode === code)) fail(409, `Admission number ${code} is already used by another student.`, 'DUPLICATE_STUDENT');
      const s: Student = {
        studentId: `${INSTITUTION.code}${code}`, institutionId: INSTITUTION.id, institutionCode: INSTITUTION.code, institutionName: INSTITUTION.name,
        studentCode: code, admissionNo: code, name: body.name, class: body.class, section: body.section, dob: body.dob, gender: body.gender,
        stream: Number(body.class) >= 11 ? body.stream : undefined, guardianName: body.guardianName,
        registeredMobile: `+91 ••••• ••${String(body.registeredMobile ?? '').slice(-3)}`,
        guardianMobile: body.guardianMobile ? `+91 ••••• ••${String(body.guardianMobile).slice(-3)}` : undefined,
        guardianEmail: body.guardianEmail, preferredLanguage: body.preferredLanguage || 'English', profileStatus: 'not_started', profileCompletion: 0,
        interests: [], sessionCount: 0, createdAt: now(), consentStatus: 'not_sent', assessmentStatus: 'not_assigned', dataSource: 'manual',
      };
      db.students.push(s);
      log(u, 'students', 'Added a student manually', s.name);
      return { student: s, temporaryPassword: 'Raahi-' + code };
    }],
    ['PUT', '/api/admin/students/:id', (p, body) => {
      const u = requireAdmin();
      const s = findStudent(p.id);
      const patch = { ...body };
      ['registeredMobile', 'guardianMobile'].forEach((k) => {
        if (patch[k] && !String(patch[k]).includes('•')) patch[k] = `+91 ••••• ••${String(patch[k]).slice(-3)}`;
      });
      Object.assign(s, patch);
      log(u, 'students', 'Edited student details', s.name);
      return s;
    }],
    ['POST', '/api/admin/students/bulk', (_p, body) => {
      const u = requireAdmin();
      const ids: string[] = body.studentIds ?? [];
      const list = db.students.filter((s) => ids.includes(s.studentId));
      let done = 0;
      let skipped = 0;
      list.forEach((s) => {
        if (body.action === 'archive') {
          s.archived = true;
          done++;
        } else if (body.action === 'send_consent') {
          if (s.consentStatus === 'accepted') return void skipped++;
          s.consentStatus = 'sent';
          A.consentLog.set(s.studentId, { channel: body.channel ?? 'sms', sentAt: now(), reminders: 0 });
          done++;
        } else if (body.action === 'assign_assessment') {
          if (s.assessmentStatus !== 'not_assigned') return void skipped++;
          s.assessmentStatus = 'assigned';
          done++;
        } else if (body.action === 'promote') {
          if (s.class === '12') s.alumni = true;
          else s.class = String(Number(s.class) + 1);
          done++;
        }
      });
      const label = { archive: 'Archived', send_consent: 'Sent consent requests to', assign_assessment: 'Assigned an assessment to', promote: 'Promoted' }[body.action as string] ?? body.action;
      log(u, body.action === 'send_consent' ? 'consent' : 'students', `${label} ${done} students`);
      return { done, skipped };
    }],
    ['POST', '/api/admin/students/import', (_p, body) => {
      const u = requireAdmin();
      let added = 0;
      let updated = 0;
      let skipped = 0;
      (body.rows ?? []).forEach((r: Record<string, string>) => {
        const code = String(r.admissionNo).padStart(4, '0');
        const existing = db.students.find((s) => s.studentCode === code);
        const fields: Partial<Student> = {
          name: r.name, class: r.class, section: r.section?.toUpperCase(), dob: r.dob || undefined, gender: (r.gender?.toLowerCase() as Student['gender']) || undefined,
          guardianName: r.guardianName || undefined, guardianEmail: r.guardianEmail || undefined,
          guardianMobile: r.guardianMobile ? `+91 ••••• ••${r.guardianMobile.slice(-3)}` : undefined,
        };
        if (existing) {
          const changed = Object.entries(fields).some(([k, v]) => v && (existing as any)[k] !== v);
          if (!changed) return void skipped++;
          Object.entries(fields).forEach(([k, v]) => v && ((existing as any)[k] = v));
          existing.dataSource = existing.dataSource === 'synced' ? 'synced' : 'imported';
          updated++;
        } else {
          db.students.push({
            studentId: `${INSTITUTION.code}${code}`, institutionId: INSTITUTION.id, institutionCode: INSTITUTION.code, institutionName: INSTITUTION.name,
            studentCode: code, admissionNo: code, ...fields, name: r.name, class: r.class, section: r.section?.toUpperCase(),
            registeredMobile: fields.guardianMobile, preferredLanguage: 'English', profileStatus: 'not_started', profileCompletion: 0, interests: [],
            sessionCount: 0, createdAt: now(), consentStatus: 'not_sent', assessmentStatus: 'not_assigned', dataSource: 'imported',
          } as Student);
          added++;
        }
      });
      A.classes.forEach((c) => (c.studentCount = A.studentsIn(c.id).length));
      const summary = { added, updated, skipped: skipped + (body.skipped ?? 0), failed: body.failed ?? 0 };
      log(u, 'students', `Imported students from ${body.fileName ?? 'a file'} (${added} added, ${updated} updated, ${summary.skipped} skipped)`, 'Student upload');
      return summary;
    }],
    ['GET', '/api/admin/students/:id/results', (p) => {
      const u = requireStaff();
      const s = findStudent(p.id);
      if (!visibleStudents(u).includes(s)) fail(403, "You don't have permission to view this.", 'FORBIDDEN');
      return studentResults(p.id);
    }],
    ['GET', '/api/admin/students/:id/documents', (p) => (requireStaff(), A.documents.filter((d) => d.studentId === p.id))],
    ['GET', '/api/admin/students/:id/board-results', (p) => (requireStaff(), A.boardResults.filter((d) => d.studentId === p.id))],
    ['GET', '/api/admin/students/:id/notes', (p) => {
      requireNotTeacher();
      return A.counsellingNotes.filter((n) => n.studentId === p.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }],
    ['POST', '/api/admin/students/:id/notes', (p, body) => {
      const u = requireNotTeacher();
      if (!String(body?.text ?? '').trim()) fail(400, 'Write a note before saving.', 'VALIDATION_ERROR');
      const n = { id: `cn-${Date.now()}`, studentId: p.id, authorName: u.name, authorRole: u.role, text: body.text, createdAt: now(), followUp: body.followUpDue ? { due: body.followUpDue, done: false } : undefined };
      A.counsellingNotes.push(n);
      log(u, 'students', 'Added a counselling note', findStudent(p.id).name);
      return n;
    }],
    ['PUT', '/api/admin/notes/:id', (p, body) => {
      requireNotTeacher();
      const n = A.counsellingNotes.find((x) => x.id === p.id) ?? fail(404, 'Note not found.', 'NOT_FOUND');
      if (n.followUp && body.done != null) n.followUp.done = !!body.done;
      return n;
    }],
    ['GET', '/api/admin/students/:id/matches', (p) => (requireStaff(), careerMatches(findStudent(p.id)))],
    ['GET', '/api/admin/students/:id/activity', (p) => {
      requireStaff();
      const s = findStudent(p.id);
      return A.activity.filter((a) => a.target?.includes(s.name)).slice(0, 20);
    }],
    ['GET', '/api/admin/students/:id/assessments', (p) => {
      requireStaff();
      const s = findStudent(p.id);
      return assessmentCounts()
        .filter((a) => a.audience.grades.includes(s.class))
        .map((a, i) => ({ assessmentId: a.id, name: a.name, status: i === 0 ? s.assessmentStatus : i === 1 && s.assessmentStatus === 'completed' ? 'in_progress' : 'assigned', dueDate: a.dueDate, topInterests: s.interests?.slice(0, 3), cluster: A.clusterFor(s) }));
    }],

    // ---------------------------------------------------------------- Exams & grading
    ['POST', '/api/admin/exams', (_p, body) => {
      const u = requireAdmin();
      const e = { ...body, id: `ex-${Date.now()}`, source: 'manual' };
      A.exams.push(e);
      for (const c of A.classes.filter((x) => e.grades.includes(x.grade)))
        for (const sub of A.subjectsForClass(c.id)) {
          const t = A.teacherFor(c.id, sub.id);
          A.sheets.push({ id: `${e.id}~${c.id}~${sub.id}`, examId: e.id, examName: e.name, classId: c.id, subjectId: sub.id, subjectName: sub.name, teacherId: t?.id, teacherName: t?.name, status: 'not_started', entered: 0, total: A.studentsIn(c.id).length, source: 'manual' });
        }
      log(u, 'marks', `Created exam ${e.name}`);
      return e;
    }],
    ['PUT', '/api/admin/exams/:id', (p, body) => {
      const u = requireAdmin();
      const e = A.exams.find((x) => x.id === p.id) ?? fail(404, 'Exam not found.', 'NOT_FOUND');
      if (A.sheets.some((s) => s.examId === e.id && s.status === 'locked') && body.maxMarks && body.maxMarks !== e.maxMarks)
        fail(409, 'Marks for this exam are locked, so the maximum marks cannot change.', 'EXAM_LOCKED');
      Object.assign(e, body);
      A.sheets.filter((s) => s.examId === e.id).forEach((s) => (s.examName = e.name));
      log(u, 'marks', `Updated exam ${e.name}`);
      return e;
    }],
    ['DELETE', '/api/admin/exams/:id', (p) => {
      const u = requireAdmin();
      const e = A.exams.find((x) => x.id === p.id) ?? fail(404, 'Exam not found.', 'NOT_FOUND');
      if (A.sheets.some((s) => s.examId === e.id && s.entered > 0)) fail(409, `${e.name} already has marks entered, so it can't be deleted.`, 'EXAM_HAS_MARKS');
      A.exams.splice(A.exams.indexOf(e), 1);
      for (let i = A.sheets.length - 1; i >= 0; i--) if (A.sheets[i].examId === e.id) A.sheets.splice(i, 1);
      log(u, 'marks', `Deleted exam ${e.name}`);
      return null;
    }],
    ['GET', '/api/admin/grading', () => (requireStaff(), { scale: A.admin.scale, presets: A.gradingPresets })],
    ['PUT', '/api/admin/grading', (_p, body) => {
      const u = requireAdmin();
      A.admin.scale = body;
      log(u, 'marks', `Updated grading scale (${body.name})`);
      return body;
    }],

    // ---------------------------------------------------------------- Marks sheets
    ['GET', '/api/admin/marks/sheets', (p) => {
      const u = requireStaff();
      return A.sheets.filter((s) => (!p.examId || s.examId === p.examId) && (!isTeacher(u) || s.teacherId === u.id));
    }],
    ['GET', '/api/admin/marks/sheets/:sheetId', (p) => {
      const u = requireStaff();
      const sheet = findSheet(p.sheetId);
      if (isTeacher(u) && sheet.teacherId !== u.id) fail(403, 'This class and subject is not assigned to you.', 'FORBIDDEN');
      const exam = A.exams.find((e) => e.id === sheet.examId)!;
      const roster = A.studentsIn(sheet.classId);
      return {
        sheet,
        exam,
        scale: A.admin.scale,
        students: roster.map((s) => ({ studentId: s.studentId, name: s.name, studentCode: s.studentCode, institutionCode: s.institutionCode })),
        entries: roster.map((s) => {
          const e = A.marks.get(A.markKey(sheet.examId, sheet.subjectId, s.studentId));
          return decorate(e ?? { studentId: s.studentId, components: Object.fromEntries(exam.components.map((c) => [c.id, null])), code: null, source: 'manual' }, exam.maxMarks);
        }),
      };
    }],
    ['PUT', '/api/admin/marks/sheets/:sheetId', (p, body) => {
      const u = requireStaff();
      const sheet = findSheet(p.sheetId);
      if (!canEditSheet(u, sheet)) fail(403, 'This class and subject is not assigned to you.', 'FORBIDDEN');
      const exam = A.exams.find((e) => e.id === sheet.examId)!;
      if (sheet.status === 'locked') {
        if (!isAdmin(u)) fail(409, 'These marks are locked. Ask your school admin to make a change.', 'SHEET_LOCKED');
        if (!String(body?.reason ?? '').trim()) fail(400, 'Give a reason for changing locked marks.', 'REASON_REQUIRED');
      } else if (['submitted', 'approved'].includes(sheet.status) && !isAdmin(u)) {
        fail(409, 'These marks were submitted for review. Ask your school admin to send them back if you need to change them.', 'SHEET_SUBMITTED');
      }
      const errors: string[] = [];
      (body.entries ?? []).forEach((en: MarkEntry) => {
        const st = db.students.find((s) => s.studentId === en.studentId);
        exam.components.forEach((c) => {
          const v = en.components?.[c.id];
          if (v != null && (v < 0 || v > c.max)) errors.push(`${st?.name ?? en.studentId}: ${sheet.subjectName} ${c.label} marks ${v} are above the maximum of ${c.max}.`);
        });
      });
      if (errors.length) fail(400, errors[0], 'MARKS_OUT_OF_RANGE');
      (body.entries ?? []).forEach((en: MarkEntry) => {
        const k = A.markKey(sheet.examId, sheet.subjectId, en.studentId);
        const prev = A.marks.get(k);
        A.marks.set(k, { studentId: en.studentId, components: en.components, code: en.code ?? null, source: 'manual', updatedAt: now(), updatedBy: u.name });
        if (sheet.status === 'locked') {
          const st = db.students.find((s) => s.studentId === en.studentId);
          log(u, 'marks', `Edited locked mark ${entryTotal(prev) ?? '—'} → ${entryTotal(A.marks.get(k)) ?? en.code ?? '—'}`, `${sheet.examName} · ${sheet.classId} ${sheet.subjectName} · ${st?.name}`, body.reason);
        }
      });
      refreshSheet(sheet);
      if (sheet.status === 'not_started' && sheet.entered) sheet.status = 'in_progress';
      sheet.updatedAt = now();
      return { sheet, savedAt: sheet.updatedAt };
    }],
    ['POST', '/api/admin/marks/sheets/:sheetId/:action', (p, body) => {
      const u = requireStaff();
      const sheet = findSheet(p.sheetId);
      const label = `${sheet.classId} ${sheet.subjectName} · ${sheet.examName}`;
      if (p.action === 'submit') {
        if (!canEditSheet(u, sheet)) fail(403, 'This class and subject is not assigned to you.', 'FORBIDDEN');
        refreshSheet(sheet);
        if (sheet.entered < sheet.total) fail(409, `${sheet.total - sheet.entered} students still have no marks. Enter marks or mark them absent, exempt or medical.`, 'SHEET_INCOMPLETE');
        sheet.status = 'submitted';
        sheet.submittedAt = now();
        log(u, 'marks', 'Submitted marks for review', label);
      } else {
        requireAdmin();
        if (p.action === 'approve') sheet.status = 'approved';
        else if (p.action === 'lock') {
          sheet.status = 'locked';
          sheet.lockedAt = now();
        } else if (p.action === 'return') {
          if (!String(body?.reason ?? '').trim()) fail(400, 'Tell the teacher what to fix.', 'REASON_REQUIRED');
          sheet.status = 'in_progress';
        } else fail(404, 'Not found.', 'NOT_FOUND');
        log(u, 'marks', { approve: 'Approved marks', lock: 'Locked marks', return: 'Sent marks back to teacher' }[p.action]!, label, body?.reason);
      }
      return sheet;
    }],
    ['POST', '/api/admin/marks/bulk', (_p, body) => {
      const u = requireAdmin();
      let done = 0;
      let skipped = 0;
      A.sheets.filter((s) => body.sheetIds.includes(s.id)).forEach((s) => {
        if (body.action === 'approve' && s.status === 'submitted') {
          s.status = 'approved';
          done++;
        } else if (body.action === 'lock' && s.status === 'approved') {
          s.status = 'locked';
          s.lockedAt = now();
          done++;
        } else skipped++;
      });
      log(u, 'marks', `${body.action === 'approve' ? 'Approved' : 'Locked'} ${done} marks sheets`);
      return { done, skipped };
    }],
    ['POST', '/api/admin/marks/import', (_p, body) => {
      const u = requireStaff();
      const exam = A.exams.find((e) => e.id === body.examId) ?? fail(404, 'Exam not found.', 'NOT_FOUND');
      let added = 0;
      let updated = 0;
      let skipped = 0;
      (body.rows ?? []).forEach((r: { studentId: string; subjectId: string; components: Record<string, number | null>; code?: string }) => {
        const sheet = A.sheets.find((s) => s.examId === exam.id && s.subjectId === r.subjectId && s.classId === A.classOf(findStudent(r.studentId)));
        if (!sheet || sheet.status === 'locked' || (isTeacher(u) && sheet.teacherId !== u.id)) return void skipped++;
        const k = A.markKey(exam.id, r.subjectId, r.studentId);
        if (A.marks.has(k) && entryTotal(A.marks.get(k)) != null) updated++;
        else added++;
        A.marks.set(k, { studentId: r.studentId, components: r.components, code: (r.code as MarkEntry['code']) || null, source: 'imported', updatedAt: now(), updatedBy: u.name });
        refreshSheet(sheet);
        if (sheet.status === 'not_started') sheet.status = 'in_progress';
      });
      log(u, 'marks', `Imported marks from ${body.fileName ?? 'Excel'} (${added} added, ${updated} updated)`, exam.name);
      return { added, updated, skipped, failed: body.failed ?? 0 };
    }],

    // ---------------------------------------------------------------- Report card import / generation / publish / board
    ['GET', '/api/admin/report-card-imports', () => (requireAdmin(), A.reportCardImports)],
    ['POST', '/api/admin/report-card-imports', (_p, body) => {
      const u = requireAdmin();
      const created = (body.files ?? []).map((f: { name: string }, i: number) => {
        const s = matchFile(f.name);
        const subs = s ? A.subjectsForClass(A.classOf(s)) : A.subjectsForClass('9-A');
        const exam = A.exams.find((e) => e.id === body.examId) ?? A.exams[1];
        return {
          id: `rci-${Date.now()}-${i}`, fileName: f.name, studentId: s?.studentId, studentName: s?.name, matchedBy: s ? 'filename' : undefined,
          examId: exam.id, status: s ? 'needs_review' : 'unmatched', uploadedAt: now(),
          fields: subs.map((sub, k) => ({ subject: sub.name, marks: Math.round(exam.maxMarks * (0.5 + ((i + k) % 5) * 0.09)), max: exam.maxMarks, confidence: (i + k) % 4 === 1 ? 0.68 : 0.95 })),
        };
      });
      A.reportCardImports.unshift(...created);
      created.forEach((c: (typeof A.reportCardImports)[number]) =>
        A.documents.unshift({ id: `doc-${c.id}`, studentId: c.studentId, studentName: c.studentName, fileName: c.fileName, type: 'report_card', year: '2026-27', sizeKb: 320, mime: 'application/pdf', uploadedAt: now(), uploadedBy: u.name, source: 'imported', matched: !!c.studentId }),
      );
      log(u, 'documents', `Uploaded ${created.length} report cards for reading`);
      return created;
    }],
    ['PUT', '/api/admin/report-card-imports/:id', (p, body) => {
      const u = requireAdmin();
      const r = A.reportCardImports.find((x) => x.id === p.id) ?? fail(404, 'Not found.', 'NOT_FOUND');
      if (body.studentId) {
        const s = findStudent(body.studentId);
        Object.assign(r, { studentId: s.studentId, studentName: s.name, matchedBy: 'manual', status: 'needs_review' });
        const d = A.documents.find((x) => x.fileName === r.fileName);
        if (d) Object.assign(d, { studentId: s.studentId, studentName: s.name, matched: true });
      }
      if (body.fields) r.fields = body.fields.map((f: (typeof r.fields)[number]) => ({ ...f, confidence: 1 }));
      if (body.approve) {
        if (!r.studentId) fail(409, 'Match this report card to a student first.', 'UNMATCHED');
        if (r.fields.some((f) => f.marks == null)) fail(400, 'Fill in every subject before approving (use 0 if the report card shows 0).', 'MISSING_VALUES');
        if (r.fields.some((f) => (f.marks ?? 0) > f.max)) fail(400, `${r.fields.find((f) => (f.marks ?? 0) > f.max)!.subject} marks are above the maximum of ${r.fields[0].max}.`, 'MARKS_OUT_OF_RANGE');
        r.status = 'approved';
        const exam = A.exams.find((e) => e.id === r.examId)!;
        r.fields.forEach((f) => {
          const sub = A.subjects.find((s) => s.name === f.subject);
          if (!sub) return;
          const comps: Record<string, number | null> = {};
          let left = f.marks ?? 0;
          exam.components.forEach((c, i) => {
            const v = i === exam.components.length - 1 ? left : Math.round(((f.marks ?? 0) * c.max) / exam.maxMarks);
            comps[c.id] = v;
            left -= v;
          });
          A.marks.set(A.markKey(exam.id, sub.id, r.studentId!), { studentId: r.studentId!, components: comps, source: 'imported', updatedAt: now(), updatedBy: u.name });
        });
        log(u, 'marks', 'Approved marks read from a report card', `${r.studentName} · ${exam.name}`);
      }
      return r;
    }],
    ['GET', '/api/admin/board-results', () => (requireNotTeacher(), A.boardResults)],
    ['POST', '/api/admin/board-results', (_p, body) => {
      const u = requireAdmin();
      const s = findStudent(body.studentId);
      if (body.percentage < 0 || body.percentage > 100) fail(400, 'Percentage must be between 0 and 100.', 'VALIDATION_ERROR');
      const r = { id: `br-${Date.now()}`, studentId: s.studentId, studentName: s.name, board: body.board, year: body.year, rollNo: body.rollNo, percentage: Number(body.percentage), fileName: body.fileName ?? 'marksheet.pdf', uploadedAt: now(), source: 'manual' as const };
      A.boardResults.unshift(r);
      log(u, 'marks', `Added ${body.board} ${body.year} board marksheet`, s.name);
      return r;
    }],
    ['GET', '/api/admin/report-card/:studentId', (p) => {
      requireNotTeacher();
      const s = findStudent(p.studentId);
      const results = studentResults(s.studentId);
      const exam = results.find((r) => r.examId === (p.examId || A.CURRENT_EXAM)) ?? results[results.length - 1];
      return {
        student: s,
        school: A.profile,
        exam,
        attendance: A.attendance.get(s.studentId) ?? 92,
        classSize: A.studentsIn(A.classOf(s)).length,
        remarks: exam?.percentage && exam.percentage >= 80 ? 'Consistent effort and curiosity. Keep it up.' : 'Steady progress. Regular revision will help.',
      };
    }],
    ['GET', '/api/admin/publish', (p) => {
      requireAdmin();
      const list = db.students.filter((s) => !s.archived && (!p.classId || A.classOf(s) === p.classId));
      return list.map((s): PublishStatus => {
        const pub = A.published.get(s.studentId);
        return {
          studentId: s.studentId, studentName: s.name, classId: A.classOf(s), consent: s.consentStatus ?? 'not_sent',
          status: s.consentStatus !== 'accepted' ? 'blocked_no_consent' : pub ? (pub.viewed ? 'viewed' : 'published') : 'not_published',
          channel: pub?.channel, publishedAt: pub?.at,
        };
      });
    }],
    ['POST', '/api/admin/publish', (_p, body) => {
      const u = requireAdmin();
      let done = 0;
      let blocked = 0;
      (body.studentIds ?? []).forEach((id: string) => {
        const s = db.students.find((x) => x.studentId === id);
        if (!s || s.consentStatus !== 'accepted') return void blocked++;
        A.published.set(id, { channel: body.channel, at: now(), viewed: false });
        done++;
      });
      log(u, 'marks', `Published ${done} report cards to parents by ${body.channel === 'link' ? 'secure link' : body.channel}`, body.examName);
      return { done, blocked };
    }],
    ['GET', '/api/admin/analytics', (p): ClassAnalytics => {
      requireStaff();
      const classId = p.classId || '10-A';
      const examId = p.examId || A.CURRENT_EXAM;
      const exam = A.exams.find((e) => e.id === examId)!;
      const prevExam = A.exams.find((e) => e.id === 'ex-ut1-2627')!;
      const roster = A.studentsIn(classId);
      const subs = A.subjectsForClass(classId);
      const avg = (eid: string, sid: string, max: number) => {
        const v = roster.map((s) => entryTotal(A.marks.get(A.markKey(eid, sid, s.studentId)))).filter((x): x is number => x != null);
        return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length / max) * 1000) / 10 : 0;
      };
      return {
        classId,
        examId,
        subjectAverages: subs.map((sub) => {
          const vals = roster.map((s) => entryTotal(A.marks.get(A.markKey(examId, sub.id, s.studentId)))).filter((x): x is number => x != null);
          return { subject: sub.name, average: avg(examId, sub.id, exam.maxMarks), previous: examId === prevExam.id ? undefined : avg(prevExam.id, sub.id, prevExam.maxMarks), passRate: pct(vals.filter((v) => v >= exam.passMarks).length, vals.length) };
        }),
        topPerformers: classPercentages(classId, examId).slice(0, 5),
        belowPass: roster.flatMap((s) =>
          subs.flatMap((sub) => {
            const t = entryTotal(A.marks.get(A.markKey(examId, sub.id, s.studentId)));
            return t != null && t < exam.passMarks ? [{ studentId: s.studentId, name: s.name, subject: sub.name, marks: t, passMarks: exam.passMarks }] : [];
          }),
        ),
      };
    }],

    // ---------------------------------------------------------------- Integrations
    ['GET', '/api/admin/integrations', () => (requireAdmin(), { providers: A.providers, connection: A.integration.connection })],
    ['POST', '/api/admin/integrations/test', (_p, body) => {
      requireAdmin();
      const p = A.providers.find((x) => x.id === body.providerId) ?? fail(404, 'Unknown system.', 'NOT_FOUND');
      if (p.auth === 'api_key' && (!body.apiUrl || !body.apiKey)) fail(400, 'Enter the API address and key from your school system.', 'VALIDATION_ERROR');
      if (p.auth === 'api_key' && String(body.apiKey).length < 8) {
        return { ok: false, checks: [{ label: 'Reach the school system', ok: true }, { label: 'Key accepted', ok: false, detail: 'The school system rejected this key. Copy it again from your ERP settings page.' }], remoteClasses: [], remoteFields: [] };
      }
      return {
        ok: true,
        checks: [
          { label: 'Reach the school system', ok: true },
          { label: p.auth === 'file' ? 'Found yesterday’s export file' : 'Access approved', ok: true },
          { label: 'Read-only access confirmed', ok: true, detail: 'Raahi cannot change anything in your school system.' },
          { label: `Found ${db.students.length} students in ${A.classes.length} classes`, ok: true },
        ],
        remoteClasses: [...A.classes.map((c) => remoteClassFor(c.id)), 'XI-E'],
        remoteFields: ['adm_no', 'full_name', 'cls', 'sec', 'dob', 'gender', 'guardian_name', 'guardian_phone', 'guardian_email', 'house'],
      };
    }],
    ['POST', '/api/admin/integrations/preview', (_p, body) => {
      requireAdmin();
      const mapped = Object.values(body.classMap ?? {}).filter(Boolean).length;
      return {
        students: { add: 3, update: 12, unchanged: db.students.length - 15 },
        classes: mapped,
        teachers: A.staff.filter((s) => s.role === 'instructor').length,
        marks: body.entities?.includes('marks') ? 1840 : 0,
        sample: db.students.slice(0, 5).map((s, i) => ({ name: s.name, remoteClass: remoteClassFor(A.classOf(s)), mappedClass: body.classMap?.[remoteClassFor(A.classOf(s))] ?? '—', action: i < 1 ? 'add' : 'update' })),
      };
    }],
    ['POST', '/api/admin/integrations/connect', (_p, body) => {
      const u = requireAdmin();
      const p = A.providers.find((x) => x.id === body.providerId) ?? fail(404, 'Unknown system.', 'NOT_FOUND');
      A.integration.connection = {
        id: `conn-${Date.now()}`, providerId: p.id, providerName: p.name, displayName: body.displayName || p.name, status: 'connected',
        connectedAt: now(), connectedBy: u.name, entities: body.entities, direction: 'read_only', frequency: body.frequency,
        lastSyncAt: now(), lastSyncStatus: 'ok', nextSyncAt: undefined, classMap: body.classMap ?? {}, fieldMap: body.fieldMap ?? {}, handlesPromotion: false,
      };
      A.syncRuns.unshift({ id: `run-${Date.now()}`, startedAt: now(), finishedAt: now(), trigger: 'manual', added: 3, updated: 12, skipped: 0, failed: 0, conflicts: 0, errors: [] });
      log(u, 'integrations', `Connected ${A.integration.connection.displayName} (read-only)`);
      return A.integration.connection;
    }],
    ['PUT', '/api/admin/integrations/settings', (_p, body) => {
      const u = requireAdmin();
      const c = A.integration.connection ?? fail(404, 'No school system is connected.', 'NOT_CONNECTED');
      Object.assign(c, body);
      log(u, 'integrations', 'Changed sync settings');
      return c;
    }],
    ['POST', '/api/admin/integrations/sync', () => {
      const u = requireAdmin();
      const c = A.integration.connection ?? fail(404, 'No school system is connected.', 'NOT_CONNECTED');
      const run: SyncRun = { id: `run-${Date.now()}`, startedAt: now(), finishedAt: now(), trigger: 'manual', added: 0, updated: 4, skipped: 1, failed: 0, conflicts: 0, errors: [] };
      A.syncRuns.unshift(run);
      c.lastSyncAt = now();
      c.lastSyncStatus = 'ok';
      log({ name: c.displayName, role: 'system' }, 'sync', `Manual sync finished: ${run.updated} updated, ${run.skipped} skipped`, `Started by ${u.name}`);
      return run;
    }],
    ['DELETE', '/api/admin/integrations', () => {
      const u = requireAdmin();
      const c = A.integration.connection ?? fail(404, 'No school system is connected.', 'NOT_CONNECTED');
      log(u, 'integrations', `Disconnected ${c.displayName} and revoked access`);
      A.integration.connection = null;
      return null;
    }],
    ['GET', '/api/admin/integrations/runs', () => (requireAdmin(), A.syncRuns)],
    ['GET', '/api/admin/integrations/conflicts', () => (requireAdmin(), A.conflicts)],
    ['POST', '/api/admin/integrations/conflicts/resolve', (_p, body) => {
      const u = requireAdmin();
      if (body.choice === 'custom' && !String(body.value ?? '').trim()) fail(400, 'Type the correct value.', 'VALIDATION_ERROR');
      let done = 0;
      A.conflicts.filter((c) => body.ids.includes(c.id) && c.status === 'open').forEach((c) => {
        const value = body.choice === 'raahi' ? c.raahiValue : body.choice === 'school' ? c.schoolValue : String(body.value);
        if (c.type === 'marks' && c.examId && c.subjectId) {
          const n = Number(value);
          if (Number.isNaN(n) || n < 0 || n > 80) fail(400, `${c.studentName}: ${value} is not a valid Theory mark (0–80).`, 'MARKS_OUT_OF_RANGE');
          const k = A.markKey(c.examId, c.subjectId, c.studentId);
          const e = A.marks.get(k);
          if (e) A.marks.set(k, { ...e, components: { ...e.components, th: n }, source: body.choice === 'school' ? 'synced' : e.source, updatedAt: now(), updatedBy: u.name });
        } else {
          const s = db.students.find((x) => x.studentId === c.studentId);
          if (s) (s as any)[c.field] = value;
        }
        c.status = 'resolved';
        c.resolution = { choice: body.choice, value, note: body.note, by: u.name, at: now() };
        done++;
      });
      const what = body.choice === 'raahi' ? "Kept Raahi's value" : body.choice === 'school' ? "Took the school system's value" : 'Entered a corrected value';
      log(u, 'integrations', `${what} for ${done} conflict${done === 1 ? '' : 's'}`, undefined, body.note);
      return { done };
    }],

    // ---------------------------------------------------------------- Documents
    ['GET', '/api/admin/documents', () => {
      const u = requireStaff();
      const ids = new Set(visibleStudents(u).map((s) => s.studentId));
      return A.documents.filter((d) => isAdmin(u) || (d.studentId && ids.has(d.studentId)));
    }],
    ['POST', '/api/admin/documents/upload', (_p, body) => {
      const u = requireAdmin();
      const created = (body.files ?? []).map((f: { name: string; sizeKb: number; mime: string }, i: number) => {
        const s = matchFile(f.name);
        return { id: `doc-${Date.now()}-${i}`, studentId: s?.studentId, studentName: s?.name, fileName: f.name, type: body.type ?? 'other', year: body.year ?? '2026-27', sizeKb: f.sizeKb, mime: f.mime, uploadedAt: now(), uploadedBy: u.name, source: 'imported', matched: !!s };
      });
      A.documents.unshift(...created);
      const matched = created.filter((d: { matched: boolean }) => d.matched).length;
      log(u, 'documents', `Uploaded ${created.length} files; ${matched} matched, ${created.length - matched} need matching`);
      return { matched, unmatched: created.length - matched, documents: created };
    }],
    ['PUT', '/api/admin/documents/:id', (p, body) => {
      const u = requireAdmin();
      const d = A.documents.find((x) => x.id === p.id) ?? fail(404, 'Document not found.', 'NOT_FOUND');
      if (body.studentId) {
        const s = findStudent(body.studentId);
        Object.assign(d, { studentId: s.studentId, studentName: s.name, matched: true });
        log(u, 'documents', `Matched ${d.fileName}`, s.name);
      }
      if (body.type) d.type = body.type;
      if (body.year) d.year = body.year;
      return d;
    }],
    ['DELETE', '/api/admin/documents/:id', (p) => {
      const u = requireAdmin();
      const i = A.documents.findIndex((x) => x.id === p.id);
      if (i < 0) fail(404, 'Document not found.', 'NOT_FOUND');
      log(u, 'documents', `Deleted ${A.documents[i].fileName}`, A.documents[i].studentName);
      A.documents.splice(i, 1);
      return null;
    }],

    // ---------------------------------------------------------------- Consent
    ['GET', '/api/admin/consent', () => (requireNotTeacher(), consentRecords(db.students.filter((s) => !s.archived)))],
    ['POST', '/api/admin/consent/send', (_p, body) => {
      const u = requireAdmin();
      let sent = 0;
      let skipped = 0;
      db.students.filter((s) => body.studentIds.includes(s.studentId)).forEach((s) => {
        if (s.consentStatus === 'accepted') return void skipped++;
        const prev = A.consentLog.get(s.studentId);
        A.consentLog.set(s.studentId, { channel: body.channel, sentAt: now(), reminders: s.consentStatus === 'sent' ? (prev?.reminders ?? 0) + 1 : 0 });
        if (s.consentStatus !== 'declined') s.consentStatus = 'sent';
        else s.consentStatus = 'sent';
        sent++;
      });
      log(u, 'consent', `Sent consent requests by ${body.channel === 'whatsapp' ? 'WhatsApp' : body.channel.toUpperCase()} to ${sent} guardians`);
      return { sent, skipped };
    }],

    // ---------------------------------------------------------------- Assessments
    ['GET', '/api/admin/assessments', () => (requireStaff(), assessmentCounts())],
    ['POST', '/api/admin/assessments/:id/assign', (p, body) => {
      const u = requireNotTeacher();
      const a = A.assessments.find((x) => x.id === p.id) ?? fail(404, 'Assessment not found.', 'NOT_FOUND');
      const target = db.students.filter((s) => !s.archived && (body.studentIds?.length ? body.studentIds.includes(s.studentId) : body.grades.includes(s.class) && body.sections.includes(s.section ?? '')));
      let n = 0;
      target.forEach((s) => {
        if (s.assessmentStatus === 'not_assigned') {
          s.assessmentStatus = 'assigned';
          n++;
        }
      });
      if (body.dueDate) a.dueDate = body.dueDate;
      log(u, 'students', `Assigned ${a.name} to ${n} students`);
      return { assigned: n, alreadyAssigned: target.length - n };
    }],
    ['POST', '/api/admin/assessments/:id/remind', (p) => {
      const u = requireNotTeacher();
      const a = A.assessments.find((x) => x.id === p.id) ?? fail(404, 'Assessment not found.', 'NOT_FOUND');
      const n = db.students.filter((s) => a.audience.grades.includes(s.class) && ['assigned', 'in_progress'].includes(s.assessmentStatus ?? '')).length;
      log(u, 'students', `Sent ${a.name} reminders to ${n} students`);
      return { reminded: n };
    }],
    ['GET', '/api/admin/assessments/:id/results', (p) => {
      const u = requireStaff();
      const a = A.assessments.find((x) => x.id === p.id) ?? fail(404, 'Assessment not found.', 'NOT_FOUND');
      return visibleStudents(u)
        .filter((s) => a.audience.grades.includes(s.class) && !s.archived)
        .map((s) => ({ studentId: s.studentId, name: s.name, classId: A.classOf(s), status: s.assessmentStatus, completedAt: s.assessmentStatus === 'completed' ? '2026-12-02T10:00:00.000Z' : undefined, topInterests: s.assessmentStatus === 'completed' ? s.interests?.slice(0, 3) : undefined, cluster: s.assessmentStatus === 'completed' ? A.clusterFor(s) : undefined }));
    }],

    // ---------------------------------------------------------------- Counselling
    ['GET', '/api/admin/bookings', () => (requireNotTeacher(), [...A.bookings].sort((a, b) => a.at.localeCompare(b.at)))],
    ['POST', '/api/admin/bookings', (_p, body) => {
      const u = requireNotTeacher();
      const s = findStudent(body.studentId);
      if (!body.at || new Date(body.at).getTime() < Date.now() - 60_000) fail(400, 'Choose a date and time in the future.', 'VALIDATION_ERROR');
      const b = { id: `bk-${Date.now()}`, studentId: s.studentId, studentName: s.name, classId: A.classOf(s), at: body.at, mode: body.mode, withName: body.mode === 'voice_ai' ? 'CareerSaathi voice AI' : u.name, purpose: body.purpose || 'Follow-up', status: 'scheduled' as const };
      A.bookings.push(b);
      log(u, 'students', 'Booked a counselling follow-up', s.name);
      return b;
    }],
    ['PUT', '/api/admin/bookings/:id', (p, body) => {
      requireNotTeacher();
      const b = A.bookings.find((x) => x.id === p.id) ?? fail(404, 'Booking not found.', 'NOT_FOUND');
      Object.assign(b, body);
      return b;
    }],
    ['GET', '/api/admin/followups', () => {
      requireNotTeacher();
      return A.counsellingNotes.filter((n) => n.followUp).map((n) => ({ ...n, studentName: db.students.find((s) => s.studentId === n.studentId)?.name }));
    }],

    // ---------------------------------------------------------------- Reports, comms, activity
    ['POST', '/api/admin/reports/preview', (_p, body): ReportPreview => {
      const u = requireStaff();
      const f = body.filters ?? {};
      const list = visibleStudents(u).filter((s) => !s.archived && (!f.grade || s.class === f.grade) && (!f.section || s.section === f.section));
      switch (body.type) {
        case 'class_marks': {
          const classId = `${f.grade || '10'}-${f.section || 'A'}`;
          const subs = A.subjectsForClass(classId);
          const exam = A.exams.find((e) => e.id === (f.examId || A.CURRENT_EXAM))!;
          return {
            title: `${classId} · ${exam.name} marks`,
            columns: ['Student', 'ID', ...subs.map((s) => s.name), 'Percentage'],
            rows: A.studentsIn(classId).map((s) => {
              const vals = subs.map((sub) => {
                const e = A.marks.get(A.markKey(exam.id, sub.id, s.studentId));
                return e?.code ?? entryTotal(e) ?? '—';
              });
              const nums = vals.filter((v): v is number => typeof v === 'number');
              return [s.name, s.studentId, ...vals, nums.length ? `${Math.round((nums.reduce((a, b) => a + b, 0) / (nums.length * exam.maxMarks)) * 100)}%` : '—'];
            }),
          };
        }
        case 'consent':
          return { title: 'Consent status', columns: ['Student', 'Class', 'Guardian', 'Status', 'Sent', 'Channel'], rows: consentRecords(list).map((c) => [c.studentName, c.classId, c.guardianName, c.status.replace('_', ' '), c.sentAt?.slice(0, 10) ?? '—', c.channel ?? '—']) };
        case 'assessment':
          return { title: 'Assessment completion', columns: ['Student', 'Class', 'Status', 'Top interests'], rows: list.map((s) => [s.name, A.classOf(s), (s.assessmentStatus ?? '').replace('_', ' '), s.interests?.slice(0, 3).join(', ') || '—']) };
        case 'career_interest':
          return { title: 'Career interest by student', columns: ['Student', 'Class', 'Leading cluster (AI suggestion)', 'Interests'], rows: list.map((s) => [s.name, A.classOf(s), A.clusterFor(s) ?? '—', s.interests?.join(', ') || '—']) };
        default:
          return { title: 'Student list', columns: ['Student', 'ID', 'Class', 'Guardian', 'Guardian phone', 'Source'], rows: list.map((s) => [s.name, s.studentId, A.classOf(s), s.guardianName ?? '—', s.guardianMobile ?? '—', s.dataSource ?? '—']) };
      }
    }],
    ['GET', '/api/admin/announcements', () => (requireStaff(), A.announcements)],
    ['POST', '/api/admin/announcements', (_p, body) => {
      const u = requireNotTeacher();
      if (!String(body.title ?? '').trim() || !String(body.body ?? '').trim()) fail(400, 'Add a title and a message.', 'VALIDATION_ERROR');
      const recipients = db.students.filter((s) => body.audience.grades.includes(s.class) && body.audience.sections.includes(s.section ?? '') && !s.archived).length;
      const a = { id: `an-${Date.now()}`, ...body, sentAt: now(), sentBy: u.name, recipients };
      A.announcements.unshift(a);
      log(u, 'settings', `Sent announcement "${a.title}" to ${recipients} students' families`);
      return a;
    }],
    ['GET', '/api/admin/templates', () => (requireStaff(), A.templates)],
    ['POST', '/api/admin/templates', (_p, body) => {
      requireNotTeacher();
      const t = { id: `tp-${Date.now()}`, ...body };
      A.templates.push(t);
      return t;
    }],
    ['PUT', '/api/admin/templates/:id', (p, body) => {
      requireNotTeacher();
      const t = A.templates.find((x) => x.id === p.id) ?? fail(404, 'Template not found.', 'NOT_FOUND');
      Object.assign(t, body);
      return t;
    }],
    ['GET', '/api/admin/activity', () => (requireAdmin(), A.activity)],

    // ---------------------------------------------------------------- Promotion
    ['GET', '/api/admin/promotion/preview', () => {
      requireAdmin();
      const active = db.students.filter((s) => !s.archived && !s.alumni);
      const held = active.filter((s) => {
        const r = studentResults(s.studentId).find((x) => x.examId === 'ex-fn-2526');
        return (r?.subjects.filter((x) => x.marks != null && x.marks < 33).length ?? 0) >= 2;
      }).slice(0, 3);
      return {
        handledBySync: !!A.integration.connection?.handlesPromotion,
        moves: A.GRADES.map((g) => ({ from: `Grade ${g}`, to: g === '12' ? 'Alumni' : `Grade ${Number(g) + 1}`, count: active.filter((s) => s.class === g && !held.includes(s)).length })),
        held: held.map((s) => ({ studentId: s.studentId, name: s.name, classId: A.classOf(s), reason: 'Below pass mark in 2 or more subjects last year. Check before promoting.' })),
      };
    }],
    ['POST', '/api/admin/promotion/confirm', (_p, body) => {
      const u = requireAdmin();
      if (A.integration.connection?.handlesPromotion) fail(409, 'Your school system handles promotion. It will flow in with the next sync.', 'HANDLED_BY_SYNC');
      if (body.confirmText !== 'PROMOTE') fail(400, 'Type PROMOTE to confirm.', 'VALIDATION_ERROR');
      const skip = new Set<string>(body.holdIds ?? []);
      let promoted = 0;
      let alumni = 0;
      db.students.filter((s) => !s.archived && !s.alumni && !skip.has(s.studentId)).forEach((s) => {
        if (s.class === '12') {
          s.alumni = true;
          alumni++;
        } else {
          s.class = String(Number(s.class) + 1);
          promoted++;
        }
      });
      A.profile.academicYear = '2027-28';
      log(u, 'students', `Year-end promotion: ${promoted} promoted, ${alumni} moved to alumni, ${skip.size} held back`);
      return { promoted, alumni, held: skip.size };
    }],

    // ---------------------------------------------------------------- Super admin
    ['GET', '/api/admin/schools', () => {
      const u = requireUser();
      if (u.role !== 'super_admin') fail(403, 'Only the Raahi team can see all schools.', 'FORBIDDEN');
      A.schools[0].students = db.students.filter((s) => !s.archived).length;
      return {
        schools: A.schools,
        stats: { schools: A.schools.filter((s) => s.status === 'active').length, pending: A.schools.filter((s) => s.status === 'pending_approval').length, students: A.schools.reduce((a, s) => a + s.students, 0), sessionsThisMonth: db.sessions.length + 41 },
      };
    }],
    ['POST', '/api/admin/schools/:id/:action', (p) => {
      const u = requireUser();
      if (u.role !== 'super_admin') fail(403, 'Only the Raahi team can do this.', 'FORBIDDEN');
      const s = A.schools.find((x) => x.id === p.id) ?? fail(404, 'School not found.', 'NOT_FOUND');
      s.status = p.action === 'approve' ? 'active' : p.action === 'suspend' ? 'suspended' : s.status;
      return s;
    }],
  ];
}

function remoteClassFor(id: string) {
  return A.remoteClassFor(id);
}

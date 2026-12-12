/** School structure, dashboard, badges, notifications, onboarding and settings (contract §7). */
import { canonicalRole, roleLabel } from '../../config/permissions';
import { isAdmin, isTeacher, splitClassId } from '../../middleware/authorize';
import {
  ColumnMappingModel,
  CounsellingBookingModel,
  DataRequestModel,
  IntegrationConnectionModel,
  PlatformInvoiceModel,
  SubscriptionModel,
  MarksSheetModel,
  SchoolClassModel,
  StudentDocumentModel,
  StudentModel,
  SubjectModel,
  SyncConflictModel,
  UserModel,
} from '../../models';
import { AppError } from '../../utils/apiResponse';
import { normaliseMobile } from '../../utils/ids';
import { logActivity } from '../activityService';
import type { AuthContext } from '../authService';
import { assertStaffSlot, effectiveFeatures, limitsFor } from '../planService';
import { createInvite, unusablePasswordHash } from '../staffAuthService';
import {
  activeStudentFilter,
  classCounts,
  CLUSTERS,
  clusterFor,
  interestsFor,
  iso,
  loadSchool,
  loadStructure,
  notFound,
  pct,
  scaleOf,
  serializeClass,
  serializeExam,
  serializeProfile,
  serializeStaff,
  serializeSubject,
} from './common';
import { currentExamId, ensureSheets, listSheets } from './marksService';

// ---------------------------------------------------------------- Structure

export async function structure(auth: AuthContext) {
  const school = await loadSchool(auth.institutionId);
  const [{ classes, subjects, exams }, counts, staffDocs] = await Promise.all([
    loadStructure(auth.institutionId),
    classCounts(auth.institutionId),
    UserModel.find({ institutionId: auth.institutionId, role: { $ne: 'student' } }).sort({ name: 1 }).lean(),
  ]);
  const used = [...counts.values()].reduce((a, b) => a + b, 0);
  const [features, limits, sub] = await Promise.all([
    effectiveFeatures(auth.institutionId),
    limitsFor(auth.institutionId),
    SubscriptionModel.findOne({ institutionId: auth.institutionId }).lean(),
  ]);
  return {
    profile: {
      ...serializeProfile(school, used),
      // Plan (set by Raahi): the portal hides features that are off.
      features,
      limits: limits ? { seats: limits.seats, staffAccounts: limits.staffAccounts, voiceMinutes: limits.voiceMinutes } : undefined,
      subscriptionStatus: sub?.status,
      trialEndsAt: sub?.status === 'trial' ? sub.trialEndsAt?.toISOString() : undefined,
    },
    classes: classes.map((c) => serializeClass(c, counts.get(c.key) ?? 0)),
    subjects: subjects.map(serializeSubject),
    staff: staffDocs.map(serializeStaff),
    scale: scaleOf(school),
    exams: exams.map(serializeExam),
    currentExamId: currentExamId(school, exams),
    myAssignments: isTeacher(auth) ? auth.assignments : [],
  };
}

// ---------------------------------------------------------------- Dashboard and badges

export async function dashboard(auth: AuthContext) {
  const school = await loadSchool(auth.institutionId);
  const students = await StudentModel.find(activeStudentFilter(auth)).select('studentId class consentStatus assessmentStatus').lean();
  const interests = await interestsFor(students.map((s) => s.studentId));
  const { exams } = await loadStructure(auth.institutionId);
  const examId = currentExamId(school, exams);
  const exam = exams.find((e) => e.key === examId);
  const sheets = examId ? await listSheets(auth, { examId }) : [];
  const assigned = students.filter((s) => s.assessmentStatus !== 'not_assigned');
  const admin = isAdmin(auth);

  const [open, submitted, unmatched, upcoming, connection] = await Promise.all([
    admin ? SyncConflictModel.countDocuments({ institutionId: auth.institutionId, status: 'open' }) : 0,
    admin ? MarksSheetModel.countDocuments({ institutionId: auth.institutionId, status: 'submitted' }) : 0,
    admin ? StudentDocumentModel.countDocuments({ institutionId: auth.institutionId, studentId: { $in: [null, undefined] } }) : 0,
    CounsellingBookingModel.countDocuments({ institutionId: auth.institutionId, status: 'scheduled' }),
    IntegrationConnectionModel.findOne({ institutionId: auth.institutionId }).lean(),
  ]);
  const noConsent = students.filter((s) => (s.consentStatus ?? 'not_sent') === 'not_sent').length;
  const notStarted = students.filter((s) => s.assessmentStatus === 'assigned').length;

  const counts = new Map<string, number>();
  students.forEach((s) => (interests.get(s.studentId) ?? []).forEach((i) => counts.set(i, (counts.get(i) ?? 0) + 1)));
  const grades = (school.grades?.length ? school.grades : [...new Set(students.map((s) => s.class))]).slice().sort((a, b) => Number(a) - Number(b));

  return {
    totals: {
      students: students.length,
      consentRate: pct(students.filter((s) => s.consentStatus === 'accepted').length, students.length),
      assessmentCompletion: pct(assigned.filter((s) => s.assessmentStatus === 'completed').length, assigned.length),
      marksProgress: {
        examName: exam?.name ?? '',
        entered: sheets.reduce((a, s) => a + s.entered, 0),
        total: sheets.reduce((a, s) => a + s.total, 0),
      },
      upcomingSessions: upcoming,
      conflicts: open,
    },
    sync: connection
      ? { providerName: connection.displayName, lastSyncAt: iso(connection.lastSyncAt), status: connection.lastSyncStatus ?? undefined }
      : undefined,
    interestDistribution: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([interest, count]) => ({ interest, count })),
    clusters: CLUSTERS,
    clustersByGrade: grades.map((g) => {
      const row: Record<string, number | string> = { grade: `Grade ${g}` };
      CLUSTERS.forEach((c) => (row[c] = 0));
      students
        .filter((s) => s.class === g)
        .forEach((s) => {
          const c = clusterFor(interests.get(s.studentId));
          if (c) row[c] = (row[c] as number) + 1;
        });
      return row;
    }),
    nextSteps: isTeacher(auth)
      ? sheets
          .filter((s) => s.status === 'in_progress' || s.status === 'not_started')
          .slice(0, 4)
          .map((s) => ({ id: s.id, label: `Finish ${s.classId} ${s.subjectName} marks (${s.entered}/${s.total})`, done: false, to: `/institution/marks/entry/${encodeURIComponent(s.id)}` }))
      : [
          { id: 'ns-conf', label: open ? `Review ${open} sync conflicts` : 'No sync conflicts to review', done: !open, to: '/institution/integrations/conflicts' },
          { id: 'ns-marks', label: submitted ? `Approve ${submitted} submitted marks sheets` : 'All submitted marks approved', done: !submitted, to: '/institution/marks?status=submitted' },
          { id: 'ns-consent', label: noConsent ? `Send consent requests to ${noConsent} guardians` : 'Consent requests sent to everyone', done: !noConsent, to: '/institution/consent?status=not_sent' },
          { id: 'ns-docs', label: unmatched ? `Match ${unmatched} unmatched documents` : 'All documents matched', done: !unmatched, to: '/institution/documents?view=unmatched' },
          { id: 'ns-assess', label: notStarted ? `Remind ${notStarted} students to start their assessment` : 'Assessments on track', done: !notStarted, to: '/institution/assessments' },
        ],
  };
}

/** Nav counts, polled every 60 s: four cheap count queries, admins only. */
export async function badges(auth: AuthContext) {
  if (!isAdmin(auth)) return { conflicts: 0, marksToReview: 0, consentMissing: 0, unmatchedDocuments: 0 };
  const institutionId = auth.institutionId;
  const [conflicts, marksToReview, consentMissing, unmatchedDocuments] = await Promise.all([
    SyncConflictModel.countDocuments({ institutionId, status: 'open' }),
    MarksSheetModel.countDocuments({ institutionId, status: 'submitted' }),
    StudentModel.countDocuments({ institutionId, status: 'active', consentStatus: 'not_sent' }),
    StudentDocumentModel.countDocuments({ institutionId, studentId: { $in: [null, undefined] } }),
  ]);
  return { conflicts, marksToReview, consentMissing, unmatchedDocuments };
}

// ---------------------------------------------------------------- Onboarding and school profile

const DEFAULT_ONBOARDING = {
  step: 0,
  completed: false,
  school: { name: '', city: '', state: '', principalName: '', phone: '' },
  board: 'CBSE',
  grades: [] as string[],
  sections: {} as Record<string, string[]>,
  subjects: {} as Record<string, string[]>,
  invites: [] as { name: string; email: string; role: string; assignments: { classId: string; subjectId: string }[] }[],
  integration: { skipped: false } as { providerId?: string; skipped: boolean },
  studentsUploaded: false,
};
type Onboarding = typeof DEFAULT_ONBOARDING;

export async function getOnboarding(auth: AuthContext) {
  const school = await loadSchool(auth.institutionId);
  const saved = (school.onboarding ?? {}) as Partial<Onboarding>;
  return {
    ...DEFAULT_ONBOARDING,
    school: { ...DEFAULT_ONBOARDING.school, name: school.name, city: school.city ?? '', state: school.state ?? '', principalName: school.principalName ?? '' },
    board: school.board ?? 'CBSE',
    grades: school.grades ?? [],
    ...saved,
    completed: !!school.onboardingComplete || !!saved.completed,
  };
}

/** Saves wizard state per step. When `completed` is sent, the school is set up from it. */
export async function saveOnboarding(auth: AuthContext, patch: Partial<Onboarding>) {
  const school = await loadSchool(auth.institutionId);
  const state = { ...(await getOnboarding(auth)), ...patch } as Onboarding;
  school.onboarding = state;
  if (patch.completed && !school.onboardingComplete) {
    await applyOnboarding(auth, state);
    school.onboardingComplete = true;
    school.name = state.school.name?.trim() || school.name;
    school.city = state.school.city || school.city;
    school.state = state.school.state || school.state;
    school.principalName = state.school.principalName || school.principalName;
    if (state.school.phone) school.phone = normaliseMobile(state.school.phone);
    school.board = state.board as 'CBSE' | 'ICSE' | 'State';
    school.grades = state.grades;
    await logActivity(auth, { category: 'settings', action: 'Finished school setup' });
  }
  school.markModified('onboarding');
  await school.save();
  return state;
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 6) || 'sub';

async function uniqueSubjectKey(institutionId: string, name: string) {
  const base = slug(name);
  for (let i = 0; i < 100; i++) {
    const key = i ? `${base}${i + 1}` : base;
    if (!(await SubjectModel.exists({ institutionId, key }))) return key;
  }
  return `${base}${Date.now().toString(36)}`;
}

async function applyOnboarding(auth: AuthContext, state: Onboarding) {
  const institutionId = auth.institutionId;
  for (const g of state.grades) {
    for (const section of state.sections[g] ?? ['A']) {
      const key = `${g}-${section.toUpperCase()}`;
      await SchoolClassModel.updateOne({ institutionId, key }, { $setOnInsert: { institutionId, key, grade: g, section: section.toUpperCase() } }, { upsert: true });
    }
  }
  // Subjects by name, with the grades that teach them.
  const byName = new Map<string, Set<string>>();
  Object.entries(state.subjects ?? {}).forEach(([g, names]) => names.forEach((n) => byName.set(n, (byName.get(n) ?? new Set()).add(g))));
  for (const [name, grades] of byName) {
    const existing = await SubjectModel.findOne({ institutionId, name });
    if (existing) {
      existing.grades = [...new Set([...existing.grades, ...grades])];
      await existing.save();
    } else {
      await SubjectModel.create({ institutionId, key: await uniqueSubjectKey(institutionId, name), name, grades: [...grades] });
    }
  }
  for (const inv of state.invites ?? []) {
    if (!(await UserModel.exists({ loginId: inv.email.toLowerCase() }))) {
      await inviteStaff(auth, { name: inv.name, email: inv.email, role: inv.role, assignments: inv.assignments });
    }
  }
  await ensureSheets(institutionId);
}

const SCHOOL_FIELDS = ['name', 'board', 'address', 'city', 'state', 'principalName', 'phone', 'academicYear', 'grades', 'brandColor', 'reportCard'] as const;

export async function updateSchool(auth: AuthContext, patch: Record<string, unknown>) {
  const school = await loadSchool(auth.institutionId);
  const before: Record<string, unknown> = {};
  for (const k of SCHOOL_FIELDS) {
    if (patch[k] === undefined) continue;
    if (k === 'phone') {
      const v = String(patch.phone ?? '');
      if (v.includes('•')) continue; // the masked value came back unchanged
      school.phone = v ? normaliseMobile(v) : undefined;
      continue;
    }
    before[k] = (school as any)[k];
    (school as any)[k] = k === 'reportCard' ? { ...(school.reportCard ?? {}), ...(patch.reportCard as object) } : patch[k];
  }
  await school.save();
  await logActivity(auth, { category: 'settings', action: 'Updated school profile', after: Object.keys(before) });
  return serializeProfile(school, (await StudentModel.countDocuments({ institutionId: auth.institutionId, status: 'active' })));
}

// ---------------------------------------------------------------- Classes and subjects

async function classList(institutionId: string) {
  const [{ classes }, counts] = await Promise.all([loadStructure(institutionId), classCounts(institutionId)]);
  return classes.map((c) => serializeClass(c, counts.get(c.key) ?? 0));
}

export async function addClass(auth: AuthContext, grade: string, section: string) {
  const sec = section.trim().toUpperCase();
  const key = `${grade.trim()}-${sec}`;
  if (await SchoolClassModel.exists({ institutionId: auth.institutionId, key })) {
    throw new AppError(409, 'DUPLICATE_CLASS', `Class ${key} already exists.`);
  }
  await SchoolClassModel.create({ institutionId: auth.institutionId, key, grade: grade.trim(), section: sec });
  await ensureSheets(auth.institutionId);
  await logActivity(auth, { category: 'settings', action: `Added class ${key}` });
  return classList(auth.institutionId);
}

export async function removeClass(auth: AuthContext, key: string) {
  const c = await SchoolClassModel.findOne({ institutionId: auth.institutionId, key });
  if (!c) throw notFound('Class');
  const { grade, section } = splitClassId(key);
  const n = await StudentModel.countDocuments({ institutionId: auth.institutionId, class: grade, section, status: 'active' });
  if (n) throw new AppError(409, 'CLASS_HAS_STUDENTS', `Class ${key} still has ${n} students. Move them first.`);
  await c.deleteOne();
  await MarksSheetModel.deleteMany({ institutionId: auth.institutionId, classId: key, entered: 0 });
  await UserModel.updateMany({ institutionId: auth.institutionId }, { $pull: { assignments: { classId: key } } });
  await logActivity(auth, { category: 'settings', action: `Removed class ${key}` });
  return classList(auth.institutionId);
}

async function subjectList(institutionId: string) {
  return (await SubjectModel.find({ institutionId }).sort({ name: 1 }).lean()).map(serializeSubject);
}

export async function addSubject(auth: AuthContext, input: { name: string; grades?: string[]; streams?: string[] }) {
  const name = input.name.trim();
  if (await SubjectModel.exists({ institutionId: auth.institutionId, name })) {
    throw new AppError(409, 'DUPLICATE_SUBJECT', `${name} is already a subject.`);
  }
  await SubjectModel.create({
    institutionId: auth.institutionId,
    key: await uniqueSubjectKey(auth.institutionId, name),
    name,
    grades: input.grades ?? [],
    streams: input.streams?.length ? input.streams : undefined,
  });
  await ensureSheets(auth.institutionId);
  await logActivity(auth, { category: 'settings', action: `Added subject ${name}` });
  return subjectList(auth.institutionId);
}

export async function updateSubject(auth: AuthContext, key: string, patch: { name?: string; grades?: string[]; streams?: string[] }) {
  const s = await SubjectModel.findOne({ institutionId: auth.institutionId, key });
  if (!s) throw notFound('Subject');
  if (patch.name) s.name = patch.name.trim();
  if (patch.grades) s.grades = patch.grades;
  if (patch.streams) s.streams = patch.streams.length ? patch.streams : undefined;
  await s.save();
  await ensureSheets(auth.institutionId);
  await logActivity(auth, { category: 'settings', action: `Updated subject ${s.name}` });
  return subjectList(auth.institutionId);
}

// ---------------------------------------------------------------- Staff

const INVITABLE = ['institution_admin', 'instructor', 'counsellor'];
const gradesOf = (assignments: { classId: string }[]) => [...new Set(assignments.map((a) => splitClassId(a.classId).grade))];

export async function inviteStaff(
  auth: AuthContext,
  input: { name: string; email: string; role: string; assignments?: { classId: string; subjectId: string }[] },
) {
  const role = canonicalRole(input.role);
  if (!role || !INVITABLE.includes(role)) throw new AppError(400, 'VALIDATION_ERROR', 'Choose a role: school admin, teacher or counsellor.');
  const email = input.email.trim().toLowerCase();
  await assertStaffSlot(auth.institutionId);
  if (await UserModel.exists({ $or: [{ loginId: email }, { email }] })) {
    throw new AppError(409, 'DUPLICATE_EMAIL', `${email} is already on a staff list.`);
  }
  const assignments = role === 'instructor' ? input.assignments ?? [] : [];
  const user = await UserModel.create({
    institutionId: auth.institutionId,
    name: input.name.trim(),
    loginId: email,
    email,
    passwordHash: await unusablePasswordHash(),
    role,
    status: 'invited',
    assignments,
    assignedClasses: gradesOf(assignments),
    invitedBy: auth.userId,
  });
  const school = await loadSchool(auth.institutionId);
  await createInvite(user, { userId: auth.userId, name: auth.name }, school.name);
  await logActivity(auth, { category: 'settings', action: `Invited ${user.name} as ${roleLabel(role)}`, target: 'Staff & roles' });
  return serializeStaff(user.toObject());
}

export async function updateStaff(
  auth: AuthContext,
  id: string,
  patch: { name?: string; role?: string; status?: 'active' | 'disabled'; assignments?: { classId: string; subjectId: string }[] },
) {
  const user = await UserModel.findOne({ _id: id, institutionId: auth.institutionId, role: { $ne: 'student' } }).catch(() => null);
  if (!user) throw notFound('Staff member');
  const role = patch.role ? canonicalRole(patch.role) : undefined;
  if (user.id === auth.userId && role && role !== user.role) throw new AppError(409, 'SELF_ROLE', "You can't change your own role.");
  if (user.id === auth.userId && patch.status === 'disabled') throw new AppError(409, 'SELF_DISABLE', "You can't disable your own account.");
  if (role && !INVITABLE.includes(role) && role !== user.role) throw new AppError(400, 'VALIDATION_ERROR', 'Choose a role: school admin, teacher or counsellor.');
  const before = { role: user.role, status: user.status, assignments: user.assignments?.length };
  if (patch.name) user.name = patch.name.trim();
  if (role) user.role = role;
  if (patch.assignments) {
    user.set('assignments', patch.assignments);
    user.assignedClasses = gradesOf(patch.assignments);
  }
  if (patch.status && patch.status !== user.status && user.status !== 'invited') {
    user.status = patch.status;
    if (patch.status === 'disabled') user.tokenVersion = (user.tokenVersion ?? 0) + 1; // signs them out everywhere
  }
  await user.save();
  await logActivity(auth, { category: 'settings', action: `Updated ${user.name}`, target: 'Staff & roles', before, after: { role: user.role, status: user.status, assignments: user.assignments?.length } });
  return serializeStaff(user.toObject());
}

// ---------------------------------------------------------------- Billing, data requests, mappings

/** The school's invoices from Raahi (issued ones only; amounts in rupees as the portal shows them). */
export async function invoices(auth: AuthContext) {
  const docs = await PlatformInvoiceModel.find({ institutionId: auth.institutionId, status: { $in: ['issued', 'paid', 'overdue'] } }).sort({ issueDate: -1 }).lean();
  return docs.map((d) => ({
    id: String(d._id),
    number: d.number ?? '',
    date: (d.issueDate ?? d.createdAt)!.toISOString().slice(0, 10),
    amount: Math.round((d.total ?? 0) / 100),
    status: d.status === 'paid' ? 'paid' : 'due',
  }));
}

export async function dataRequest(auth: AuthContext, type: 'export' | 'deletion') {
  const doc = await DataRequestModel.create({ institutionId: auth.institutionId, type, requestedById: auth.userId, requestedByName: auth.name });
  await logActivity(auth, { category: 'settings', action: type === 'deletion' ? 'Requested deletion of school data' : 'Requested a full data export' });
  return { id: String(doc._id), type, status: 'received', eta: type === 'deletion' ? '30 days' : '24 hours' };
}

export async function getMapping(auth: AuthContext, type: string) {
  const doc = await ColumnMappingModel.findOne({ institutionId: auth.institutionId, type }).lean();
  return (doc?.mapping as Record<string, string>) ?? null;
}

export async function saveMapping(auth: AuthContext, type: string, mapping: Record<string, string>) {
  await ColumnMappingModel.updateOne({ institutionId: auth.institutionId, type }, { $set: { mapping } }, { upsert: true });
  return mapping;
}


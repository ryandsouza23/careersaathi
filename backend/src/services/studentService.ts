import crypto from 'node:crypto';
import {
  CounsellingSessionModel,
  InstitutionModel,
  StudentInterestModel,
  StudentModel,
  UserModel,
  type StudentDoc,
  type StudentInterest,
} from '../models';
import { Errors } from '../utils/apiResponse';
import { buildStudentId, maskMobile, normaliseMobile } from '../utils/ids';
import { hashPassword, type AuthContext } from './authService';
import { assertSeats } from './planService';
import { buildEvolution, currentLists, serializeFocusAreas } from './profileEvolutionService';

type InterestLike = Partial<StudentInterest> | null | undefined;

interface SessionStats {
  sessionCount: number;
  lastSessionAt?: Date;
}

const COMPLETION_FIELDS: (keyof StudentInterest)[] = [
  'hobbies',
  'favoriteSubjects',
  'difficultSubjects',
  'enjoyLearningAbout',
  'extracurriculars',
  'skills',
  'curiousCareers',
  'wantToExplore',
  'careerValues',
  'projects',
];

export function computeProfileCompletion(interests: InterestLike): number {
  if (!interests) return 0;
  if (interests.status === 'completed') return 100;
  const filled = COMPLETION_FIELDS.filter((f) => {
    const v = interests[f];
    return Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim() !== '' : v !== undefined && v !== null;
  }).length;
  return Math.round((filled / COMPLETION_FIELDS.length) * 100);
}

function splitList(text: string | undefined | null): string[] {
  if (!text) return [];
  return text
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = v.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Student as the frontend reads it (shared/types/student.ts → Student). Mobile is always masked. */
export function serializeStudent(
  student: StudentDoc | (Record<string, any> & { studentId: string }),
  opts: { interests?: InterestLike; stats?: SessionStats; institutionName?: string; includeCallChanges?: boolean } = {},
) {
  const s = student as Record<string, any>;
  // Staff see questionnaire answers only: changes from calls come from the student's private conversations.
  const interests = opts.includeCallChanges === false ? withoutCallChanges(opts.interests) : opts.interests;
  // Questionnaire answers with changes from calls applied.
  const current = currentLists(interests);
  const interestList = interests
    ? current.interests.length
      ? current.interests
      : unique([...(interests.hobbies ?? []), ...current.favoriteSubjects])
    : [];
  return {
    _id: String(s._id),
    studentId: s.studentId,
    institutionId: String(s.institutionId),
    institutionCode: s.institutionCode,
    studentCode: s.studentCode,
    institutionName: opts.institutionName,
    name: s.name,
    class: s.class,
    section: s.section ?? undefined,
    registeredMobile: maskMobile(s.registeredMobile),
    preferredLanguage: s.preferredLanguage ?? undefined,
    profileStatus: s.profileStatus,
    profileCompletion: s.profileStatus === 'completed' ? 100 : computeProfileCompletion(interests),
    interests: interestList,
    favoriteSubjects: current.favoriteSubjects,
    extracurriculars: splitList(interests?.extracurriculars),
    needsFollowUp: !!s.needsFollowUp,
    sessionCount: opts.stats?.sessionCount ?? 0,
    lastSessionAt: opts.stats?.lastSessionAt?.toISOString(),
    createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : undefined,
    // Raahi school admin fields. Phone numbers are always masked.
    admissionNo: s.admissionNo ?? s.studentCode,
    dob: s.dob ?? undefined,
    gender: s.gender ?? undefined,
    stream: s.stream ?? undefined,
    guardianName: s.guardianName ?? undefined,
    guardianMobile: s.guardianMobile ? maskMobile(s.guardianMobile) : undefined,
    guardianEmail: s.guardianEmail ?? undefined,
    consentStatus: s.consentStatus ?? 'not_sent',
    assessmentStatus: s.assessmentStatus ?? 'not_assigned',
    dataSource: s.dataSource ?? 'manual',
    archived: s.status === 'archived' || undefined,
    alumni: s.status === 'alumni' || undefined,
  };
}

/** Interests as staff see them: questionnaire answers only (changes from calls are private). */
export function staffInterestList(doc: InterestLike): string[] {
  const interests = withoutCallChanges(doc);
  const current = currentLists(interests);
  return interests ? (current.interests.length ? current.interests : unique([...(interests.hobbies ?? []), ...current.favoriteSubjects])) : [];
}

export type SerializedStudent = ReturnType<typeof serializeStudent>;

async function statsFor(studentIds: string[]): Promise<Map<string, SessionStats>> {
  const rows = await CounsellingSessionModel.aggregate<{ _id: string; count: number; last: Date }>([
    { $match: { studentId: { $in: studentIds }, status: { $nin: ['cancelled', 'failed'] } } },
    { $group: { _id: '$studentId', count: { $sum: 1 }, last: { $max: { $ifNull: ['$startedAt', '$requestedAt'] } } } },
  ]);
  return new Map(rows.map((r) => [r._id, { sessionCount: r.count, lastSessionAt: r.last }]));
}

async function institutionName(institutionId: unknown) {
  const inst = await InstitutionModel.findById(institutionId).lean();
  return inst?.name;
}

function withoutCallChanges(doc: InterestLike): InterestLike {
  if (!doc) return doc;
  return { ...doc, conversationUpdates: [], focusAreas: [] } as unknown as InterestLike;
}

export async function getStudentView(student: StudentDoc, opts: { includeCallChanges?: boolean } = {}) {
  const [interests, stats, instName] = await Promise.all([
    StudentInterestModel.findOne({ studentId: student.studentId }).lean(),
    statsFor([student.studentId]),
    institutionName(student.institutionId),
  ]);
  return serializeStudent(student, {
    interests,
    stats: stats.get(student.studentId),
    institutionName: instName,
    includeCallChanges: opts.includeCallChanges,
  });
}

export interface StudentListQuery {
  search?: string;
  class?: string;
  profileStatus?: string;
  needsFollowUp?: boolean;
}

export async function listStudents(filter: Record<string, unknown>, query: StudentListQuery = {}) {
  const q: Record<string, unknown> = { ...filter };
  if (query.class) q.class = query.class;
  if (query.profileStatus) q.profileStatus = query.profileStatus;
  if (query.needsFollowUp !== undefined) q.needsFollowUp = query.needsFollowUp;
  if (query.search) {
    const rx = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [{ name: rx }, { studentId: rx }];
  }
  const students = await StudentModel.find(q).sort({ class: 1, name: 1 }).lean();
  const ids = students.map((s) => s.studentId);
  const [interests, stats] = await Promise.all([
    StudentInterestModel.find({ studentId: { $in: ids } }).lean(),
    statsFor(ids),
  ]);
  const byId = new Map(interests.map((i) => [i.studentId, i]));
  const names = new Map<string, string | undefined>();
  for (const s of students) {
    const key = String(s.institutionId);
    if (!names.has(key)) names.set(key, await institutionName(s.institutionId));
  }
  return students.map((s) =>
    serializeStudent(s, {
      interests: byId.get(s.studentId),
      stats: stats.get(s.studentId),
      institutionName: names.get(String(s.institutionId)),
      includeCallChanges: false, // staff list
    }),
  );
}

export interface CreateStudentInput {
  name: string;
  class: string;
  section?: string;
  studentCode: string;
  registeredMobile: string;
  preferredLanguage?: string;
  password?: string;
}

function generatePassword() {
  // 12 characters from an unambiguous alphabet.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(12), (b) => alphabet[b % alphabet.length]).join('');
}

export async function createStudent(auth: AuthContext, input: CreateStudentInput) {
  const institution = await InstitutionModel.findById(auth.institutionId);
  if (!institution) throw Errors.forbidden('Your account is not linked to an institution.');
  await assertSeats(auth.institutionId);
  const studentId = buildStudentId(institution.institutionCode, input.studentCode);

  const clash = await StudentModel.exists({
    $or: [{ institutionId: institution._id, studentCode: input.studentCode }, { studentId }],
  });
  const loginClash = await UserModel.exists({ loginId: studentId.toLowerCase() });
  if (clash || loginClash) {
    throw Errors.conflict('DUPLICATE_STUDENT', `A student with code ${input.studentCode} already exists.`);
  }

  const password = input.password ?? generatePassword();
  let student: StudentDoc;
  try {
    student = await StudentModel.create({
      institutionId: institution._id,
      institutionCode: institution.institutionCode,
      studentCode: input.studentCode,
      studentId,
      name: input.name,
      class: input.class,
      section: input.section,
      registeredMobile: normaliseMobile(input.registeredMobile),
      preferredLanguage: input.preferredLanguage ?? 'English',
      profileStatus: 'not_started',
      createdBy: auth.userId,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      throw Errors.conflict('DUPLICATE_STUDENT', `A student with code ${input.studentCode} already exists.`);
    }
    throw err;
  }

  try {
    await UserModel.create({
      institutionId: institution._id,
      studentId,
      name: input.name,
      loginId: studentId,
      passwordHash: await hashPassword(password),
      role: 'student',
    });
  } catch (err) {
    await StudentModel.deleteOne({ _id: student._id });
    throw err;
  }

  return {
    student: serializeStudent(student, { institutionName: institution.name }),
    /** Shown once so the institution can hand it to the student. Not stored in plain text. */
    temporaryPassword: input.password ? undefined : password,
  };
}

export interface UpdateStudentInput {
  name?: string;
  class?: string;
  section?: string;
  registeredMobile?: string;
  preferredLanguage?: string;
  needsFollowUp?: boolean;
}

const STUDENT_EDITABLE: (keyof UpdateStudentInput)[] = ['preferredLanguage'];
const INSTRUCTOR_EDITABLE: (keyof UpdateStudentInput)[] = ['needsFollowUp'];

export async function updateStudent(auth: AuthContext, student: StudentDoc, input: UpdateStudentInput) {
  const keys = Object.keys(input) as (keyof UpdateStudentInput)[];
  const allowed =
    auth.role === 'institution_admin'
      ? keys
      : auth.role === 'instructor' || auth.role === 'counsellor'
        ? INSTRUCTOR_EDITABLE
        : STUDENT_EDITABLE;
  const blocked = keys.filter((k) => !allowed.includes(k));
  if (blocked.length) throw Errors.forbidden(`You cannot change: ${blocked.join(', ')}.`);

  if (input.name !== undefined) student.name = input.name;
  if (input.class !== undefined) student.class = input.class;
  if (input.section !== undefined) student.section = input.section;
  if (input.registeredMobile !== undefined) student.registeredMobile = normaliseMobile(input.registeredMobile);
  if (input.preferredLanguage !== undefined) student.preferredLanguage = input.preferredLanguage;
  if (input.needsFollowUp !== undefined) student.needsFollowUp = input.needsFollowUp;
  await student.save();

  if (input.name !== undefined) await UserModel.updateOne({ studentId: student.studentId }, { name: input.name });
  if (input.name !== undefined || input.class !== undefined) {
    await CounsellingSessionModel.updateMany(
      { studentId: student.studentId },
      { studentName: student.name, studentClass: student.class },
    );
  }
  return getStudentView(student, { includeCallChanges: auth.role === 'student' });
}

// ---------------- Questionnaire ----------------

const EMPTY_INTERESTS = {
  hobbies: [] as string[],
  favoriteSubjects: [] as string[],
  difficultSubjects: [] as string[],
  curiousCareers: [] as string[],
  careerValues: [] as string[],
};

export function serializeInterests(studentId: string, doc: InterestLike, opts: { includeCallChanges?: boolean } = {}) {
  if (opts.includeCallChanges === false) doc = withoutCallChanges(doc);
  if (!doc) return { studentId, ...EMPTY_INTERESTS, interests: [], status: 'not_started', lastCompletedStep: 0 };
  return {
    studentId,
    preferredLanguage: doc.preferredLanguage ?? undefined,
    hobbies: doc.hobbies ?? [],
    interests: doc.interests ?? [],
    favoriteSubjects: doc.favoriteSubjects ?? [],
    difficultSubjects: doc.difficultSubjects ?? [],
    enjoyLearningAbout: doc.enjoyLearningAbout ?? undefined,
    extracurriculars: doc.extracurriculars ?? undefined,
    projects: doc.projects ?? undefined,
    competitions: doc.competitions ?? undefined,
    skills: doc.skills ?? undefined,
    practiceExamples: doc.practiceExamples ?? undefined,
    curiousCareers: doc.curiousCareers ?? [],
    wantToExplore: doc.wantToExplore ?? undefined,
    isUncertain: doc.isUncertain ?? undefined,
    careerValues: doc.careerValues ?? [],
    preferredLearningStyle: doc.preferredLearningStyle ?? undefined,
    constraintsSharedByStudent: doc.constraintsSharedByStudent ?? undefined,
    status: doc.status ?? 'in_progress',
    lastCompletedStep: doc.lastCompletedStep ?? 0,
    /** Questionnaire answers vs. what changed in calls, per field. */
    profileEvolution: buildEvolution(doc),
    focusAreas: serializeFocusAreas(doc),
    updatedAt: (doc as { updatedAt?: Date }).updatedAt?.toISOString(),
  };
}

export async function getInterests(student: StudentDoc, opts: { includeCallChanges?: boolean } = {}) {
  const doc = await StudentInterestModel.findOne({ studentId: student.studentId }).lean();
  return serializeInterests(student.studentId, doc, opts);
}

export type InterestsInput = Partial<Omit<StudentInterest, 'studentId' | 'institutionId'>>;

/** Partial update: only fields present in the body change, so the questionnaire can save step by step. */
export async function saveInterests(student: StudentDoc, input: InterestsInput) {
  const status = input.status ?? 'in_progress';
  const doc = await StudentInterestModel.findOneAndUpdate(
    { studentId: student.studentId },
    {
      $set: { ...input, status, institutionId: student.institutionId },
      $setOnInsert: { studentId: student.studentId },
    },
    { new: true, upsert: true, runValidators: true },
  ).lean();

  student.profileStatus = status;
  if (input.preferredLanguage) student.preferredLanguage = input.preferredLanguage;
  await student.save();
  return serializeInterests(student.studentId, doc);
}

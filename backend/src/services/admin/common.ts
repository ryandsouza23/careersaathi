/** Shared helpers for the Raahi admin services: loading school structure and serialising it. */
import { Types } from 'mongoose';
import { isTeacher, splitClassId, staffStudentFilter } from '../../middleware/authorize';
import {
  ExamModel,
  InstitutionModel,
  SchoolClassModel,
  StudentInterestModel,
  StudentModel,
  SubjectModel,
  UserModel,
} from '../../models';
import { Errors, AppError } from '../../utils/apiResponse';
import { maskMobile } from '../../utils/ids';
import type { AuthContext } from '../authService';
import { staffInterestList } from '../studentService';

export type Id = string | Types.ObjectId;

export const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : undefined);
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found.`);

// ---------------------------------------------------------------- Grading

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

export const GRADING_PRESETS: Record<'CBSE' | 'ICSE' | 'State', GradingScale> = {
  CBSE: {
    id: 'scale-cbse',
    name: 'CBSE 9-point',
    preset: 'CBSE',
    bands: [
      { grade: 'A1', min: 91, max: 100, point: 10 }, { grade: 'A2', min: 81, max: 90, point: 9 },
      { grade: 'B1', min: 71, max: 80, point: 8 }, { grade: 'B2', min: 61, max: 70, point: 7 },
      { grade: 'C1', min: 51, max: 60, point: 6 }, { grade: 'C2', min: 41, max: 50, point: 5 },
      { grade: 'D', min: 33, max: 40, point: 4 }, { grade: 'E', min: 0, max: 32, remark: 'Needs improvement' },
    ],
  },
  ICSE: {
    id: 'scale-icse',
    name: 'ICSE (approximate)',
    preset: 'ICSE',
    bands: [
      { grade: 'A+', min: 90, max: 100 }, { grade: 'A', min: 80, max: 89 }, { grade: 'B+', min: 70, max: 79 },
      { grade: 'B', min: 60, max: 69 }, { grade: 'C', min: 50, max: 59 }, { grade: 'D', min: 40, max: 49 },
      { grade: 'E', min: 0, max: 39, remark: 'Needs improvement' },
    ],
  },
  State: {
    id: 'scale-state',
    name: 'State board (approximate)',
    preset: 'State',
    bands: [
      { grade: 'Distinction', min: 75, max: 100 }, { grade: 'First class', min: 60, max: 74 },
      { grade: 'Second class', min: 50, max: 59 }, { grade: 'Pass', min: 35, max: 49 }, { grade: 'Fail', min: 0, max: 34 },
    ],
  },
};

export function scaleOf(school: { gradingScale?: unknown; board?: string | null } | null | undefined): GradingScale {
  const s = school?.gradingScale as GradingScale | undefined;
  if (s?.bands?.length) return s;
  const preset = (school?.board as keyof typeof GRADING_PRESETS) ?? 'CBSE';
  return structuredClone(GRADING_PRESETS[preset] ?? GRADING_PRESETS.CBSE);
}

export function gradeFor(percent: number | null | undefined, scale: GradingScale) {
  if (percent == null) return undefined;
  const p = Math.round(percent);
  return scale.bands.find((b) => p >= b.min && p <= b.max)?.grade;
}

/** Bands must cover 0–100 with no overlap and no gap (whole percentages). */
export function validateScale(scale: GradingScale) {
  const bands = [...scale.bands].sort((a, b) => a.min - b.min);
  if (!bands.length) return 'Add at least one grade band.';
  for (const b of bands) {
    if (!b.grade?.trim()) return 'Every band needs a grade name.';
    if (b.min > b.max) return `Band ${b.grade}: the lowest mark is above the highest.`;
    if (b.min < 0 || b.max > 100) return `Band ${b.grade} must stay between 0 and 100.`;
  }
  if (bands[0]!.min !== 0) return 'The lowest band must start at 0.';
  if (bands[bands.length - 1]!.max !== 100) return 'The highest band must end at 100.';
  for (let i = 1; i < bands.length; i++) {
    const prev = bands[i - 1]!;
    const cur = bands[i]!;
    if (cur.min <= prev.max) return `Bands ${prev.grade} and ${cur.grade} overlap.`;
    if (cur.min > prev.max + 1) return `There is a gap between ${prev.grade} (up to ${prev.max}) and ${cur.grade} (from ${cur.min}).`;
  }
  return null;
}

// ---------------------------------------------------------------- Structure

export async function loadSchool(institutionId: Id) {
  const school = await InstitutionModel.findById(institutionId);
  if (!school) throw Errors.forbidden('Your account is not linked to a school.');
  return school;
}

export async function loadStructure(institutionId: Id) {
  const [classes, subjects, exams] = await Promise.all([
    SchoolClassModel.find({ institutionId }).sort({ grade: 1, section: 1 }).lean(),
    SubjectModel.find({ institutionId }).sort({ name: 1 }).lean(),
    ExamModel.find({ institutionId }).sort({ startDate: 1 }).lean(),
  ]);
  // Grades sort numerically ("8" before "10").
  classes.sort((a, b) => Number(a.grade) - Number(b.grade) || a.section.localeCompare(b.section));
  return { classes, subjects, exams };
}

type ClassLike = { key: string; grade: string; stream?: string | null };
type SubjectLike = { key: string; grades: string[]; streams?: string[] | null };

export function subjectsForClass<T extends SubjectLike>(cls: ClassLike | undefined, subjects: T[]): T[] {
  if (!cls) return [];
  return subjects.filter(
    (s) => s.grades.includes(cls.grade) && (!cls.stream || !s.streams?.length || s.streams.includes(cls.stream)),
  );
}

export interface StaffLite {
  id: string;
  name: string;
  role: string;
  status: string;
  assignments: { classId: string; subjectId: string }[];
}

export async function loadStaff(institutionId: Id): Promise<StaffLite[]> {
  const users = await UserModel.find({ institutionId, role: { $ne: 'student' } }).sort({ name: 1 }).lean();
  return users.map((u) => ({
    id: String(u._id),
    name: u.name,
    role: u.role,
    status: u.status ?? 'active',
    assignments: (u.assignments ?? []).map((a) => ({ classId: a.classId, subjectId: a.subjectId })),
  }));
}

export function teacherFor(staff: StaffLite[], classId: string, subjectId: string) {
  return staff.find((s) => s.status !== 'disabled' && s.assignments.some((a) => a.classId === classId && a.subjectId === subjectId));
}

export function serializeClass(c: Record<string, any>, studentCount?: number) {
  return {
    id: c.key,
    grade: c.grade,
    section: c.section,
    stream: c.stream ?? undefined,
    classTeacherId: c.classTeacherId ?? undefined,
    studentCount,
  };
}

export function serializeSubject(s: Record<string, any>) {
  return { id: s.key, name: s.name, grades: s.grades ?? [], streams: s.streams?.length ? s.streams : undefined };
}

export function serializeExam(e: Record<string, any>) {
  return {
    id: e.key,
    name: e.name,
    kind: e.kind,
    academicYear: e.academicYear,
    grades: e.grades ?? [],
    startDate: e.startDate,
    endDate: e.endDate ?? undefined,
    maxMarks: e.maxMarks,
    passMarks: e.passMarks,
    components: (e.components ?? []).map((c: any) => ({ id: c.id, label: c.label, max: c.max })),
    source: e.source ?? 'manual',
  };
}

export function serializeStaff(u: Record<string, any>) {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email ?? '',
    role: u.role,
    status: u.status ?? 'active',
    assignments: (u.assignments ?? []).map((a: any) => ({ classId: a.classId, subjectId: a.subjectId })),
    lastActiveAt: iso(u.lastActiveAt ?? u.lastLoginAt),
  };
}

export function serializeProfile(school: Record<string, any>, used: number) {
  return {
    id: String(school._id),
    name: school.name,
    code: school.institutionCode,
    board: school.board ?? 'CBSE',
    address: school.address ?? undefined,
    city: school.city ?? undefined,
    state: school.state ?? undefined,
    principalName: school.principalName ?? undefined,
    phone: school.phone ? maskMobile(school.phone) : undefined,
    academicYear: school.academicYear ?? '2026-27',
    grades: school.grades ?? [],
    brandColor: school.brandColor ?? undefined,
    reportCard: {
      showRank: !!school.reportCard?.showRank,
      showAttendance: school.reportCard?.showAttendance ?? true,
      showRemarks: school.reportCard?.showRemarks ?? true,
      signatureName: school.reportCard?.signatureName ?? school.principalName ?? '',
    },
    plan: { name: school.plan?.name ?? 'Trial', seats: school.plan?.seats ?? 100, used, renewsOn: school.plan?.renewsOn ?? '' },
    onboardingComplete: !!school.onboardingComplete,
  };
}

// ---------------------------------------------------------------- Students

/** Active (not archived, not alumni) students the caller may see. */
export function activeStudentFilter(auth: AuthContext) {
  return { ...staffStudentFilter(auth), status: { $nin: ['archived', 'alumni'] } };
}

export const classIdOfStudent = (s: { class?: string | null; section?: string | null }) => `${s.class ?? ''}-${s.section ?? 'A'}`;

export async function studentsInClass(institutionId: Id, classId: string) {
  const { grade, section } = splitClassId(classId);
  return StudentModel.find({ institutionId, class: grade, section, status: 'active' }).sort({ name: 1 }).lean();
}

/** Student counts per class id for active students. */
export async function classCounts(institutionId: Id) {
  const rows = await StudentModel.aggregate<{ _id: { c: string; s: string }; n: number }>([
    { $match: { institutionId: new Types.ObjectId(String(institutionId)), status: 'active' } },
    { $group: { _id: { c: '$class', s: '$section' }, n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [`${r._id.c}-${r._id.s ?? 'A'}`, r.n]));
}

/** Interest lists (questionnaire only) for many students. */
export async function interestsFor(studentIds: string[]) {
  const docs = await StudentInterestModel.find({ studentId: { $in: studentIds } }).lean();
  return new Map(docs.map((d) => [d.studentId, staffInterestList(d as never)]));
}

export async function findStudentInSchool(auth: AuthContext, studentId: string) {
  const s = await StudentModel.findOne({ studentId, institutionId: auth.institutionId });
  if (!s) throw Errors.studentNotFound();
  if (isTeacher(auth)) {
    const filter = staffStudentFilter(auth);
    const ok = await StudentModel.exists({ ...filter, studentId });
    if (!ok) throw Errors.forbidden("You don't have permission to view this student.");
  }
  return s;
}

// ---------------------------------------------------------------- Career clusters (AI suggestion from interests)

export const CLUSTERS = [
  'Health & Life Sciences',
  'Engineering & Technology',
  'Business & Finance',
  'Creative Arts & Design',
  'Law & Public Service',
  'Education & Social Work',
];
const CLUSTER_OF: Record<string, string> = {
  biology: CLUSTERS[0]!, psychology: CLUSTERS[0]!, environment: CLUSTERS[0]!, medicine: CLUSTERS[0]!, cooking: CLUSTERS[3]!,
  coding: CLUSTERS[1]!, robotics: CLUSTERS[1]!, space: CLUSTERS[1]!, gaming: CLUSTERS[1]!, chess: CLUSTERS[1]!, maths: CLUSTERS[1]!, mathematics: CLUSTERS[1]!, physics: CLUSTERS[1]!,
  business: CLUSTERS[2]!, economics: CLUSTERS[2]!, accountancy: CLUSTERS[2]!, cricket: CLUSTERS[5]!, football: CLUSTERS[5]!, basketball: CLUSTERS[5]!,
  music: CLUSTERS[3]!, painting: CLUSTERS[3]!, photography: CLUSTERS[3]!, dance: CLUSTERS[3]!, design: CLUSTERS[3]!, writing: CLUSTERS[3]!,
  pottery: CLUSTERS[3]!, 'model making': CLUSTERS[3]!, art: CLUSTERS[3]!, history: CLUSTERS[4]!,
  debate: CLUSTERS[4]!, law: CLUSTERS[4]!,
};
export const clusterOfInterest = (i: string) => CLUSTER_OF[i.trim().toLowerCase()] ?? CLUSTERS[5]!;

export function clusterFor(interests: string[] | undefined) {
  const counts = new Map<string, number>();
  (interests ?? []).forEach((i) => counts.set(clusterOfInterest(i), (counts.get(clusterOfInterest(i)) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** Top 3 career clusters from the student's interests (an AI suggestion, labelled as such). */
export function careerMatches(interests: string[]) {
  const counts = new Map<string, number>();
  interests.forEach((i) => counts.set(clusterOfInterest(i), (counts.get(clusterOfInterest(i)) ?? 0) + 1));
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cluster, n], i) => ({
      cluster,
      fit: Math.min(92, 58 + n * 14 - i * 6),
      why: `Based on interest in ${interests.filter((x) => clusterOfInterest(x) === cluster).join(', ')} from the questionnaire and calls.`,
      source: 'ai_generated' as const,
    }));
}

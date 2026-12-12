/**
 * DEVELOPMENT-ONLY fictional data for the School Admin Portal. Loaded only when VITE_USE_MOCK=true.
 * Extends the CareerSaathi seed (Nexus International School, code 123). Deterministic: the same
 * students, marks and conflicts appear on every load. All people and numbers are fictional.
 */
import { db, INSTITUTION, mockUsers } from './mockData';
import type { Student } from '@/types/student';
import type {
  PortalBanner,
  ActivityEntry,
  Announcement,
  AppNotification,
  Assessment,
  BoardResult,
  ConsentRecord,
  CounsellingNote,
  Exam,
  GradingScale,
  IntegrationConnection,
  IntegrationProvider,
  Invoice,
  MarkEntry,
  MarksSheet,
  MessageTemplate,
  OnboardingState,
  ReportCardImport,
  SchoolClass,
  SchoolProfile,
  StaffMember,
  StudentDocument,
  Subject,
  SyncConflict,
  SyncRun,
  TeacherAssignment,
} from '@/types/admin';

// ------------------------------------------------------------------ helpers

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(123);
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const gauss = () => (rand() + rand() + rand() + rand() - 2) * 1.7;
export const NOW = '2026-12-11T10:00:00.000Z';
const daysAgo = (d: number, h = 10) => new Date(Date.UTC(2026, 11, 11 - d, h, between(0, 59))).toISOString();
const maskMobile = (n: number) => `+91 ••••• ••${String(n).padStart(3, '0').slice(-3)}`;

// ------------------------------------------------------------------ school structure

export const GRADES = ['8', '9', '10', '11', '12'];
export const SECTIONS = ['A', 'B', 'C', 'D'];
const STREAM_BY_SECTION: Record<string, Student['stream']> = { A: 'Science', B: 'Science', C: 'Commerce', D: 'Humanities' };

export const subjects: Subject[] = [
  { id: 'eng', name: 'English', grades: GRADES },
  { id: 'hin', name: 'Hindi', grades: ['8', '9', '10'] },
  { id: 'mat', name: 'Mathematics', grades: GRADES, streams: ['Science', 'Commerce'] },
  { id: 'sci', name: 'Science', grades: ['8', '9', '10'] },
  { id: 'sst', name: 'Social Science', grades: ['8', '9', '10'] },
  { id: 'phy', name: 'Physics', grades: ['11', '12'], streams: ['Science'] },
  { id: 'che', name: 'Chemistry', grades: ['11', '12'], streams: ['Science'] },
  { id: 'bio', name: 'Biology', grades: ['11', '12'], streams: ['Science'] },
  { id: 'acc', name: 'Accountancy', grades: ['11', '12'], streams: ['Commerce'] },
  { id: 'bst', name: 'Business Studies', grades: ['11', '12'], streams: ['Commerce'] },
  { id: 'eco', name: 'Economics', grades: ['11', '12'], streams: ['Commerce', 'Humanities'] },
  { id: 'his', name: 'History', grades: ['11', '12'], streams: ['Humanities'] },
  { id: 'pol', name: 'Political Science', grades: ['11', '12'], streams: ['Humanities'] },
  { id: 'psy', name: 'Psychology', grades: ['11', '12'], streams: ['Humanities'] },
];

export const classes: SchoolClass[] = GRADES.flatMap((g) =>
  SECTIONS.map((s) => ({ id: `${g}-${s}`, grade: g, section: s, stream: Number(g) >= 11 ? STREAM_BY_SECTION[s] : undefined })),
);

export function classOf(s: Pick<Student, 'class' | 'section'>) {
  return `${s.class}-${s.section ?? 'A'}`;
}

export function subjectsForClass(classId: string): Subject[] {
  const c = classes.find((x) => x.id === classId);
  if (!c) return [];
  return subjects.filter((s) => s.grades.includes(c.grade) && (!c.stream || !s.streams || s.streams.includes(c.stream)));
}

// ------------------------------------------------------------------ staff

const staffSeed: [string, string, string, StaffMember['role'], (c: SchoolClass, sub: string) => boolean][] = [
  ['u-teacher-1', 'Kavita Rao', 'teacher@nexus.example', 'instructor', (c, s) => s === 'mat' && c.grade === '10'],
  ['u-t2', 'Suresh Iyer', 'suresh.iyer@nexus.example', 'instructor', (_c, s) => s === 'sci'],
  ['u-t3', 'Anita Desai', 'anita.desai@nexus.example', 'instructor', (c, s) => s === 'eng' && Number(c.grade) <= 10],
  ['u-t4', 'Ramesh Gupta', 'ramesh.gupta@nexus.example', 'instructor', (_c, s) => s === 'hin'],
  ['u-t5', 'Lakshmi Pillai', 'lakshmi.pillai@nexus.example', 'instructor', (_c, s) => s === 'sst'],
  ['u-t6', 'Vikram Singh', 'vikram.singh@nexus.example', 'instructor', (c, s) => s === 'mat' && c.grade !== '10'],
  ['u-t7', 'Neha Joshi', 'neha.joshi@nexus.example', 'instructor', (_c, s) => s === 'phy' || s === 'che'],
  ['u-t8', 'Sameer Kulkarni', 'sameer.kulkarni@nexus.example', 'instructor', (_c, s) => s === 'bio'],
  ['u-t9', 'Deepa Menon', 'deepa.menon@nexus.example', 'instructor', (c, s) => ['acc', 'bst', 'eco'].includes(s) && c.stream === 'Commerce'],
  ['u-t10', 'Arvind Rao', 'arvind.rao@nexus.example', 'instructor', (c, s) => ['his', 'pol', 'psy', 'eco'].includes(s) && c.stream === 'Humanities'],
  ['u-t11', 'Joseph Mathew', 'joseph.mathew@nexus.example', 'instructor', (c, s) => s === 'eng' && Number(c.grade) >= 11],
];

export const staff: StaffMember[] = [
  { id: 'u-staff-1', name: 'Meera Nair', email: 'admin@nexus.example', role: 'institution_admin', status: 'active', assignments: [], lastActiveAt: daysAgo(0) },
  ...staffSeed.map(([id, name, email, role, rule]) => ({
    id,
    name,
    email,
    role,
    status: 'active' as const,
    lastActiveAt: daysAgo(between(0, 6)),
    assignments: classes.flatMap((c) => subjectsForClass(c.id).filter((s) => rule(c, s.id)).map((s) => ({ classId: c.id, subjectId: s.id }))),
  })),
  { id: 'u-counsellor-1', name: 'Farah Khan', email: 'counsellor@nexus.example', role: 'counsellor', status: 'active', assignments: [], lastActiveAt: daysAgo(1) },
  { id: 'u-t12', name: 'Pooja Bhat', email: 'pooja.bhat@nexus.example', role: 'instructor', status: 'invited', assignments: [] },
];

export function assignmentsFor(userId: string): TeacherAssignment[] {
  return staff.find((s) => s.id === userId)?.assignments ?? [];
}

export function teacherFor(classId: string, subjectId: string) {
  return staff.find((s) => s.assignments.some((a) => a.classId === classId && a.subjectId === subjectId));
}

// Extra demo log-ins for the new roles.
mockUsers.push(
  {
    id: 'u-counsellor-1',
    identifier: 'counsellor@nexus.example',
    name: 'Farah Khan',
    email: 'counsellor@nexus.example',
    role: 'counsellor',
    institutionId: INSTITUTION.id,
    institutionName: INSTITUTION.name,
    institutionCode: INSTITUTION.code,
  },
  {
    // Demo of a read-only support session started from the Raahi company panel.
    id: 'u-support-view',
    identifier: 'support-view@nexus.example',
    name: 'Kabir Singh (Raahi support)',
    email: 'support-view@nexus.example',
    role: 'institution_admin',
    institutionId: INSTITUTION.id,
    institutionName: INSTITUTION.name,
    institutionCode: INSTITUTION.code,
    supportSession: { staffName: 'Kabir Singh', reason: 'Ticket 1182: marks not showing for 10-B', endsAt: new Date(Date.now() + 45 * 60000).toISOString() },
  },
);

/** Announcements from Raahi (GET /api/admin/banners). */
export const banners: PortalBanner[] = [
  {
    id: 'an-1',
    level: 'maintenance',
    title: 'Planned maintenance on Sunday.',
    message: 'Raahi will be unavailable from 02:00 to 04:00 IST. Voice calls will not work during this time.',
    endsAt: new Date(Date.now() + 3 * 86400000).toISOString(),
  },
];

// ------------------------------------------------------------------ students

const FEMALE = ['Ananya', 'Diya', 'Ishita', 'Kavya', 'Meher', 'Nandini', 'Pooja', 'Riya', 'Saanvi', 'Tanvi', 'Zoya', 'Aditi', 'Bhavya', 'Charvi', 'Esha', 'Gauri', 'Harini', 'Jahnavi', 'Lavanya', 'Mitali', 'Navya', 'Prerna', 'Sneha', 'Trisha', 'Vaishnavi'];
const MALE = ['Aarav', 'Dev', 'Ishaan', 'Kabir', 'Manav', 'Neil', 'Pranav', 'Rehan', 'Sahil', 'Tejas', 'Vihaan', 'Yash', 'Arnav', 'Dhruv', 'Farhan', 'Harsh', 'Jai', 'Krish', 'Mohit', 'Nikhil', 'Omkar', 'Parth', 'Rudra', 'Siddharth', 'Varun'];
const LAST = ['Agarwal', 'Bose', 'Chatterjee', 'Das', 'Fernandes', 'Ghosh', 'Hegde', 'Iyer', 'Jain', 'Kapoor', 'Kulkarni', 'Mehta', 'Nair', 'Patel', 'Qureshi', 'Reddy', 'Saxena', 'Thomas', 'Verma', 'Wagle', 'Bhat', 'Pillai', 'Shah', 'Malhotra', 'Rao'];
const PARENT_F = ['Sunita', 'Rekha', 'Anjali', 'Shalini', 'Geeta', 'Kiran', 'Meena', 'Nisha'];
const PARENT_M = ['Rajesh', 'Sanjay', 'Anil', 'Prakash', 'Vivek', 'Manoj', 'Ashok', 'Rakesh'];
const INTERESTS = ['Biology', 'Coding', 'Robotics', 'Music', 'Painting', 'Cricket', 'Football', 'Debate', 'Business', 'Writing', 'Photography', 'Dance', 'Chess', 'Environment', 'Space', 'Psychology', 'Law', 'Design', 'Gaming', 'Cooking'];

export const CLUSTERS = ['Health & Life Sciences', 'Engineering & Technology', 'Business & Finance', 'Creative Arts & Design', 'Law & Public Service', 'Education & Social Work'];
const CLUSTER_OF: Record<string, string> = {
  Biology: CLUSTERS[0], Psychology: CLUSTERS[0], Environment: CLUSTERS[0], Cooking: CLUSTERS[3],
  Coding: CLUSTERS[1], Robotics: CLUSTERS[1], Space: CLUSTERS[1], Gaming: CLUSTERS[1], Chess: CLUSTERS[1],
  Business: CLUSTERS[2], Cricket: CLUSTERS[5], Football: CLUSTERS[5],
  Music: CLUSTERS[3], Painting: CLUSTERS[3], Photography: CLUSTERS[3], Dance: CLUSTERS[3], Design: CLUSTERS[3], Writing: CLUSTERS[3],
  Debate: CLUSTERS[4], Law: CLUSTERS[4],
};
export function clusterFor(s: Student) {
  const counts = new Map<string, number>();
  (s.interests ?? []).forEach((i) => counts.set(CLUSTER_OF[i] ?? CLUSTERS[5], (counts.get(CLUSTER_OF[i] ?? CLUSTERS[5]) ?? 0) + 1));
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function weighted<T extends string>(pairs: [T, number][]): T {
  const r = rand();
  let acc = 0;
  for (const [v, w] of pairs) {
    acc += w;
    if (r < acc) return v;
  }
  return pairs[pairs.length - 1][0];
}

function adminFields(s: Student, i: number, female: boolean): Student {
  const last = s.name.split(' ').slice(-1)[0];
  const parent = female ? pick(PARENT_F) : pick(PARENT_M);
  const birthYear = 2026 - (Number(s.class) + 5) - (rand() < 0.5 ? 1 : 0);
  const assessment = weighted<NonNullable<Student['assessmentStatus']>>([['completed', 0.6], ['in_progress', 0.15], ['assigned', 0.15], ['not_assigned', 0.1]]);
  return {
    ...s,
    admissionNo: s.studentCode,
    dob: `${birthYear}-${String(between(1, 12)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}`,
    gender: female ? 'female' : 'male',
    stream: Number(s.class) >= 11 ? STREAM_BY_SECTION[s.section ?? 'A'] : undefined,
    guardianName: `${parent} ${last}`,
    guardianMobile: maskMobile(400 + i * 7),
    guardianEmail: `${parent.toLowerCase()}.${last.toLowerCase().replace(/[^a-z]/g, '')}@example.com`,
    consentStatus: weighted<NonNullable<Student['consentStatus']>>([['accepted', 0.72], ['sent', 0.12], ['declined', 0.06], ['not_sent', 0.1]]),
    assessmentStatus: assessment,
    profileStatus: s.profileStatus ?? (assessment === 'completed' ? 'completed' : assessment === 'in_progress' ? 'in_progress' : 'not_started'),
    dataSource: weighted<NonNullable<Student['dataSource']>>([['synced', 0.85], ['imported', 0.1], ['manual', 0.05]]),
  };
}

// Enrich the original CareerSaathi students, add Ryan D'Souza from docs/seed-data.json, then fill classes.
const FEMALE_EXISTING = new Set(['Aisha Sharma', 'Fatima Khan', 'Priya Kamath']);
db.students.forEach((s, i) => Object.assign(s, adminFields(s, i, FEMALE_EXISTING.has(s.name))));
const aisha = db.students.find((s) => s.studentId === '1230024');
if (aisha) Object.assign(aisha, { consentStatus: 'accepted', assessmentStatus: 'completed', dataSource: 'synced', dob: '2011-04-12', guardianName: 'Sunita Sharma' });

const base = (code: string, name: string, cls: string, section: string): Student => ({
  studentId: `123${code}`,
  institutionId: INSTITUTION.id,
  institutionCode: INSTITUTION.code,
  studentCode: code,
  institutionName: INSTITUTION.name,
  name,
  class: cls,
  section,
  registeredMobile: maskMobile(Number(code)),
  preferredLanguage: rand() < 0.8 ? 'English' : pick(['Hindi', 'Kannada', 'Marathi']),
  profileStatus: undefined as unknown as Student['profileStatus'],
  profileCompletion: 0,
  interests: [],
  sessionCount: 0,
  createdAt: '2026-08-01T09:00:00.000Z',
});

if (!db.students.some((s) => s.studentId === '1230085')) {
  db.students.push(
    adminFields(
      { ...base('0085', "Ryan D'Souza", '10', 'B'), profileStatus: 'in_progress', profileCompletion: 70, interests: ['Coding', 'Football', 'Music'], createdAt: '2026-11-02T09:00:00.000Z' },
      6,
      false,
    ),
  );
}

let code = 100;
let nameIdx = 0;
for (const c of classes) {
  const target = c.id === '10-A' ? 40 : between(5, 7);
  const have = db.students.filter((s) => classOf(s) === c.id).length;
  for (let k = have; k < target; k++) {
    const female = nameIdx % 2 === 0;
    const first = (female ? FEMALE : MALE)[Math.floor(nameIdx / 2) % 25];
    const last = LAST[(nameIdx * 7 + 3) % LAST.length];
    nameIdx++;
    const sc = String(code++).padStart(4, '0');
    const interests = [...new Set([pick(INTERESTS), pick(INTERESTS), pick(INTERESTS)])];
    const s = adminFields({ ...base(sc, `${first} ${last}`, c.grade, c.section), interests }, code, female);
    s.profileCompletion = s.profileStatus === 'completed' ? 100 : s.profileStatus === 'in_progress' ? between(30, 80) : 0;
    db.students.push(s);
  }
}
// The last few generated students are deliberately incomplete so "missing data" states can be shown.
db.students.filter((s) => s.class === '9' && s.section === 'D').slice(0, 2).forEach((s) => Object.assign(s, { consentStatus: 'not_sent', dataSource: 'manual' }));
classes.forEach((c) => (c.studentCount = db.students.filter((s) => classOf(s) === c.id).length));
classes.forEach((c) => {
  const t = teacherFor(c.id, 'eng') ?? teacherFor(c.id, 'mat');
  c.classTeacherId = c.id.startsWith('10-') ? 'u-teacher-1' : t?.id;
});

// ------------------------------------------------------------------ exams & grading

const STD = [{ id: 'th', label: 'Theory', max: 80 }, { id: 'in', label: 'Internal', max: 20 }];
export const exams: Exam[] = [
  { id: 'ex-fn-2526', name: 'Final 2025–26', kind: 'final', academicYear: '2025-26', grades: GRADES, startDate: '2026-03-02', endDate: '2026-03-18', maxMarks: 100, passMarks: 33, components: STD, source: 'imported' },
  { id: 'ex-ut1-2627', name: 'Unit Test 1', kind: 'unit_test', academicYear: '2026-27', grades: GRADES, startDate: '2026-07-20', endDate: '2026-07-25', maxMarks: 25, passMarks: 9, components: [{ id: 'th', label: 'Written', max: 25 }], source: 'synced' },
  { id: 'ex-hy-2627', name: 'Half-Yearly', kind: 'half_yearly', academicYear: '2026-27', grades: GRADES, startDate: '2026-11-23', endDate: '2026-12-04', maxMarks: 100, passMarks: 33, components: STD, source: 'synced' },
  { id: 'ex-pb-2627', name: 'Pre-Board', kind: 'pre_board', academicYear: '2026-27', grades: ['10', '12'], startDate: '2027-01-11', endDate: '2027-01-22', maxMarks: 100, passMarks: 33, components: STD, source: 'manual' },
  { id: 'ex-fn-2627', name: 'Final', kind: 'final', academicYear: '2026-27', grades: ['8', '9', '11'], startDate: '2027-03-01', endDate: '2027-03-16', maxMarks: 100, passMarks: 33, components: STD, source: 'manual' },
];
export const CURRENT_EXAM = 'ex-hy-2627';

export const gradingPresets: Record<'CBSE' | 'ICSE' | 'State', GradingScale> = {
  CBSE: {
    id: 'scale-cbse', name: 'CBSE 9-point', preset: 'CBSE', bands: [
      { grade: 'A1', min: 91, max: 100, point: 10 }, { grade: 'A2', min: 81, max: 90, point: 9 },
      { grade: 'B1', min: 71, max: 80, point: 8 }, { grade: 'B2', min: 61, max: 70, point: 7 },
      { grade: 'C1', min: 51, max: 60, point: 6 }, { grade: 'C2', min: 41, max: 50, point: 5 },
      { grade: 'D', min: 33, max: 40, point: 4 }, { grade: 'E', min: 0, max: 32, remark: 'Needs improvement' },
    ],
  },
  ICSE: {
    id: 'scale-icse', name: 'ICSE (approximate)', preset: 'ICSE', bands: [
      { grade: 'A+', min: 90, max: 100 }, { grade: 'A', min: 80, max: 89 }, { grade: 'B+', min: 70, max: 79 },
      { grade: 'B', min: 60, max: 69 }, { grade: 'C', min: 50, max: 59 }, { grade: 'D', min: 40, max: 49 },
      { grade: 'E', min: 0, max: 39, remark: 'Needs improvement' },
    ],
  },
  State: {
    id: 'scale-state', name: 'State board (approximate)', preset: 'State', bands: [
      { grade: 'Distinction', min: 75, max: 100 }, { grade: 'First class', min: 60, max: 74 },
      { grade: 'Second class', min: 50, max: 59 }, { grade: 'Pass', min: 35, max: 49 }, { grade: 'Fail', min: 0, max: 34 },
    ],
  },
};
export const admin = {
  scale: structuredClone(gradingPresets.CBSE) as GradingScale,
};

export function gradeFor(pct: number | null | undefined, scale = admin.scale) {
  if (pct == null) return undefined;
  return scale.bands.find((b) => pct >= b.min && pct <= b.max)?.grade;
}

// ------------------------------------------------------------------ marks

/** key: examId|subjectId|studentId */
export const marks = new Map<string, MarkEntry>();
export const markKey = (examId: string, subjectId: string, studentId: string) => `${examId}|${subjectId}|${studentId}`;

const ability = new Map<string, number>();
const subjectSkill = new Map<string, number>();
db.students.forEach((s) => ability.set(s.studentId, clamp(68 + gauss() * 10, 38, 95)));
ability.set('1230024', 84);

function score(studentId: string, subjectId: string, examShift: number) {
  const k = `${studentId}|${subjectId}`;
  if (!subjectSkill.has(k)) subjectSkill.set(k, gauss() * 7);
  if (studentId === '1230024') subjectSkill.set(k, subjectId === 'mat' ? -6 : subjectId === 'sci' ? 8 : 3);
  return clamp(Math.round((ability.get(studentId) ?? 65) + subjectSkill.get(k)! + examShift + gauss() * 3), 12, 100);
}

function fillEntry(exam: Exam, subjectId: string, studentId: string, source: MarkEntry['source'], by: string, shift: number) {
  const pct = score(studentId, subjectId, shift);
  const comps: Record<string, number | null> = {};
  exam.components.forEach((c) => (comps[c.id] = Math.round((pct / 100) * c.max)));
  const absent = rand() < 0.012;
  marks.set(markKey(exam.id, subjectId, studentId), {
    studentId,
    components: absent ? Object.fromEntries(exam.components.map((c) => [c.id, null])) : comps,
    code: absent ? 'AB' : null,
    source,
    updatedAt: exam.endDate,
    updatedBy: by,
  });
}

export const sheets: MarksSheet[] = [];

function studentsIn(classId: string) {
  return db.students.filter((s) => classOf(s) === classId && !s.archived);
}

for (const exam of exams) {
  if (exam.startDate > '2026-12-11') {
    // Future exams: sheets exist, nothing entered yet.
    for (const c of classes.filter((x) => exam.grades.includes(x.grade)))
      for (const sub of subjectsForClass(c.id)) {
        const t = teacherFor(c.id, sub.id);
        sheets.push({ id: `${exam.id}~${c.id}~${sub.id}`, examId: exam.id, examName: exam.name, classId: c.id, subjectId: sub.id, subjectName: sub.name, teacherId: t?.id, teacherName: t?.name, status: 'not_started', entered: 0, total: studentsIn(c.id).length, source: 'manual' });
      }
    continue;
  }
  const shift = exam.id === 'ex-fn-2526' ? -4 : exam.id === 'ex-ut1-2627' ? -1 : 1;
  for (const c of classes) {
    for (const sub of subjectsForClass(c.id)) {
      const roster = studentsIn(c.id);
      const t = teacherFor(c.id, sub.id);
      let status: MarksSheet['status'] = 'locked';
      let source: MarksSheet['source'] = exam.id === 'ex-fn-2526' ? 'imported' : 'synced';
      let fillCount = roster.length;
      if (exam.id === CURRENT_EXAM) {
        status = weighted([['approved', 0.22], ['submitted', 0.25], ['in_progress', 0.35], ['not_started', 0.18]]);
        if (c.id === '10-A' && sub.id === 'mat') status = 'in_progress';
        if (c.id === '10-B' && sub.id === 'mat') status = 'submitted';
        if (c.id === '10-C' && sub.id === 'mat') status = 'not_started';
        if (c.id === '10-D' && sub.id === 'mat') status = 'in_progress';
        source = status === 'approved' && rand() < 0.5 ? 'synced' : 'manual';
        fillCount = status === 'not_started' ? 0 : status === 'in_progress' ? Math.floor(roster.length * (0.4 + rand() * 0.5)) : roster.length;
        if (c.id === '10-A' && sub.id === 'mat') fillCount = 32;
      }
      roster.slice(0, fillCount).forEach((s) => fillEntry(exam, sub.id, s.studentId, source, t?.name ?? 'Nexus School ERP', shift));
      sheets.push({
        id: `${exam.id}~${c.id}~${sub.id}`, examId: exam.id, examName: exam.name, classId: c.id, subjectId: sub.id, subjectName: sub.name,
        teacherId: t?.id, teacherName: t?.name, status, entered: fillCount, total: roster.length, source,
        updatedAt: fillCount ? daysAgo(between(0, 5)) : undefined,
        submittedAt: ['submitted', 'approved', 'locked'].includes(status) ? daysAgo(between(1, 4)) : undefined,
        lockedAt: status === 'locked' ? (exam.endDate ?? exam.startDate) : undefined,
      });
    }
  }
}

// ------------------------------------------------------------------ integrations

export const providers: IntegrationProvider[] = [
  { id: 'rest-erp', name: 'School ERP (REST API)', description: 'Most school management systems that offer an API key. Read-only by default.', auth: 'api_key', supports: ['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance', 'report_cards'], realtime: true },
  { id: 'oauth-suite', name: 'Cloud school suite (sign in)', description: 'Sign in with your school account and approve access. No keys to copy.', auth: 'oauth', supports: ['students', 'classes', 'teachers', 'subjects', 'attendance'], realtime: false },
  { id: 'oneroster', name: 'OneRoster CSV / API', description: 'Open standard used by many student information systems.', auth: 'api_key', supports: ['students', 'classes', 'teachers', 'subjects', 'marks'], realtime: false },
  { id: 'custom-api', name: 'Other / Custom API', description: 'Your vendor gives us an API address and key; we map the fields with you.', auth: 'api_key', supports: ['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance', 'report_cards'], realtime: false },
  { id: 'file-folder', name: 'Scheduled file sync (shared folder)', description: 'Your system drops a nightly Excel/CSV export into a shared folder. No API needed.', auth: 'file', supports: ['students', 'classes', 'marks', 'attendance'], realtime: false },
  { id: 'file-email', name: 'Scheduled file sync (email inbox)', description: 'Email the nightly export to a private Raahi inbox for your school.', auth: 'file', supports: ['students', 'classes', 'marks'], realtime: false },
];

const ROMAN: Record<string, string> = { '8': 'VIII', '9': 'IX', '10': 'X', '11': 'XI', '12': 'XII' };
export const remoteClassFor = (id: string) => `${ROMAN[id.split('-')[0]]}-${id.split('-')[1]}`;

export const integration: { connection: IntegrationConnection | null } = {
  connection: {
    id: 'conn-1',
    providerId: 'rest-erp',
    providerName: 'School ERP (REST API)',
    displayName: 'Nexus School ERP',
    status: 'connected',
    connectedAt: '2026-08-01T09:30:00.000Z',
    connectedBy: 'Meera Nair',
    entities: ['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance'],
    direction: 'read_only',
    frequency: 'daily',
    lastSyncAt: '2026-12-11T02:00:00.000Z',
    lastSyncStatus: 'partial',
    nextSyncAt: '2026-12-12T02:00:00.000Z',
    classMap: Object.fromEntries(classes.map((c) => [remoteClassFor(c.id), c.id])),
    fieldMap: { adm_no: 'admissionNo', full_name: 'name', cls: 'class', sec: 'section', dob: 'dob', guardian_name: 'guardianName', guardian_phone: 'guardianMobile' },
    handlesPromotion: false,
  },
};

export const syncRuns: SyncRun[] = Array.from({ length: 14 }, (_, i) => {
  const failed = i === 0 ? 3 : i === 5 ? 1 : 0;
  return {
    id: `run-${14 - i}`,
    startedAt: daysAgo(i, 2),
    finishedAt: daysAgo(i, 2),
    trigger: i === 3 ? 'manual' : 'scheduled',
    added: i === 13 ? 152 : between(0, 2),
    updated: i === 13 ? 0 : between(3, 40),
    skipped: between(0, 4),
    failed,
    conflicts: i === 0 ? 9 : i === 1 ? 4 : i === 2 ? 1 : 0,
    errors: failed
      ? [
          { record: 'adm_no 0999', message: 'Student 0999 exists in the school system but its class "XI-E" is not mapped to a Raahi class.' },
          ...(failed > 1 ? [{ record: 'adm_no 0412', message: 'Date of birth "31/02/2010" is not a real date.' }, { record: 'adm_no 0415', message: 'Guardian phone "98450" is too short (10 digits needed).' }] : []),
        ]
      : [],
  };
});

const tenA = studentsIn('10-A');
export const conflicts: SyncConflict[] = [
  ...tenA.slice(2, 10).map((s, i): SyncConflict => {
    const e = marks.get(markKey(CURRENT_EXAM, 'mat', s.studentId));
    const ours = e?.components.th ?? 60;
    return {
      id: `cf-${i + 1}`, studentId: s.studentId, studentName: s.name, classId: '10-A', type: 'marks', field: 'marks.th',
      label: 'Mathematics · Half-Yearly · Theory', subjectId: 'mat', examId: CURRENT_EXAM,
      raahiValue: String(ours), raahiChangedBy: 'Kavita Rao (teacher)', raahiChangedAt: daysAgo(1, 9),
      schoolValue: String(clamp(ours + (i % 2 ? 4 : -3), 0, 80)), schoolChangedBy: 'ERP: exam cell', schoolChangedAt: daysAgo(0, 1),
      status: 'open',
    };
  }),
  ...db.students.filter((s) => ['11', '12'].includes(s.class)).slice(0, 3).map((s, i): SyncConflict => ({
    id: `cf-p${i}`, studentId: s.studentId, studentName: s.name, classId: classOf(s), type: 'contact', field: 'guardianMobile', label: 'Guardian phone',
    raahiValue: s.guardianMobile ?? '', raahiChangedBy: 'Meera Nair (admin)', raahiChangedAt: daysAgo(6),
    schoolValue: maskMobile(700 + i * 13), schoolChangedBy: 'ERP: front office', schoolChangedAt: daysAgo(1, 1),
    status: 'open',
  })),
  {
    id: 'cf-n1', studentId: '1230024', studentName: 'Aisha Sharma', classId: '10-A', type: 'profile', field: 'name', label: 'Student name',
    raahiValue: 'Aisha Sharma', raahiChangedBy: 'Aisha Sharma (student profile)', raahiChangedAt: daysAgo(20),
    schoolValue: 'Ayesha Sharma', schoolChangedBy: 'ERP: admissions', schoolChangedAt: daysAgo(2, 1), status: 'open',
  },
  {
    id: 'cf-d1', studentId: '1230042', studentName: 'Arjun Shetty', classId: '10-B', type: 'profile', field: 'dob', label: 'Date of birth',
    raahiValue: '2011-06-14', raahiChangedBy: 'Meera Nair (admin)', raahiChangedAt: daysAgo(30),
    schoolValue: '2011-06-04', schoolChangedBy: 'ERP: admissions', schoolChangedAt: daysAgo(2, 1), status: 'open',
  },
];

// ------------------------------------------------------------------ documents, report-card imports, board results

const DOC_TYPES: StudentDocument['type'][] = ['report_card', 'marksheet', 'id_proof', 'certificate', 'medical'];
export const documents: StudentDocument[] = [];
db.students.slice(0, 70).forEach((s, i) => {
  documents.push({ id: `doc-${i}-rc`, studentId: s.studentId, studentName: s.name, fileName: `${s.studentCode}_reportcard_2025-26.pdf`, type: 'report_card', year: '2025-26', sizeKb: between(180, 640), mime: 'application/pdf', uploadedAt: daysAgo(between(40, 90)), uploadedBy: 'Meera Nair', source: 'imported', matched: true });
  if (i % 3 === 0) {
    const type = DOC_TYPES[2 + (i % 3)];
    documents.push({ id: `doc-${i}-x`, studentId: s.studentId, studentName: s.name, fileName: `${s.studentCode}_${type}.${i % 2 ? 'jpg' : 'pdf'}`, type, year: '2026-27', sizeKb: between(90, 900), mime: i % 2 ? 'image/jpeg' : 'application/pdf', uploadedAt: daysAgo(between(2, 40)), uploadedBy: 'Meera Nair', source: 'manual', matched: true });
  }
});
documents.push(
  { id: 'doc-u1', fileName: 'scan_0012.pdf', type: 'other', year: '2026-27', sizeKb: 412, mime: 'application/pdf', uploadedAt: daysAgo(1), uploadedBy: 'Meera Nair', source: 'imported', matched: false },
  { id: 'doc-u2', fileName: '10A_marks_page3.jpg', type: 'report_card', year: '2026-27', sizeKb: 1290, mime: 'image/jpeg', uploadedAt: daysAgo(1), uploadedBy: 'Meera Nair', source: 'imported', matched: false },
  { id: 'doc-u3', fileName: '0999_marksheet.pdf', type: 'marksheet', year: '2025-26', sizeKb: 233, mime: 'application/pdf', uploadedAt: daysAgo(1), uploadedBy: 'Meera Nair', source: 'imported', matched: false },
  { id: 'doc-u4', fileName: 'IMG_2231.jpg', type: 'other', year: '2026-27', sizeKb: 2048, mime: 'image/jpeg', uploadedAt: daysAgo(0), uploadedBy: 'Meera Nair', source: 'imported', matched: false },
);

export const reportCardImports: ReportCardImport[] = db.students
  .filter((s) => s.class === '9')
  .slice(0, 7)
  .map((s, i) => ({
    id: `rci-${i}`,
    fileName: i === 6 ? 'reportcard_scan_7.pdf' : `${s.studentCode}_reportcard_UT1.pdf`,
    studentId: i === 6 ? undefined : s.studentId,
    studentName: i === 6 ? undefined : s.name,
    matchedBy: i === 6 ? undefined : i === 4 ? 'document' : 'filename',
    examId: 'ex-ut1-2627',
    status: i === 6 ? 'unmatched' : 'needs_review',
    uploadedAt: daysAgo(0, 8),
    fields: subjectsForClass(classOf(s)).map((sub, k) => ({
      subject: sub.name,
      marks: (i + k) % 9 === 3 ? null : clamp(Math.round(score(s.studentId, sub.id, 0) / 4), 4, 25),
      max: 25,
      confidence: (i + k) % 5 === 2 ? 0.62 + rand() * 0.15 : 0.9 + rand() * 0.09,
    })),
  }));

export const boardResults: BoardResult[] = db.students
  .filter((s) => ['11', '12'].includes(s.class))
  .slice(0, 12)
  .map((s, i) => ({
    id: `br-${i}`, studentId: s.studentId, studentName: s.name, board: 'CBSE', year: s.class === '11' ? '2026' : '2025',
    rollNo: String(21_400_000 + i * 137), percentage: Math.round((ability.get(s.studentId) ?? 70) * 10 + gauss() * 20) / 10,
    fileName: `${s.studentCode}_class10_marksheet.pdf`, uploadedAt: daysAgo(between(30, 120)), source: i % 4 === 0 ? 'manual' : 'imported',
  }));

/** studentId → published state for the current exam. */
export const published = new Map<string, { channel: 'link' | 'sms' | 'whatsapp' | 'email'; at: string; viewed: boolean }>();

// ------------------------------------------------------------------ consent, assessments, counselling, comms

export const consentLog = new Map<string, Pick<ConsentRecord, 'channel' | 'sentAt' | 'respondedAt' | 'reminders'>>();
db.students.forEach((s) => {
  if (s.consentStatus === 'not_sent') return;
  consentLog.set(s.studentId, {
    channel: pick(['sms', 'whatsapp', 'email'] as const),
    sentAt: daysAgo(between(20, 60)),
    respondedAt: s.consentStatus === 'sent' ? undefined : daysAgo(between(5, 19)),
    reminders: s.consentStatus === 'sent' ? between(0, 2) : 0,
  });
});

export const assessments: Assessment[] = [
  { id: 'as-1', name: 'Interest Explorer', description: 'A 15-minute look at what students enjoy and why. Feeds career matches.', durationMin: 15, audience: { grades: ['8', '9', '10'], sections: SECTIONS }, dueDate: '2026-12-20', assigned: 0, completed: 0, inProgress: 0, createdAt: daysAgo(40) },
  { id: 'as-2', name: 'Aptitude Snapshot', description: 'Short reasoning, numeracy and verbal puzzles. Not a test of school marks.', durationMin: 25, audience: { grades: ['10', '11', '12'], sections: SECTIONS }, dueDate: '2027-01-15', assigned: 0, completed: 0, inProgress: 0, createdAt: daysAgo(20) },
  { id: 'as-3', name: 'Work Values', description: 'What matters to the student in future work: helping people, creativity, security…', durationMin: 10, audience: { grades: ['11', '12'], sections: SECTIONS }, dueDate: '2027-01-31', assigned: 0, completed: 0, inProgress: 0, createdAt: daysAgo(5) },
];

export const counsellingNotes: CounsellingNote[] = [
  { id: 'cn-1', studentId: '1230024', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Aisha is torn between medicine and music. Suggested she talk to the school doctor and the music teacher before her next call. Maths marks dipped this term; worth watching but not alarming.', createdAt: daysAgo(10), followUp: { due: '2026-12-18', done: false } },
  { id: 'cn-2', studentId: '1230024', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Parents attended PTM; supportive of exploring biotech.', createdAt: daysAgo(25) },
  { id: 'cn-3', studentId: '1230031', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Rahul wants commerce but is in the Science stream. Discuss stream change options with the admin before Final exams.', createdAt: daysAgo(4), followUp: { due: '2026-12-14', done: false } },
  { id: 'cn-4', studentId: '1230078', authorName: 'Meera Nair', authorRole: 'institution_admin', text: 'Profile half complete. Reminded class teacher to give time in the computer lab.', createdAt: daysAgo(8), followUp: { due: '2026-12-09', done: true } },
];

export const announcements: Announcement[] = [
  { id: 'an-1', title: 'Half-Yearly report cards next week', body: 'Report cards for the Half-Yearly exams will be shared on the portal by 18 December.', audience: { grades: GRADES, sections: SECTIONS }, channels: ['portal', 'whatsapp'], sentAt: daysAgo(1), sentBy: 'Meera Nair', recipients: 0 },
  { id: 'an-2', title: 'Interest Explorer due 20 Dec', body: 'Students of Grades 8–10, please finish the Interest Explorer in the computer lab period.', audience: { grades: ['8', '9', '10'], sections: SECTIONS }, channels: ['portal', 'sms'], sentAt: daysAgo(6), sentBy: 'Farah Khan', recipients: 0 },
  { id: 'an-3', title: 'Stream selection talk for Grade 10', body: 'A talk on choosing Science, Commerce or Humanities on Friday in the auditorium.', audience: { grades: ['10'], sections: SECTIONS }, channels: ['portal', 'email'], sentAt: daysAgo(14), sentBy: 'Meera Nair', recipients: 0 },
];
announcements.forEach((a) => (a.recipients = db.students.filter((s) => a.audience.grades.includes(s.class) && a.audience.sections.includes(s.section ?? '')).length));

export const templates: MessageTemplate[] = [
  { id: 'tp-1', name: 'Consent request', channel: 'sms', body: 'Dear {guardian}, {school} uses Raahi for career guidance. Please review and give consent for {student}: {link}' },
  { id: 'tp-2', name: 'Report card published', channel: 'whatsapp', body: 'Dear {guardian}, the {exam} report card for {student} is ready. View securely: {link}' },
  { id: 'tp-3', name: 'Assessment reminder', channel: 'sms', body: 'Reminder: {student} has not finished the {assessment}. Due {date}.' },
  { id: 'tp-4', name: 'Parent-teacher meeting', channel: 'email', body: 'Dear {guardian}, you are invited to the parent-teacher meeting on {date} at {time}.' },
];

export const activity: ActivityEntry[] = [
  { id: 'ac-1', at: '2026-12-11T02:00:00.000Z', actorName: 'Nexus School ERP', actorRole: 'system', category: 'sync', action: 'Daily sync finished: 2 added, 31 updated, 3 failed, 9 conflicts waiting', target: 'Integrations' },
  { id: 'ac-2', at: daysAgo(0, 8), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'documents', action: 'Uploaded 4 files; 4 could not be matched to a student', target: 'Documents' },
  { id: 'ac-3', at: daysAgo(1, 15), actorName: 'Kavita Rao', actorRole: 'instructor', category: 'marks', action: 'Entered 6 marks', target: '10-A Mathematics · Half-Yearly' },
  { id: 'ac-4', at: daysAgo(1, 11), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'marks', action: 'Approved marks', target: '9-B English · Half-Yearly' },
  { id: 'ac-5', at: daysAgo(2, 12), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'marks', action: 'Edited locked mark 18 → 20', target: 'Unit Test 1 · 8-C Hindi · Aarav Bose', reason: 'Re-totalling request approved by principal' },
  { id: 'ac-6', at: daysAgo(2, 9), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'consent', action: 'Sent consent requests by WhatsApp to 14 guardians', target: 'Grade 9' },
  { id: 'ac-7', at: daysAgo(3, 10), actorName: 'Farah Khan', actorRole: 'counsellor', category: 'students', action: 'Added a counselling note', target: 'Rahul Menon' },
  { id: 'ac-8', at: daysAgo(4, 16), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'integrations', action: 'Kept Raahi value for 2 conflicts', target: 'Guardian phone' },
  { id: 'ac-9', at: daysAgo(5, 9), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'settings', action: 'Invited Pooja Bhat as Teacher', target: 'Staff & roles' },
  { id: 'ac-10', at: daysAgo(6, 10), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'auth', action: 'Signed in with one-time code and 2-step check' },
  { id: 'ac-11', at: daysAgo(8, 11), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'students', action: 'Imported 6 students from Excel (5 added, 1 updated)', target: 'Student upload' },
  { id: 'ac-12', at: daysAgo(12, 10), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'marks', action: 'Locked all Unit Test 1 marks', target: 'Unit Test 1' },
];

export const notifications: AppNotification[] = [
  { id: 'nt-1', title: '14 sync conflicts need review', body: 'The school system and Raahi disagree on some marks and contacts. Nothing has been overwritten.', at: '2026-12-11T02:01:00.000Z', read: false, link: '/institution/integrations/conflicts' },
  { id: 'nt-2', title: '10-B Mathematics submitted', body: 'Kavita Rao submitted Half-Yearly marks for review.', at: daysAgo(1, 14), read: false, link: '/institution/marks' },
  { id: 'nt-3', title: '4 documents could not be matched', body: 'Match them to students so they appear in their vaults.', at: daysAgo(0, 8), read: false, link: '/institution/documents?view=unmatched' },
  { id: 'nt-4', title: 'Consent declined', body: 'A guardian in Grade 11 declined consent.', at: daysAgo(3), read: true, link: '/institution/consent?status=declined' },
];

export const profile: SchoolProfile = {
  id: INSTITUTION.id,
  name: INSTITUTION.name,
  code: INSTITUTION.code,
  board: 'CBSE',
  address: '14, Lakeview Road, Indiranagar',
  city: 'Bengaluru',
  state: 'Karnataka',
  principalName: 'Dr. Sunil Menon',
  phone: '+91 ••••• ••120',
  academicYear: '2026-27',
  grades: GRADES,
  brandColor: '#0e8a83',
  reportCard: { showRank: false, showAttendance: true, showRemarks: true, signatureName: 'Dr. Sunil Menon' },
  plan: { name: 'School Plus', seats: 250, used: 0, renewsOn: '2027-05-31' },
  onboardingComplete: true,
  // Set by the Raahi company panel (plan + overrides).
  features: ['voice_calls', 'phone_calls', 'integrations', 'report_card_reading', 'whatsapp', 'sms', 'assessments', 'analytics'],
  limits: { seats: 250, voiceMinutes: 15000, staffAccounts: 150, storageGb: 250 },
  subscriptionStatus: 'active',
};

export const invoices: Invoice[] = [
  { id: 'inv-3', number: 'RH-2026-0142', date: '2026-06-01', amount: 125000, status: 'paid' },
  { id: 'inv-2', number: 'RH-2025-0098', date: '2025-06-01', amount: 98000, status: 'paid' },
];

export const onboarding: OnboardingState = {
  step: 6,
  completed: true,
  school: { name: profile.name, city: profile.city ?? '', state: profile.state ?? '', principalName: profile.principalName ?? '', phone: '' },
  board: 'CBSE',
  grades: GRADES,
  sections: Object.fromEntries(GRADES.map((g) => [g, SECTIONS])),
  subjects: Object.fromEntries(GRADES.map((g) => [g, subjects.filter((s) => s.grades.includes(g)).map((s) => s.name)])),
  invites: [],
  integration: { providerId: 'rest-erp', skipped: false },
  studentsUploaded: true,
};

/** Saved column mappings per import type ("remembered for next time"). */
export const savedMappings: Record<string, Record<string, string>> = {};

/** Per-student attendance for report cards. */
export const attendance = new Map(db.students.map((s) => [s.studentId, between(82, 99)]));

export { studentsIn };

export const bookings: import('@/types/admin').CounsellingBooking[] = [
  { id: 'bk-1', studentId: '1230024', studentName: 'Aisha Sharma', classId: '10-A', at: '2026-12-14T05:30:00.000Z', mode: 'in_person', withName: 'Farah Khan', purpose: 'Follow up on medicine vs music', status: 'scheduled' },
  { id: 'bk-2', studentId: '1230031', studentName: 'Rahul Menon', classId: '11-B', at: '2026-12-12T07:00:00.000Z', mode: 'in_person', withName: 'Farah Khan', purpose: 'Stream change discussion', status: 'scheduled' },
  { id: 'bk-3', studentId: '1230078', studentName: 'Priya Kamath', classId: '11-A', at: '2026-12-16T06:00:00.000Z', mode: 'voice_ai', withName: 'CareerSaathi voice AI', purpose: 'Finish profile', status: 'scheduled' },
  { id: 'bk-4', studentId: '1230085', studentName: "Ryan D'Souza", classId: '10-B', at: '2026-12-04T06:00:00.000Z', mode: 'phone', withName: 'Farah Khan', purpose: 'Check-in after first call', status: 'done' },
];

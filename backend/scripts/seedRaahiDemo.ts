/**
 * Raahi School Admin Portal demo data for Nexus International School (code 123), generated the same
 * way as the frontend mock (frontend/src/services/mock/adminData.ts): ≈150 students across grades
 * 8–12, 14 subjects, 5 exams with marks, staff with class/subject assignments, consent, assessments,
 * counselling notes, documents, a connected (demo) school system with sync conflicts, and two more
 * schools for the Raahi team view. Deterministic: the same data on every run. Fictional people only.
 */
import type { Types } from 'mongoose';
import { isProduction } from '../src/config/environment';
import {
  ActivityEntryModel,
  AnnouncementModel,
  AssessmentAssignmentModel,
  AssessmentModel,
  BoardResultModel,
  ConsentRecordModel,
  CounsellingBookingModel,
  CounsellingNoteModel,
  ExamModel,
  InstitutionModel,
  IntegrationConnectionModel,
  InvoiceModel,
  MarkEntryModel,
  MarksSheetModel,
  MessageTemplateModel,
  NotificationModel,
  ReportCardImportModel,
  SchoolClassModel,
  StudentDocumentModel,
  StudentInterestModel,
  StudentModel,
  SubjectModel,
  SyncConflictModel,
  SyncRunModel,
  UserModel,
} from '../src/models';
import { GRADING_PRESETS } from '../src/services/admin/common';
import { syncAcademicRecords } from '../src/services/admin/marksService';
import { remoteClassFor } from '../src/services/admin/integrations/adapters';
import { createInvite } from '../src/services/staffAuthService';

// ---------------------------------------------------------------- deterministic helpers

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
const pick = <T>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)]!;
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const gauss = () => (rand() + rand() + rand() + rand() - 2) * 1.7;
const daysAgo = (d: number, h = 10) => {
  const t = new Date();
  t.setUTCDate(t.getUTCDate() - d);
  t.setUTCHours(h, between(0, 59), 0, 0);
  return t;
};
function weighted<T extends string>(pairs: [T, number][]): T {
  const r = rand();
  let acc = 0;
  for (const [v, w] of pairs) {
    acc += w;
    if (r < acc) return v;
  }
  return pairs[pairs.length - 1]![0];
}
/** Fictional placeholder: +91 followed by zeros. Not a real subscriber number. */
const fakeMobile = (n: number) => `+9100000${String(n).padStart(5, '0')}`;

// ---------------------------------------------------------------- structure

const GRADES = ['8', '9', '10', '11', '12'];
const SECTIONS = ['A', 'B', 'C', 'D'];
const STREAM_BY_SECTION: Record<string, 'Science' | 'Commerce' | 'Humanities'> = { A: 'Science', B: 'Science', C: 'Commerce', D: 'Humanities' };

const SUBJECTS = [
  { key: 'eng', name: 'English', grades: GRADES },
  { key: 'hin', name: 'Hindi', grades: ['8', '9', '10'] },
  { key: 'mat', name: 'Mathematics', grades: GRADES, streams: ['Science', 'Commerce'] },
  { key: 'sci', name: 'Science', grades: ['8', '9', '10'] },
  { key: 'sst', name: 'Social Science', grades: ['8', '9', '10'] },
  { key: 'phy', name: 'Physics', grades: ['11', '12'], streams: ['Science'] },
  { key: 'che', name: 'Chemistry', grades: ['11', '12'], streams: ['Science'] },
  { key: 'bio', name: 'Biology', grades: ['11', '12'], streams: ['Science'] },
  { key: 'acc', name: 'Accountancy', grades: ['11', '12'], streams: ['Commerce'] },
  { key: 'bst', name: 'Business Studies', grades: ['11', '12'], streams: ['Commerce'] },
  { key: 'eco', name: 'Economics', grades: ['11', '12'], streams: ['Commerce', 'Humanities'] },
  { key: 'his', name: 'History', grades: ['11', '12'], streams: ['Humanities'] },
  { key: 'pol', name: 'Political Science', grades: ['11', '12'], streams: ['Humanities'] },
  { key: 'psy', name: 'Psychology', grades: ['11', '12'], streams: ['Humanities'] },
];
const CLASSES = GRADES.flatMap((g) => SECTIONS.map((s) => ({ key: `${g}-${s}`, grade: g, section: s, stream: Number(g) >= 11 ? STREAM_BY_SECTION[s] : undefined })));
const subjectsFor = (cls: (typeof CLASSES)[number]) =>
  SUBJECTS.filter((s) => s.grades.includes(cls.grade) && (!cls.stream || !s.streams || s.streams.includes(cls.stream)));

type Rule = (c: (typeof CLASSES)[number], sub: string) => boolean;
const TEACHERS: [string, string, Rule][] = [
  ['Kavita Rao', 'teacher@nexus.example', (c, s) => s === 'mat' && c.grade === '10'],
  ['Suresh Iyer', 'suresh.iyer@nexus.example', (_c, s) => s === 'sci'],
  ['Anita Desai', 'anita.desai@nexus.example', (c, s) => s === 'eng' && Number(c.grade) <= 10],
  ['Ramesh Gupta', 'ramesh.gupta@nexus.example', (_c, s) => s === 'hin'],
  ['Lakshmi Pillai', 'lakshmi.pillai@nexus.example', (_c, s) => s === 'sst'],
  ['Vikram Singh', 'vikram.singh@nexus.example', (c, s) => s === 'mat' && c.grade !== '10'],
  ['Neha Joshi', 'neha.joshi@nexus.example', (_c, s) => s === 'phy' || s === 'che'],
  ['Sameer Kulkarni', 'sameer.kulkarni@nexus.example', (_c, s) => s === 'bio'],
  ['Deepa Menon', 'deepa.menon@nexus.example', (c, s) => ['acc', 'bst', 'eco'].includes(s) && c.stream === 'Commerce'],
  ['Arvind Rao', 'arvind.rao@nexus.example', (c, s) => ['his', 'pol', 'psy', 'eco'].includes(s) && c.stream === 'Humanities'],
  ['Joseph Mathew', 'joseph.mathew@nexus.example', (c, s) => s === 'eng' && Number(c.grade) >= 11],
];

const STD = [{ id: 'th', label: 'Theory', max: 80 }, { id: 'in', label: 'Internal', max: 20 }];
const EXAMS = [
  { key: 'ex-fn-2526', name: 'Final 2025–26', kind: 'final', academicYear: '2025-26', grades: GRADES, startDate: '2026-03-02', endDate: '2026-03-18', maxMarks: 100, passMarks: 33, components: STD, source: 'imported' },
  { key: 'ex-ut1-2627', name: 'Unit Test 1', kind: 'unit_test', academicYear: '2026-27', grades: GRADES, startDate: '2026-07-20', endDate: '2026-07-25', maxMarks: 25, passMarks: 9, components: [{ id: 'th', label: 'Written', max: 25 }], source: 'synced' },
  { key: 'ex-hy-2627', name: 'Half-Yearly', kind: 'half_yearly', academicYear: '2026-27', grades: GRADES, startDate: '2026-11-23', endDate: '2026-12-04', maxMarks: 100, passMarks: 33, components: STD, source: 'synced' },
  { key: 'ex-pb-2627', name: 'Pre-Board', kind: 'pre_board', academicYear: '2026-27', grades: ['10', '12'], startDate: '2027-01-11', endDate: '2027-01-22', maxMarks: 100, passMarks: 33, components: STD, source: 'manual' },
  { key: 'ex-fn-2627', name: 'Final', kind: 'final', academicYear: '2026-27', grades: ['8', '9', '11'], startDate: '2027-03-01', endDate: '2027-03-16', maxMarks: 100, passMarks: 33, components: STD, source: 'manual' },
];
const CURRENT_EXAM = 'ex-hy-2627';

const FEMALE = ['Ananya', 'Diya', 'Ishita', 'Kavya', 'Meher', 'Nandini', 'Pooja', 'Riya', 'Saanvi', 'Tanvi', 'Zoya', 'Aditi', 'Bhavya', 'Charvi', 'Esha', 'Gauri', 'Harini', 'Jahnavi', 'Lavanya', 'Mitali', 'Navya', 'Prerna', 'Sneha', 'Trisha', 'Vaishnavi'];
const MALE = ['Aarav', 'Dev', 'Ishaan', 'Kabir', 'Manav', 'Neil', 'Pranav', 'Rehan', 'Sahil', 'Tejas', 'Vihaan', 'Yash', 'Arnav', 'Dhruv', 'Farhan', 'Harsh', 'Jai', 'Krish', 'Mohit', 'Nikhil', 'Omkar', 'Parth', 'Rudra', 'Siddharth', 'Varun'];
const LAST = ['Agarwal', 'Bose', 'Chatterjee', 'Das', 'Fernandes', 'Ghosh', 'Hegde', 'Iyer', 'Jain', 'Kapoor', 'Kulkarni', 'Mehta', 'Nair', 'Patel', 'Qureshi', 'Reddy', 'Saxena', 'Thomas', 'Verma', 'Wagle', 'Bhat', 'Pillai', 'Shah', 'Malhotra', 'Rao'];
const PARENT_F = ['Sunita', 'Rekha', 'Anjali', 'Shalini', 'Geeta', 'Kiran', 'Meena', 'Nisha'];
const PARENT_M = ['Rajesh', 'Sanjay', 'Anil', 'Prakash', 'Vivek', 'Manoj', 'Ashok', 'Rakesh'];
const INTERESTS = ['Biology', 'Coding', 'Robotics', 'Music', 'Painting', 'Cricket', 'Football', 'Debate', 'Business', 'Writing', 'Photography', 'Dance', 'Chess', 'Environment', 'Space', 'Psychology', 'Law', 'Design', 'Gaming', 'Cooking'];
const FEMALE_EXISTING = new Set(['Aisha Sharma', 'Fatima Khan', 'Priya Kamath']);

export interface RaahiSeedOptions {
  institutionId: Types.ObjectId;
  institutionCode: string;
  passwordHash: string;
}

export async function seedRaahiDemo(o: RaahiSeedOptions) {
  const institutionId = o.institutionId;
  const logins: { identifier: string; role: string; name: string }[] = [];

  // ---- School profile
  await InstitutionModel.updateOne(
    { _id: institutionId },
    {
      board: 'CBSE',
      address: '14, Lakeview Road, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      principalName: 'Dr. Sunil Menon',
      phone: '+910000000120',
      academicYear: '2026-27',
      grades: GRADES,
      brandColor: '#0e8a83',
      reportCard: { showRank: false, showAttendance: true, showRemarks: true, signatureName: 'Dr. Sunil Menon' },
      plan: { name: 'School Plus', seats: 250, renewsOn: '2027-05-31' },
      onboardingComplete: true,
      onboarding: {
        step: 6,
        completed: true,
        school: { name: 'Nexus International School', city: 'Bengaluru', state: 'Karnataka', principalName: 'Dr. Sunil Menon', phone: '' },
        board: 'CBSE',
        grades: GRADES,
        sections: Object.fromEntries(GRADES.map((g) => [g, SECTIONS])),
        subjects: Object.fromEntries(GRADES.map((g) => [g, SUBJECTS.filter((s) => s.grades.includes(g)).map((s) => s.name)])),
        invites: [],
        integration: { providerId: 'rest-erp', skipped: false },
        studentsUploaded: true,
      },
      status: 'active',
      gradingScale: structuredClone(GRADING_PRESETS.CBSE),
      currentExamId: CURRENT_EXAM,
      hasDemoData: true,
      lastActiveAt: new Date(),
    },
  );

  await SchoolClassModel.insertMany(CLASSES.map((c) => ({ institutionId, ...c, source: 'synced' })));
  await SubjectModel.insertMany(SUBJECTS.map((s) => ({ institutionId, ...s, source: 'synced' })));
  await ExamModel.insertMany(EXAMS.map((e) => ({ institutionId, ...e })));

  // ---- Staff (the Raahi demo logins from the frontend README, plus teachers with assignments)
  const assignmentsFor = (rule: Rule) => CLASSES.flatMap((c) => subjectsFor(c).filter((s) => rule(c, s.key)).map((s) => ({ classId: c.key, subjectId: s.key })));
  const gradesOf = (a: { classId: string }[]) => [...new Set(a.map((x) => x.classId.split('-')[0]!))];
  const staffDocs = [
    { name: 'Meera Nair', email: 'admin@nexus.example', role: 'institution_admin', assignments: [] as { classId: string; subjectId: string }[] },
    ...TEACHERS.map(([name, email, rule]) => ({ name, email, role: 'instructor', assignments: assignmentsFor(rule) })),
    { name: 'Farah Khan', email: 'counsellor@nexus.example', role: 'counsellor', assignments: [] },
    { name: 'Dev Kapoor', email: 'team@raahi.example', role: 'super_admin', assignments: [] },
  ];
  const users = await UserModel.insertMany(
    staffDocs.map((s, i) => ({
      institutionId,
      name: s.name,
      loginId: s.email,
      email: s.email,
      passwordHash: o.passwordHash,
      role: s.role,
      status: 'active',
      assignments: s.assignments,
      assignedClasses: gradesOf(s.assignments),
      lastActiveAt: daysAgo(i === 0 ? 0 : between(0, 6)),
    })),
  );
  const userBy = new Map(users.map((u) => [u.email!, u]));
  for (const s of staffDocs) {
    if (['admin@nexus.example', 'teacher@nexus.example', 'counsellor@nexus.example', 'team@raahi.example'].includes(s.email)) {
      logins.push({ identifier: s.email, role: s.role === 'instructor' ? 'instructor (Maths 10-A to 10-D)' : s.role, name: s.name });
    }
  }
  const staffAssign = staffDocs.filter((s) => s.role === 'instructor');
  const teacherFor = (classId: string, subjectId: string) => {
    const s = staffAssign.find((t) => t.assignments.some((a) => a.classId === classId && a.subjectId === subjectId));
    return s ? userBy.get(s.email) : undefined;
  };
  await SchoolClassModel.bulkWrite(
    CLASSES.map((c) => ({
      updateOne: {
        filter: { institutionId, key: c.key },
        update: { classTeacherId: String((c.grade === '10' ? userBy.get('teacher@nexus.example') : teacherFor(c.key, 'eng') ?? teacherFor(c.key, 'mat'))?._id ?? '') || undefined },
      },
    })),
  );

  // An invited teacher with a fixed demo invite link (development only), like the frontend's /invite/demo-invite.
  const pooja = await UserModel.create({ institutionId, name: 'Pooja Bhat', loginId: 'pooja.bhat@nexus.example', email: 'pooja.bhat@nexus.example', passwordHash: o.passwordHash, role: 'instructor', status: 'invited', assignments: [{ classId: '8-A', subjectId: 'eng' }, { classId: '8-B', subjectId: 'eng' }], assignedClasses: ['8'] });
  const meera = userBy.get('admin@nexus.example')!;
  if (!isProduction) await createInvite(pooja, { userId: String(meera._id), name: meera.name }, 'Nexus International School', 'demo-invite');

  // ---- Students: enrich the CareerSaathi students, then fill every class
  const existing = await StudentModel.find({ institutionId }).lean();
  const adminFields = (s: { name: string; class: string; section?: string | null; studentCode: string }, i: number, female: boolean) => {
    const last = s.name.split(' ').slice(-1)[0]!;
    const parent = female ? pick(PARENT_F) : pick(PARENT_M);
    const birthYear = 2026 - (Number(s.class) + 5) - (rand() < 0.5 ? 1 : 0);
    const assessment = weighted<'completed' | 'in_progress' | 'assigned' | 'not_assigned'>([['completed', 0.6], ['in_progress', 0.15], ['assigned', 0.15], ['not_assigned', 0.1]]);
    return {
      admissionNo: s.studentCode,
      dob: `${birthYear}-${String(between(1, 12)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}`,
      gender: female ? 'female' : 'male',
      stream: Number(s.class) >= 11 ? STREAM_BY_SECTION[s.section ?? 'A'] : undefined,
      guardianName: `${parent} ${last}`,
      guardianMobile: fakeMobile(400 + i * 7),
      guardianEmail: `${parent.toLowerCase()}.${last.toLowerCase().replace(/[^a-z]/g, '')}@example.com`,
      consentStatus: weighted<'accepted' | 'sent' | 'declined' | 'not_sent'>([['accepted', 0.72], ['sent', 0.12], ['declined', 0.06], ['not_sent', 0.1]]),
      assessmentStatus: assessment,
      dataSource: weighted<'synced' | 'imported' | 'manual'>([['synced', 0.85], ['imported', 0.1], ['manual', 0.05]]),
      attendancePct: between(82, 99),
    };
  };
  for (const [i, s] of existing.entries()) {
    const extra: Record<string, unknown> = adminFields(s, i, FEMALE_EXISTING.has(s.name));
    if (s.studentId === '1230024') Object.assign(extra, { consentStatus: 'accepted', assessmentStatus: 'completed', dataSource: 'synced', dob: '2011-04-12', guardianName: 'Sunita Sharma' });
    if (s.studentId === '1230085') Object.assign(extra, { consentStatus: 'accepted', assessmentStatus: 'assigned', dataSource: 'synced', guardianName: "Maria D'Souza" });
    extra.externalId = extra.dataSource === 'synced' ? `erp-${s.studentCode}` : undefined;
    await StudentModel.updateOne({ _id: s._id }, { $set: extra });
  }

  const counts = new Map<string, number>();
  for (const s of existing) counts.set(`${s.class}-${s.section ?? 'A'}`, (counts.get(`${s.class}-${s.section ?? 'A'}`) ?? 0) + 1);
  let code = 100;
  let nameIdx = 0;
  const newStudents: Record<string, unknown>[] = [];
  const newInterests: Record<string, unknown>[] = [];
  for (const c of CLASSES) {
    const target = c.key === '10-A' ? 40 : between(5, 7);
    for (let k = counts.get(c.key) ?? 0; k < target; k++) {
      const female = nameIdx % 2 === 0;
      const first = (female ? FEMALE : MALE)[Math.floor(nameIdx / 2) % 25]!;
      const last = LAST[(nameIdx * 7 + 3) % LAST.length]!;
      nameIdx++;
      const sc = String(code++).padStart(4, '0');
      const name = `${first} ${last}`;
      const interests = [...new Set([pick(INTERESTS), pick(INTERESTS), pick(INTERESTS)])];
      const f = adminFields({ name, class: c.grade, section: c.section, studentCode: sc }, code, female);
      const profileStatus = f.assessmentStatus === 'completed' ? 'completed' : f.assessmentStatus === 'in_progress' ? 'in_progress' : 'not_started';
      newStudents.push({
        institutionId,
        institutionCode: o.institutionCode,
        studentCode: sc,
        studentId: `${o.institutionCode}${sc}`,
        name,
        class: c.grade,
        section: c.section,
        registeredMobile: fakeMobile(Number(sc)),
        preferredLanguage: rand() < 0.8 ? 'English' : pick(['Hindi', 'Kannada', 'Marathi']),
        profileStatus,
        ...f,
        externalId: f.dataSource === 'synced' ? `erp-${sc}` : undefined,
        createdAt: new Date('2026-08-01T09:00:00.000Z'),
      });
      if (profileStatus !== 'not_started') {
        newInterests.push({ studentId: `${o.institutionCode}${sc}`, institutionId, interests, hobbies: interests, status: profileStatus, lastCompletedStep: profileStatus === 'completed' ? 6 : 2 });
      }
    }
  }
  // The first two generated 9-D students are deliberately incomplete so "missing data" states show.
  newStudents.filter((s) => s.class === '9' && s.section === 'D').slice(0, 2).forEach((s) => Object.assign(s, { consentStatus: 'not_sent', dataSource: 'manual', externalId: undefined }));
  await StudentModel.insertMany(newStudents);
  await StudentInterestModel.insertMany(newInterests);
  await UserModel.insertMany(newStudents.map((s) => ({ institutionId, studentId: s.studentId, name: s.name, loginId: s.studentId, passwordHash: o.passwordHash, role: 'student' })));

  const all = await StudentModel.find({ institutionId }).lean();
  // Synced students: the school system's last known values are what Raahi has now.
  await StudentModel.bulkWrite(
    all.filter((s) => s.dataSource === 'synced').map((s) => ({
      updateOne: {
        filter: { _id: s._id },
        update: { syncedValues: { name: s.name, class: s.class, section: s.section, dob: s.dob, gender: s.gender, guardianName: s.guardianName, guardianMobile: s.guardianMobile, guardianEmail: s.guardianEmail } },
      },
    })),
  );
  const classOf = (s: { class: string; section?: string | null }) => `${s.class}-${s.section ?? 'A'}`;
  const roster = (classId: string) => all.filter((s) => classOf(s) === classId && s.status === 'active').sort((a, b) => a.name.localeCompare(b.name));

  // ---- Marks
  const ability = new Map<string, number>();
  const skill = new Map<string, number>();
  all.forEach((s) => ability.set(s.studentId, clamp(68 + gauss() * 10, 38, 95)));
  ability.set('1230024', 84);
  ability.set('1230085', 62);
  const score = (studentId: string, subjectId: string, shift: number) => {
    const k = `${studentId}|${subjectId}`;
    if (!skill.has(k)) skill.set(k, gauss() * 7);
    if (studentId === '1230024') skill.set(k, subjectId === 'mat' ? -6 : subjectId === 'sci' ? 8 : 3);
    if (studentId === '1230085') skill.set(k, subjectId === 'mat' ? -24 : subjectId === 'sst' ? 10 : subjectId === 'eng' ? 2 : 0);
    return clamp(Math.round((ability.get(studentId) ?? 65) + skill.get(k)! + shift + gauss() * 3), 12, 100);
  };
  const entries: Record<string, unknown>[] = [];
  const sheets: Record<string, unknown>[] = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const exam of EXAMS) {
    const future = exam.startDate > today;
    const shift = exam.key === 'ex-fn-2526' ? -4 : exam.key === 'ex-ut1-2627' ? -1 : 1;
    for (const c of CLASSES.filter((x) => exam.grades.includes(x.grade))) {
      for (const sub of subjectsFor(c)) {
        const list = roster(c.key);
        let status = future ? 'not_started' : 'locked';
        let source = exam.key === 'ex-fn-2526' ? 'imported' : 'synced';
        let fill = future ? 0 : list.length;
        if (exam.key === CURRENT_EXAM) {
          status = weighted([['approved', 0.22], ['submitted', 0.25], ['in_progress', 0.35], ['not_started', 0.18]]);
          if (c.key === '10-A' && sub.key === 'mat') status = 'in_progress';
          if (c.key === '10-B' && sub.key === 'mat') status = 'submitted';
          if (c.key === '10-C' && sub.key === 'mat') status = 'not_started';
          if (c.key === '10-D' && sub.key === 'mat') status = 'in_progress';
          source = status === 'approved' && rand() < 0.5 ? 'synced' : 'manual';
          fill = status === 'not_started' ? 0 : status === 'in_progress' ? Math.floor(list.length * (0.4 + rand() * 0.5)) : list.length;
          if (c.key === '10-A' && sub.key === 'mat') fill = 32;
        }
        if (future) source = 'manual';
        const t = teacherFor(c.key, sub.key);
        list.slice(0, fill).forEach((s) => {
          const pct = score(s.studentId, sub.key, shift);
          const absent = rand() < 0.012;
          const components = Object.fromEntries(exam.components.map((cp) => [cp.id, absent ? null : Math.round((pct / 100) * cp.max)]));
          entries.push({
            institutionId,
            examId: exam.key,
            subjectId: sub.key,
            classId: c.key,
            studentId: s.studentId,
            components,
            code: absent ? 'AB' : null,
            source,
            updatedByName: source === 'manual' ? t?.name ?? 'Nexus School ERP' : 'Nexus School ERP',
            syncedComponents: source === 'synced' ? components : undefined,
          });
        });
        const submitted = ['submitted', 'approved', 'locked'].includes(status);
        sheets.push({
          institutionId,
          key: `${exam.key}~${c.key}~${sub.key}`,
          examId: exam.key,
          classId: c.key,
          subjectId: sub.key,
          status,
          entered: fill,
          source,
          marksUpdatedAt: fill ? daysAgo(between(0, 5)) : undefined,
          submittedAt: submitted ? daysAgo(between(1, 4)) : undefined,
          lockedAt: status === 'locked' ? new Date(exam.endDate ?? exam.startDate) : undefined,
        });
      }
    }
  }
  await MarkEntryModel.insertMany(entries);
  await MarksSheetModel.insertMany(sheets);
  // Locked marks feed the AI counsellor's view of each student.
  for (const s of sheets.filter((x) => x.status === 'locked')) await syncAcademicRecords(institutionId, String(s.key), 'Nexus School ERP');

  // ---- Integration: a connected demo school system, past runs and open conflicts
  const connectedAt = new Date('2026-08-01T09:30:00.000Z');
  await IntegrationConnectionModel.create({
    institutionId,
    providerId: 'rest-erp',
    adapter: 'mock',
    displayName: 'Nexus School ERP',
    status: 'connected',
    connectedAt,
    connectedById: String(meera._id),
    connectedByName: 'Meera Nair',
    entities: ['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance'],
    frequency: 'daily',
    lastSyncAt: daysAgo(0, 2),
    lastSyncStatus: 'partial',
    nextSyncAt: (() => { const d = new Date(); d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(20, 30, 0, 0); return d; })(),
    classMap: Object.fromEntries(CLASSES.map((c) => [remoteClassFor(c.key), c.key])),
    fieldMap: { adm_no: 'admissionNo', full_name: 'name', cls: 'class', sec: 'section', dob: 'dob', guardian_name: 'guardianName', guardian_phone: 'guardianMobile' },
    handlesPromotion: false,
  });
  await SyncRunModel.insertMany(
    Array.from({ length: 14 }, (_, i) => {
      const failed = i === 0 ? 3 : i === 5 ? 1 : 0;
      return {
        institutionId,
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
    }),
  );
  const tenA = roster('10-A');
  const conflictDocs: Record<string, unknown>[] = tenA.slice(2, 10).map((s, i) => {
    const e = entries.find((x) => x.examId === CURRENT_EXAM && x.subjectId === 'mat' && x.studentId === s.studentId) as { components?: Record<string, number | null> } | undefined;
    const ours = e?.components?.th ?? 60;
    return {
      institutionId, studentId: s.studentId, studentName: s.name, classId: '10-A', type: 'marks', field: 'marks.th',
      label: 'Mathematics · Half-Yearly · Theory', subjectId: 'mat', examId: CURRENT_EXAM,
      raahiValue: String(ours), raahiChangedBy: 'Kavita Rao (teacher)', raahiChangedAt: daysAgo(1, 9),
      schoolValue: String(clamp(Number(ours) + (i % 2 ? 4 : -3), 0, 80)), schoolChangedBy: 'ERP: exam cell', schoolChangedAt: daysAgo(0, 1), status: 'open',
    };
  });
  all.filter((s) => ['11', '12'].includes(s.class)).slice(0, 3).forEach((s, i) => {
    conflictDocs.push({
      institutionId, studentId: s.studentId, studentName: s.name, classId: classOf(s), type: 'contact', field: 'guardianMobile', label: 'Guardian phone',
      raahiValue: s.guardianMobile ?? '', raahiChangedBy: 'Meera Nair (admin)', raahiChangedAt: daysAgo(6),
      schoolValue: fakeMobile(700 + i * 13), schoolChangedBy: 'ERP: front office', schoolChangedAt: daysAgo(1, 1), status: 'open',
    });
  });
  conflictDocs.push(
    { institutionId, studentId: '1230024', studentName: 'Aisha Sharma', classId: '10-A', type: 'profile', field: 'name', label: 'Student name', raahiValue: 'Aisha Sharma', raahiChangedBy: 'Aisha Sharma (student profile)', raahiChangedAt: daysAgo(20), schoolValue: 'Ayesha Sharma', schoolChangedBy: 'ERP: admissions', schoolChangedAt: daysAgo(2, 1), status: 'open' },
    { institutionId, studentId: '1230042', studentName: 'Arjun Shetty', classId: '10-B', type: 'profile', field: 'dob', label: 'Date of birth', raahiValue: '2011-06-14', raahiChangedBy: 'Meera Nair (admin)', raahiChangedAt: daysAgo(30), schoolValue: '2011-06-04', schoolChangedBy: 'ERP: admissions', schoolChangedAt: daysAgo(2, 1), status: 'open' },
  );
  await SyncConflictModel.insertMany(conflictDocs);

  // ---- Documents, report-card imports, board results (details only: no files in the demo)
  const docs: Record<string, unknown>[] = [];
  const DOC_TYPES = ['report_card', 'marksheet', 'id_proof', 'certificate', 'medical'];
  all.slice(0, 70).forEach((s, i) => {
    docs.push({ institutionId, studentId: s.studentId, fileName: `${s.studentCode}_reportcard_2025-26.pdf`, type: 'report_card', year: '2025-26', sizeKb: between(180, 640), mime: 'application/pdf', uploadedByName: 'Meera Nair', source: 'imported', createdAt: daysAgo(between(40, 90)) });
    if (i % 3 === 0) {
      const type = DOC_TYPES[2 + (i % 3)];
      docs.push({ institutionId, studentId: s.studentId, fileName: `${s.studentCode}_${type}.${i % 2 ? 'jpg' : 'pdf'}`, type, year: '2026-27', sizeKb: between(90, 900), mime: i % 2 ? 'image/jpeg' : 'application/pdf', uploadedByName: 'Meera Nair', source: 'manual', createdAt: daysAgo(between(2, 40)) });
    }
  });
  docs.push(
    { institutionId, fileName: 'scan_0012.pdf', type: 'other', year: '2026-27', sizeKb: 412, mime: 'application/pdf', uploadedByName: 'Meera Nair', source: 'imported', createdAt: daysAgo(1) },
    { institutionId, fileName: '10A_marks_page3.jpg', type: 'report_card', year: '2026-27', sizeKb: 1290, mime: 'image/jpeg', uploadedByName: 'Meera Nair', source: 'imported', createdAt: daysAgo(1) },
    { institutionId, fileName: '0999_marksheet.pdf', type: 'marksheet', year: '2025-26', sizeKb: 233, mime: 'application/pdf', uploadedByName: 'Meera Nair', source: 'imported', createdAt: daysAgo(1) },
    { institutionId, fileName: 'IMG_2231.jpg', type: 'other', year: '2026-27', sizeKb: 2048, mime: 'image/jpeg', uploadedByName: 'Meera Nair', source: 'imported', createdAt: daysAgo(0) },
  );
  await StudentDocumentModel.insertMany(docs);

  const nine = all.filter((s) => s.class === '9').slice(0, 7);
  await ReportCardImportModel.insertMany(
    nine.map((s, i) => ({
      institutionId,
      fileName: i === 6 ? 'reportcard_scan_7.pdf' : `${s.studentCode}_reportcard_UT1.pdf`,
      studentId: i === 6 ? undefined : s.studentId,
      matchedBy: i === 6 ? undefined : i === 4 ? 'document' : 'filename',
      examId: 'ex-ut1-2627',
      status: i === 6 ? 'unmatched' : 'needs_review',
      uploadedByName: 'Meera Nair',
      fields: subjectsFor(CLASSES.find((c) => c.key === classOf(s))!).map((sub, k) => ({
        subject: sub.name,
        marks: (i + k) % 9 === 3 ? null : clamp(Math.round(score(s.studentId, sub.key, 0) / 4), 4, 25),
        max: 25,
        confidence: (i + k) % 5 === 2 ? 0.62 + rand() * 0.15 : 0.9 + rand() * 0.09,
      })),
    })),
  );
  await BoardResultModel.insertMany(
    all.filter((s) => ['11', '12'].includes(s.class)).slice(0, 12).map((s, i) => ({
      institutionId, studentId: s.studentId, board: 'CBSE', year: s.class === '11' ? '2026' : '2025',
      rollNo: String(21_400_000 + i * 137), percentage: Math.round((ability.get(s.studentId) ?? 70) * 10 + gauss() * 20) / 10,
      fileName: `${s.studentCode}_class10_marksheet.pdf`, source: i % 4 === 0 ? 'manual' : 'imported', createdAt: daysAgo(between(30, 120)),
    })),
  );

  // ---- Consent (with a history entry per step), assessments, counselling, communication
  await ConsentRecordModel.insertMany(
    all.map((s) => {
      const status = s.consentStatus ?? 'not_sent';
      if (status === 'not_sent') return { institutionId, studentId: s.studentId, status };
      const channel = pick(['sms', 'whatsapp', 'email'] as const);
      const sentAt = daysAgo(between(20, 60));
      const respondedAt = status === 'sent' ? undefined : daysAgo(between(5, 19));
      return {
        institutionId, studentId: s.studentId, status, channel, sentAt, respondedAt, reminders: status === 'sent' ? between(0, 2) : 0,
        respondedBy: respondedAt ? s.guardianName : undefined, method: respondedAt ? `link (${channel})` : undefined, textVersion: 'v1-2026-11',
        history: [{ status: 'sent', at: sentAt, channel, byName: 'Meera Nair', textVersion: 'v1-2026-11' }, ...(respondedAt ? [{ status, at: respondedAt, channel, byName: s.guardianName, method: `link (${channel})`, textVersion: 'v1-2026-11' }] : [])],
      };
    }),
  );

  const ASSESSMENTS = [
    { key: 'as-1', name: 'Interest Explorer', description: 'A 15-minute look at what students enjoy and why. Feeds career matches.', durationMin: 15, audience: { grades: ['8', '9', '10'], sections: SECTIONS }, dueDate: '2026-12-20', createdAt: daysAgo(40) },
    { key: 'as-2', name: 'Aptitude Snapshot', description: 'Short reasoning, numeracy and verbal puzzles. Not a test of school marks.', durationMin: 25, audience: { grades: ['10', '11', '12'], sections: SECTIONS }, dueDate: '2027-01-15', createdAt: daysAgo(20) },
    { key: 'as-3', name: 'Work Values', description: 'What matters to the student in future work: helping people, creativity, security…', durationMin: 10, audience: { grades: ['11', '12'], sections: SECTIONS }, dueDate: '2027-01-31', createdAt: daysAgo(5) },
  ];
  await AssessmentModel.insertMany(ASSESSMENTS.map((a) => ({ institutionId, ...a })));
  const assignments: Record<string, unknown>[] = [];
  for (const s of all.filter((x) => x.assessmentStatus && x.assessmentStatus !== 'not_assigned')) {
    const a = ASSESSMENTS.find((x) => x.audience.grades.includes(s.class));
    if (!a) continue;
    assignments.push({ institutionId, assessmentId: a.key, studentId: s.studentId, status: s.assessmentStatus, dueDate: a.dueDate, assignedAt: daysAgo(30), completedAt: s.assessmentStatus === 'completed' ? daysAgo(between(2, 20)) : undefined });
  }
  await AssessmentAssignmentModel.insertMany(assignments);

  await CounsellingNoteModel.insertMany([
    { institutionId, studentId: '1230024', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Aisha is torn between medicine and music. Suggested she talk to the school doctor and the music teacher before her next call. Maths marks dipped this term; worth watching but not alarming.', createdAt: daysAgo(10), followUp: { due: '2026-12-18', done: false } },
    { institutionId, studentId: '1230024', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Parents attended PTM; supportive of exploring biotech.', createdAt: daysAgo(25) },
    { institutionId, studentId: '1230031', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Rahul wants commerce but is in the Science stream. Discuss stream change options with the admin before Final exams.', createdAt: daysAgo(4), followUp: { due: '2026-12-14', done: false } },
    { institutionId, studentId: '1230078', authorName: 'Meera Nair', authorRole: 'institution_admin', text: 'Profile half complete. Reminded class teacher to give time in the computer lab.', createdAt: daysAgo(8), followUp: { due: '2026-12-09', done: true } },
    { institutionId, studentId: '1230085', authorName: 'Farah Khan', authorRole: 'counsellor', text: 'Ryan worries his maths marks rule out creative careers. Talked about heritage photography and exhibition design; he lit up. Follow up after his next CareerSaathi call.', createdAt: daysAgo(3), followUp: { due: '2026-12-19', done: false } },
  ]);
  const at = (d: string) => new Date(d);
  await CounsellingBookingModel.insertMany([
    { institutionId, studentId: '1230024', at: at('2026-12-14T05:30:00.000Z'), mode: 'in_person', withName: 'Farah Khan', purpose: 'Follow up on medicine vs music', status: 'scheduled' },
    { institutionId, studentId: '1230031', at: at('2026-12-12T07:00:00.000Z'), mode: 'in_person', withName: 'Farah Khan', purpose: 'Stream change discussion', status: 'scheduled' },
    { institutionId, studentId: '1230078', at: at('2026-12-16T06:00:00.000Z'), mode: 'voice_ai', withName: 'CareerSaathi voice AI', purpose: 'Finish profile', status: 'scheduled' },
    { institutionId, studentId: '1230085', at: at('2026-12-04T06:00:00.000Z'), mode: 'phone', withName: 'Farah Khan', purpose: 'Check-in after first call', status: 'done' },
  ]);
  const audienceCount = (grades: string[]) => all.filter((s) => grades.includes(s.class)).length;
  await AnnouncementModel.insertMany([
    { institutionId, title: 'Half-Yearly report cards next week', body: 'Report cards for the Half-Yearly exams will be shared on the portal by 18 December.', audience: { grades: GRADES, sections: SECTIONS }, channels: ['portal', 'whatsapp'], sentAt: daysAgo(1), sentByName: 'Meera Nair', recipients: audienceCount(GRADES) },
    { institutionId, title: 'Interest Explorer due 20 Dec', body: 'Students of Grades 8–10, please finish the Interest Explorer in the computer lab period.', audience: { grades: ['8', '9', '10'], sections: SECTIONS }, channels: ['portal', 'sms'], sentAt: daysAgo(6), sentByName: 'Farah Khan', recipients: audienceCount(['8', '9', '10']) },
    { institutionId, title: 'Stream selection talk for Grade 10', body: 'A talk on choosing Science, Commerce or Humanities on Friday in the auditorium.', audience: { grades: ['10'], sections: SECTIONS }, channels: ['portal', 'email'], sentAt: daysAgo(14), sentByName: 'Meera Nair', recipients: audienceCount(['10']) },
  ]);
  await MessageTemplateModel.insertMany([
    { institutionId, name: 'Consent request', channel: 'sms', body: 'Dear {guardian}, {school} uses Raahi for career guidance. Please review and give consent for {student}: {link}' },
    { institutionId, name: 'Report card published', channel: 'whatsapp', body: 'Dear {guardian}, the {exam} report card for {student} is ready. View securely: {link}' },
    { institutionId, name: 'Assessment reminder', channel: 'sms', body: 'Reminder: {student} has not finished the {assessment}. Due {date}.' },
    { institutionId, name: 'Parent-teacher meeting', channel: 'email', body: 'Dear {guardian}, you are invited to the parent-teacher meeting on {date} at {time}.' },
  ]);
  await ActivityEntryModel.insertMany([
    { institutionId, at: daysAgo(0, 2), actorName: 'Nexus School ERP', actorRole: 'system', source: 'sync', category: 'sync', action: 'Daily sync finished: 2 added, 31 updated, 3 failed, 14 conflicts waiting', target: 'Integrations' },
    { institutionId, at: daysAgo(0, 8), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'documents', action: 'Uploaded 4 files; 4 could not be matched to a student', target: 'Documents' },
    { institutionId, at: daysAgo(1, 15), actorName: 'Kavita Rao', actorRole: 'instructor', category: 'marks', action: 'Entered 6 marks', target: '10-A Mathematics · Half-Yearly' },
    { institutionId, at: daysAgo(1, 11), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'marks', action: 'Approved marks', target: '9-B English · Half-Yearly' },
    { institutionId, at: daysAgo(2, 12), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'marks', action: 'Edited locked mark 18 → 20', target: 'Unit Test 1 · 8-C Hindi', reason: 'Re-totalling request approved by principal' },
    { institutionId, at: daysAgo(2, 9), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'consent', action: 'Sent consent requests by WhatsApp to 14 guardians', target: 'Grade 9' },
    { institutionId, at: daysAgo(3, 10), actorName: 'Farah Khan', actorRole: 'counsellor', category: 'students', action: 'Added a counselling note', target: 'Rahul Menon', studentId: '1230031' },
    { institutionId, at: daysAgo(4, 16), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'integrations', action: 'Kept Raahi value for 2 conflicts', target: 'Guardian phone' },
    { institutionId, at: daysAgo(5, 9), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'settings', action: 'Invited Pooja Bhat as Teacher', target: 'Staff & roles' },
    { institutionId, at: daysAgo(6, 10), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'auth', action: 'Signed in with one-time code and 2-step check' },
    { institutionId, at: daysAgo(8, 11), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'students', action: 'Imported 6 students from Excel (5 added, 1 updated)', target: 'Student upload' },
    { institutionId, at: daysAgo(12, 10), actorName: 'Meera Nair', actorRole: 'institution_admin', category: 'marks', action: 'Locked all Unit Test 1 marks', target: 'Unit Test 1' },
  ]);
  const kavita = userBy.get('teacher@nexus.example')!;
  await NotificationModel.insertMany([
    { institutionId, title: `${conflictDocs.length} sync conflicts need review`, body: 'The school system and Raahi disagree on some marks and contacts. Nothing has been overwritten.', at: daysAgo(0, 2), link: '/institution/integrations/conflicts', audience: 'admins' },
    { institutionId, title: '10-B Mathematics submitted', body: 'Kavita Rao submitted Half-Yearly marks for review.', at: daysAgo(1, 14), link: '/institution/marks', audience: 'admins' },
    { institutionId, title: '4 documents could not be matched', body: 'Match them to students so they appear in their vaults.', at: daysAgo(0, 8), link: '/institution/documents?view=unmatched', audience: 'admins' },
    { institutionId, title: 'Consent declined', body: 'A guardian in Grade 11 declined consent.', at: daysAgo(3), link: '/institution/consent?status=declined', audience: 'admins', readBy: [String(meera._id)] },
    { institutionId, title: 'Half-Yearly marks due Friday', body: 'Please finish 10-A and 10-D Mathematics.', at: daysAgo(1, 9), link: '/institution/marks', audience: 'user', userId: String(kavita._id) },
  ]);
  await InvoiceModel.insertMany([
    { institutionId, number: 'RH-2026-0142', date: '2026-06-01', amount: 125000, status: 'paid' },
    { institutionId, number: 'RH-2025-0098', date: '2025-06-01', amount: 98000, status: 'paid' },
  ]);

  // ---- Two more schools for the Raahi team view (no students of their own in the demo)
  for (const s of [
    { name: 'Green Valley High School', institutionCode: '204', city: 'Mysuru', board: 'State', status: 'active', plan: { name: 'School', seats: 400 }, lastActiveAt: daysAgo(2) },
    { name: 'Sunrise Public School', institutionCode: '311', city: 'Pune', board: 'ICSE', status: 'pending_approval', plan: { name: 'Trial', seats: 100 } },
  ]) {
    await InstitutionModel.updateOne({ institutionCode: s.institutionCode }, { $set: s }, { upsert: true });
  }

  return { logins, students: all.length };
}

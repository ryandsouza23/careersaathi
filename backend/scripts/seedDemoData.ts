/**
 * Seeds the fictional demo institution from ../docs/seed-data.json.
 *
 *   npm run seed            # replaces the demo institution's data (institution code 123)
 *
 * Passwords: SEED_DEMO_PASSWORD (or a random one printed once). Aisha's mobile: DEMO_STUDENT_MOBILE
 * (a team-controlled number). Everything else is fictional placeholder data.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database';
import { env } from '../src/config/environment';
import {
  AcademicRecordModel,
  CareerRecommendationModel,
  ConversationMessageModel,
  CounsellingSessionModel,
  InstitutionModel,
  RecordShareModel,
  SessionSummaryModel,
  StudentInterestModel,
  StudentMemoryModel,
  StudentModel,
  UserModel,
} from '../src/models';
import {
  ActivityEntryModel,
  AnnouncementModel,
  AssessmentAssignmentModel,
  AssessmentModel,
  BoardResultModel,
  ColumnMappingModel,
  ConsentRecordModel,
  CounsellingBookingModel,
  CounsellingNoteModel,
  DataRequestModel,
  ExamModel,
  IntegrationConnectionModel,
  InviteModel,
  InvoiceModel,
  MarkEntryModel,
  MarksSheetModel,
  MessageTemplateModel,
  NotificationModel,
  PendingCredentialModel,
  PublishRecordModel,
  ReportCardImportModel,
  SchoolClassModel,
  StoredFileModel,
  StudentDocumentModel,
  SubjectModel,
  SyncConflictModel,
  SyncRunModel,
} from '../src/models';
import { hashPassword } from '../src/services/authService';
import { seedPlatform } from './seedPlatform';
import { seedRaahiDemo } from './seedRaahiDemo';

const RAAHI_MODELS = [
  ActivityEntryModel, AnnouncementModel, AssessmentAssignmentModel, AssessmentModel, BoardResultModel, ColumnMappingModel,
  ConsentRecordModel, CounsellingBookingModel, CounsellingNoteModel, DataRequestModel, ExamModel, InviteModel, InvoiceModel,
  MarkEntryModel, MarksSheetModel, MessageTemplateModel, NotificationModel, PublishRecordModel, ReportCardImportModel,
  SchoolClassModel, StoredFileModel, StudentDocumentModel, SubjectModel, SyncConflictModel, SyncRunModel,
];
import { ensureCounterAtLeast } from '../src/utils/idGenerator';

const SEED_FILE = path.resolve(__dirname, '../../docs/seed-data.json');
const MAIN_STUDENT_ID = '1230024';

export interface SeedResult {
  password: string;
  passwordGenerated: boolean;
  institutionCode: string;
  logins: { identifier: string; role: string; name: string }[];
}

function splitList(text?: string | string[]) {
  if (Array.isArray(text)) return text.join(', ');
  return text;
}

/** Fictional placeholder: +91 followed by zeros and the student code. Not a real subscriber number. */
function placeholderMobile(studentCode: string) {
  return `+9100000${studentCode.padStart(5, '0')}`;
}

export async function seedDemoData(opts: { password?: string; demoMobile?: string } = {}): Promise<SeedResult> {
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  const passwordGenerated = !opts.password;
  const password = opts.password ?? crypto.randomBytes(9).toString('base64url');
  const passwordHash = await hashPassword(password);

  // ---- Institution (replace any earlier demo data for this institution code) ----
  const code: string = seed.institution.code;
  const existing = await InstitutionModel.findOne({ institutionCode: code });
  if (existing) {
    const byInst = { institutionId: existing._id };
    const studentIds = (await StudentModel.find(byInst).select('studentId').lean()).map((s) => s.studentId);
    await Promise.all([
      UserModel.deleteMany(byInst),
      StudentModel.deleteMany(byInst),
      AcademicRecordModel.deleteMany(byInst),
      StudentInterestModel.deleteMany(byInst),
      CounsellingSessionModel.deleteMany(byInst),
      ConversationMessageModel.deleteMany({ studentId: { $in: studentIds } }),
      SessionSummaryModel.deleteMany(byInst),
      StudentMemoryModel.deleteMany(byInst),
      CareerRecommendationModel.deleteMany(byInst),
      RecordShareModel.deleteMany(byInst),
      // Raahi school admin data
      ...RAAHI_MODELS.map((m) => (m as any).deleteMany(byInst)),
      IntegrationConnectionModel.deleteMany(byInst),
      PendingCredentialModel.deleteMany(byInst),
    ]);
    await InstitutionModel.deleteOne({ _id: existing._id });
  }

  const institution = await InstitutionModel.create({
    name: seed.institution.name,
    institutionCode: code,
    address: 'Fictional campus, Mangaluru, Karnataka',
    contactEmail: 'office@nexus.example',
  });
  const institutionId = institution._id;

  // ---- Staff ----
  // The Raahi school staff (admin, teachers with class/subject assignments, counsellor) are
  // created by seedRaahiDemo below. Ravi Iyer is the CareerSaathi-era instructor with grade-level
  // access (classes 11 and 12, no subject assignments).
  const logins: SeedResult['logins'] = [];
  // A fictional instructor limited to classes 11 and 12, to demonstrate instructor scoping.
  await UserModel.create({
    institutionId,
    name: 'Ravi Iyer',
    loginId: 'instructor@nexus.example',
    email: 'instructor@nexus.example',
    passwordHash,
    role: 'instructor',
    assignedClasses: ['11', '12'],
  });
  logins.push({ identifier: 'instructor@nexus.example', role: 'instructor (classes 11-12)', name: 'Ravi Iyer' });

  // ---- Students + student logins ----
  for (const s of seed.students) {
    const isMain = s.studentId === MAIN_STUDENT_ID;
    await StudentModel.create({
      institutionId,
      institutionCode: s.institutionCode,
      studentCode: s.studentCode,
      studentId: s.studentId,
      name: s.name,
      class: s.class,
      section: s.section,
      registeredMobile: (isMain && opts.demoMobile) || placeholderMobile(s.studentCode),
      preferredLanguage: s.preferredLanguage,
      profileStatus: s.profileStatus,
      needsFollowUp: !!s.needsFollowUp,
      createdAt: s.createdAt,
    });
    await UserModel.create({
      institutionId,
      studentId: s.studentId,
      name: s.name,
      loginId: s.studentId,
      passwordHash,
      role: 'student',
    });
    if (isMain || s.studentId === '1230031' || s.studentId === '1230085') logins.push({ identifier: s.studentId, role: 'student', name: s.name });

    // Questionnaire: full answers where the seed has them, otherwise what the student list implies.
    const full = seed.interests[s.studentId];
    if (full) {
      const { studentId: _sid, ...rest } = full;
      await StudentInterestModel.create({ ...rest, studentId: s.studentId, institutionId, interests: s.interests ?? [] });
    } else if (s.profileStatus !== 'not_started') {
      await StudentInterestModel.create({
        studentId: s.studentId,
        institutionId,
        preferredLanguage: s.preferredLanguage,
        interests: s.interests ?? [],
        hobbies: s.interests ?? [],
        favoriteSubjects: s.favoriteSubjects ?? [],
        extracurriculars: splitList(s.extracurriculars),
        status: s.profileStatus,
        lastCompletedStep: s.profileStatus === 'completed' ? 6 : 2,
      });
    }
  }

  // ---- Academic records ----
  for (const [studentId, records] of Object.entries<any[]>(seed.academicRecords)) {
    for (const r of records) {
      await AcademicRecordModel.create({
        studentId,
        institutionId,
        subject: r.subject,
        assessmentName: r.assessmentName,
        marks: r.marks,
        maximumMarks: r.maxMarks,
        grade: r.grade,
        assessmentDate: new Date(r.date),
        source: r.source,
        uploadedBy: r.uploadedBy,
      });
    }
  }

  // ---- Past sessions, summaries, transcripts ----
  let maxSession = 0;
  for (const s of seed.sessions) {
    maxSession = Math.max(maxSession, Number(String(s.sessionId).replace(/\D/g, '')) || 0);
    const hasTranscript = !!seed.transcripts[s.sessionId]?.length;
    const session = await CounsellingSessionModel.create({
      sessionId: s.sessionId,
      studentId: s.studentId,
      institutionId,
      studentName: s.studentName,
      studentClass: s.studentClass,
      provider: 'heykoala',
      channel: 'web',
      roomName: `seed-room-${s.sessionId}`,
      status: s.status,
      callStatus: s.summaryAvailable ? 'summary_ready' : 'ended',
      requestedAt: s.startedAt,
      agentJoinedAt: s.startedAt,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      durationSeconds: s.duration,
      identityVerified: true,
      topics: s.topics ?? [],
      summaryShared: !!s.summaryShared,
      transcriptKind: hasTranscript ? 'live' : undefined,
      pipelineStatus: s.summaryAvailable ? 'completed' : 'not_started',
      liveModel: { provider: 'seed', model: 'demo seed data' },
    });

    const sum = seed.summaries[s.sessionId];
    if (sum) {
      const doc = await SessionSummaryModel.create({
        ...sum,
        sessionId: s.sessionId,
        studentId: s.studentId,
        institutionId,
        generatedAt: s.endedAt,
        generatedBy: { provider: 'seed', model: 'demo seed data' },
      });
      session.summaryId = doc._id;
      await session.save();
    }

    for (const m of seed.transcripts[s.sessionId] ?? []) {
      await ConversationMessageModel.create({
        sessionId: s.sessionId,
        studentId: s.studentId,
        speaker: m.speaker,
        text: m.text,
        timestamp: new Date(m.timestamp),
        source: 'seed',
        providerEventId: `seed-${m.id}`,
        kind: 'live',
      });
    }
  }
  await ensureCounterAtLeast('session', maxSession);

  // ---- Memory ----
  for (const [studentId, items] of Object.entries<any[]>(seed.memory)) {
    await StudentMemoryModel.create({
      studentId,
      institutionId,
      memoryItems: items.map((m) => ({
        itemId: m.id,
        type: m.type,
        text: m.text,
        reason: m.reason,
        sourceType: m.source,
        confidence: m.confidence ?? 'tentative',
        verifiedByStudent: m.confidence === 'confirmed' && m.source === 'student_stated',
        status: 'active',
        sessionId: m.sessionId,
        createdAt: m.createdAt,
        updatedAt: m.createdAt,
      })),
    });
  }

  // ---- Recommendations: split the student-level seed into one document per session ----
  for (const [studentId, rec] of Object.entries<any>(seed.recommendations)) {
    const bySession = new Map<string, any[]>();
    for (const p of rec.pathways ?? []) {
      const { sessionId, ...pathway } = p;
      if (!bySession.has(sessionId)) bySession.set(sessionId, []);
      bySession.get(sessionId)!.push(pathway);
    }
    const ordered = [...bySession.keys()].sort();
    const latest = ordered[ordered.length - 1];
    for (const sessionId of ordered) {
      const session = seed.sessions.find((s: any) => s.sessionId === sessionId);
      const isLatest = sessionId === latest;
      await CareerRecommendationModel.create({
        studentId,
        sessionId,
        institutionId,
        pathways: bySession.get(sessionId),
        preparationSteps: isLatest ? rec.nextSteps ?? [] : [],
        skillsToDevelop: isLatest ? rec.skillsToDevelop ?? [] : [],
        openQuestions: isLatest ? rec.openQuestions ?? [] : [],
        interestsExplored: isLatest ? rec.interestsExplored ?? [] : [],
        subjectsDiscussed: isLatest ? rec.subjectsDiscussed ?? [] : [],
        generatedAt: isLatest ? rec.generatedAt : session?.endedAt,
        generatedBy: { provider: 'seed', model: 'demo seed data' },
      });
    }
  }

  // ---- Raahi School Admin Portal (staff, ≈150 students, marks, consent, integration, …) ----
  const raahi = await seedRaahiDemo({ institutionId, institutionCode: code, passwordHash });
  logins.unshift(...raahi.logins);

  // ---- Raahi Ops (company admin panel): plans, company team, subscriptions, invoices ----
  const ops = await seedPlatform({ nexusId: institutionId, passwordHash });
  logins.push(...ops.logins);

  return { password, passwordGenerated, institutionCode: code, logins };
}

/**
 * Hosted testing: demo staff have made-up addresses, so emailed sign-in codes would go nowhere.
 * With an inbox such as you@gmail.com, each demo staff account keeps its sign-in name but its
 * codes go to you+admin.nexus@gmail.com and so on (Gmail and most providers deliver "+tag" mail to you).
 */
export async function sendDemoStaffEmailTo(inbox: string | undefined) {
  if (!inbox) return 0;
  const m = /^([^@+\s]+)@([^@\s]+\.[^@\s]+)$/.exec(inbox.trim().toLowerCase());
  if (!m) throw new Error('SEED_EMAIL_INBOX must be a plain email address, such as you@gmail.com');
  const [, local, domain] = m;
  const users = await UserModel.find({ email: /@(nexus|greenvalley|sunrise)\.example$/ }).select('email');
  for (const u of users) {
    const [name, host] = u.email!.split('@');
    const tag = `${name}.${host.replace(/\.example$/, '')}`.replace(/[^a-z0-9.-]/g, '');
    await UserModel.updateOne({ _id: u._id }, { $set: { email: `${local}+${tag}@${domain}` } });
  }
  return users.length;
}

async function main() {
  if (env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
    throw new Error('Refusing to seed demo data with NODE_ENV=production (pass --force to override).');
  }
  // An online database must be named as a test one (e.g. mimitra-test), so a real one is never overwritten by mistake.
  const uri = env.MONGODB_URI;
  const remote = !/^mongodb:\/\/(localhost|127\.0\.0\.1)[:/]/.test(uri);
  const dbName = uri.replace(/^mongodb(\+srv)?:\/\/[^/]+\/?/, '').split('?')[0];
  if (remote && !/test|demo|dev|staging/i.test(dbName) && !process.argv.includes('--force')) {
    throw new Error(`Refusing to seed demo data into the online database "${dbName || '(none named)'}". Use a database whose name contains test, demo, dev or staging (e.g. .../mimitra-test?...), or pass --force.`);
  }
  await connectDatabase();
  if (!env.DEMO_STUDENT_MOBILE) {
    console.warn('DEMO_STUDENT_MOBILE not set: Aisha gets a fictional placeholder number.');
  }
  const result = await seedDemoData({ password: env.SEED_DEMO_PASSWORD, demoMobile: env.DEMO_STUDENT_MOBILE });
  const redirected = await sendDemoStaffEmailTo(process.env.SEED_EMAIL_INBOX);
  console.log(`\nSeeded "${'Nexus International School'}" (institution code ${result.institutionCode}).`);
  if (redirected) console.log(`Sign-in codes for the ${redirected} demo staff accounts go to ${process.env.SEED_EMAIL_INBOX} (as name+tag addresses).`);
  console.log('Demo logins:');
  for (const l of result.logins) console.log(`  ${l.identifier.padEnd(28)} ${l.role.padEnd(28)} ${l.name}`);
  console.log(
    result.passwordGenerated
      ? `Password for every demo account (generated, shown once): ${result.password}`
      : 'Password for every demo account: the value of SEED_DEMO_PASSWORD',
  );
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error(err instanceof Error ? err.message : err);
    await mongoose.disconnect().catch(() => undefined);
    process.exit(1);
  });
}

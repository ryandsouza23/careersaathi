import {
  AcademicRecordModel,
  CareerRecommendationModel,
  CounsellingSessionModel,
  InstitutionModel,
  SessionSummaryModel,
  StudentInterestModel,
  StudentMemoryModel,
  StudentModel,
  FollowUpModel,
} from '../models';
import { dueFollowUp } from '../services/followUpService';
import { spokenDateTime } from '../utils/timeZone';
import { FIELD_LABELS, PROFILE_FIELDS, buildEvolution, currentLists } from '../services/profileEvolutionService';

const MAX_MEMORY_ITEMS = 20;
const MAX_PREVIOUS_SESSIONS = 3;
const MAX_CONTEXT_CHARS = 7000;

export interface StudentContext {
  studentId: string;
  firstName: string;
  name: string;
  preferredLanguage?: string;
  isReturning: boolean;
  previousSessionCount: number;
  text: string;
}

const LABEL = {
  institution: '[Institution]',
  student_stated: '[Student said]',
  exploratory_inference: '[AI hypothesis]',
  ai_generated: '[AI hypothesis]',
  unverified: '[Unverified]',
} as const;

function labelFor(source: string, confidence?: string | null) {
  if (source === 'student_stated') return confidence === 'confirmed' ? LABEL.student_stated : LABEL.unverified;
  if (source === 'institution') return LABEL.institution;
  return LABEL.exploratory_inference;
}

function list(values: (string | null | undefined)[] | undefined | null) {
  return (values ?? []).filter(Boolean).join(', ');
}

function line(label: string, text: string | undefined | null) {
  return text && text.trim() ? `${label} ${text.trim()}` : null;
}

/**
 * Builds the concise, source-labelled context block given to the voice agent.
 * Reads only what the agent needs; never dumps whole records.
 */
export async function buildStudentContext(studentId: string, currentSessionId?: string): Promise<StudentContext | null> {
  const student = await StudentModel.findOne({ studentId }).lean();
  if (!student) return null;

  const [institution, interests, records, memory, previousSessions, recs] = await Promise.all([
    InstitutionModel.findById(student.institutionId).lean(),
    StudentInterestModel.findOne({ studentId }).lean(),
    AcademicRecordModel.find({ studentId }).sort({ assessmentDate: -1 }).limit(30).lean(),
    StudentMemoryModel.findOne({ studentId }).lean(),
    CounsellingSessionModel.find({ studentId, status: 'completed', sessionId: { $ne: currentSessionId } })
      .sort({ startedAt: -1 })
      .limit(MAX_PREVIOUS_SESSIONS)
      .lean(),
    CareerRecommendationModel.find({ studentId }).sort({ generatedAt: -1 }).limit(5).lean(),
  ]);

  const summaries = await SessionSummaryModel.find({ sessionId: { $in: previousSessions.map((s) => s.sessionId) } }).lean();
  const summaryBySession = new Map(summaries.map((s) => [s.sessionId, s]));
  const language = interests?.preferredLanguage || student.preferredLanguage || undefined;

  const out: string[] = [];

  out.push('ABOUT THE STUDENT');
  out.push(`${LABEL.institution} Name: ${student.name}. Class ${student.class}${student.section ? `, section ${student.section}` : ''}, ${institution?.name ?? 'their school'}.`);
  if (language) out.push(`${LABEL.institution} Preferred language: ${language}.`);

  // Latest mark per subject only.
  const latest = new Map<string, (typeof records)[number]>();
  for (const r of records) if (!latest.has(r.subject)) latest.set(r.subject, r);
  if (latest.size) {
    out.push('', 'ACADEMIC RECORDS (one input among many; never a limit on potential)');
    for (const r of latest.values()) {
      const score =
        r.marks !== undefined && r.marks !== null
          ? `${r.marks}${r.maximumMarks ? `/${r.maximumMarks}` : ''}`
          : r.grade ?? 'recorded';
      out.push(`${LABEL.institution} ${r.subject}: ${score} (${r.assessmentName}).`);
    }
  }

  if (interests) {
    out.push('', `QUESTIONNAIRE (${interests.status === 'completed' ? 'completed' : 'partly completed'} by the student)`);
    const s = LABEL.student_stated;
    // Questionnaire answers with what the student changed in earlier calls applied.
    const cur = currentLists(interests);
    const evo = buildEvolution(interests);
    [
      line(s, list(cur.interests) && `Interests: ${list(cur.interests)}.`),
      line(s, list(interests.hobbies) && `Hobbies (questionnaire): ${list(interests.hobbies)}.`),
      line(s, list(cur.favoriteSubjects) && `Favourite subjects: ${list(cur.favoriteSubjects)}.`),
      line(s, list(cur.difficultSubjects) && `Finds difficult: ${list(cur.difficultSubjects)}.`),
      line(s, interests.enjoyLearningAbout && `Enjoys learning about: ${interests.enjoyLearningAbout}`),
      line(s, interests.extracurriculars && `Activities: ${interests.extracurriculars}`),
      line(s, interests.projects && `Projects: ${interests.projects}`),
      line(s, interests.competitions && `Competitions: ${interests.competitions}`),
      line(s, interests.skills && `Things they feel good at: ${interests.skills}`),
      line(s, list(cur.curiousCareers) && `Curious about careers: ${list(cur.curiousCareers)}.`),
      line(s, interests.wantToExplore && `Wants to explore: ${interests.wantToExplore}`),
      interests.isUncertain ? `${s} Feels unsure about career direction (that is fine).` : null,
      line(s, list(interests.careerValues) && `What matters to them in work: ${list(interests.careerValues)}.`),
      line(s, interests.preferredLearningStyle && `Learns best by: ${interests.preferredLearningStyle}`),
      line(s, interests.constraintsSharedByStudent && `Constraints they shared: ${interests.constraintsSharedByStudent}`),
    ]
      .filter((l): l is string => !!l)
      .forEach((l) => out.push(l));
    const fromCalls = PROFILE_FIELDS.flatMap((f) =>
      evo[f]
        .filter((i) => i.origin === 'conversation' || i.status === 'removed')
        .map((i) => `${FIELD_LABELS[f]}: ${i.status === 'removed' ? `no longer ${i.value}` : `added ${i.value}`}`),
    );
    if (fromCalls.length) {
      out.push('', 'CHANGED IN EARLIER CALLS (the student said this; they may change their mind again)');
      for (const c of fromCalls.slice(0, 12)) out.push(`${LABEL.student_stated} ${c}`);
    }
    const focus = (interests.focusAreas as any[] | undefined) ?? [];
    if (focus.length) {
      out.push('', 'AGREED FOCUS AREAS (from the last call; ask how it is going)');
      for (const f of focus) out.push(`- ${f.area}${f.why ? `: ${f.why}` : ''}`);
    }
  } else {
    out.push('', 'QUESTIONNAIRE: not completed yet. Learn about their interests through conversation.');
  }

  const activeMemory = (memory?.memoryItems ?? [])
    .filter((m) => m.status === 'active')
    .sort((a, b) => +new Date((b as any).updatedAt ?? 0) - +new Date((a as any).updatedAt ?? 0))
    .slice(0, MAX_MEMORY_ITEMS);
  if (activeMemory.length) {
    out.push('', 'REMEMBERED FROM EARLIER SESSIONS (check before relying on it)');
    for (const m of activeMemory) {
      out.push(`${labelFor(m.sourceType, m.verifiedByStudent ? 'confirmed' : m.confidence)} (${m.type.replace('_', ' ')}) ${m.text}`);
    }
  }

  if (previousSessions.length) {
    out.push('', `PREVIOUS SESSIONS (most recent first; ${previousSessions.length} shown)`);
    for (const s of previousSessions) {
      const sum = summaryBySession.get(s.sessionId);
      const date = s.startedAt ? new Date(s.startedAt).toISOString().slice(0, 10) : 'earlier';
      if (!sum) {
        out.push(`- ${date}: no summary available.`);
        continue;
      }
      out.push(`- ${date}: ${sum.sessionSummary}`);
      if (sum.nextSteps?.length) out.push(`  Agreed next steps: ${list(sum.nextSteps)}.`);
    }
  }

  const pathways = new Map<string, string>();
  for (const r of recs) for (const p of r.pathways ?? []) if (!pathways.has(p.title)) pathways.set(p.title, p.status ?? 'exploring');
  if (pathways.size) {
    out.push('', 'CAREER PATHWAYS ALREADY EXPLORED (status as last discussed)');
    for (const [title, status] of pathways) out.push(`- ${title}: ${status.replace(/_/g, ' ')}`);
  }

  const openQuestions = new Set<string>();
  for (const s of previousSessions) for (const q of summaryBySession.get(s.sessionId)?.openQuestions ?? []) openQuestions.add(q);
  for (const m of activeMemory) if (m.type === 'open_question') openQuestions.add(m.text);
  if (openQuestions.size) {
    out.push('', 'OPEN QUESTIONS FROM EARLIER (good places to pick up)');
    for (const q of [...openQuestions].slice(0, 6)) out.push(`- ${q}`);
  }

  // Follow-ups: is this call the one they booked, or is one already booked?
  const due = await dueFollowUp(studentId);
  const upcoming = due
    ? null
    : await FollowUpModel.findOne({ studentId, status: 'scheduled', scheduledFor: { $gt: new Date() } }).sort({ scheduledFor: 1 }).lean();
  if (due) {
    out.push('', 'THIS IS THE FOLLOW-UP THE STUDENT BOOKED LAST TIME');
    out.push(`- It was booked for ${spokenDateTime(new Date(due.scheduledFor), due.timeZone ?? 'Asia/Kolkata')}.`);
    if (due.topics?.length) out.push(`- [Student said] Topics agreed to pick up: ${list(due.topics)}.`);
    out.push('- Start by checking in on those topics and the agreed next steps.');
  } else if (upcoming) {
    out.push('', `FOLLOW-UP ALREADY BOOKED for ${spokenDateTime(new Date(upcoming.scheduledFor), upcoming.timeZone ?? 'Asia/Kolkata')}. Only book a new one if the student wants to change it.`);
  }

  let text = out.join('\n');
  if (text.length > MAX_CONTEXT_CHARS) text = `${text.slice(0, MAX_CONTEXT_CHARS)}\n[context trimmed]`;

  return {
    studentId,
    name: student.name,
    firstName: student.name.split(/\s+/)[0] ?? student.name,
    preferredLanguage: language,
    isReturning: previousSessions.length > 0,
    previousSessionCount: previousSessions.length,
    text,
  };
}

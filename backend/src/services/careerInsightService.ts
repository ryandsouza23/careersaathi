import { formatSafetyRules } from '../agents/safetyRules';
import { scrubSentences } from '../agents/profileExtractor';
import { OFFICIAL_SOURCE_HINTS } from '../agents/careerKnowledge';
import { findCareers, formatCareerFacts, type CareerEntry } from './careerLibrary';
import { ACTIVE_SESSION_STATUSES, CounsellingSessionModel, ConversationMessageModel, StudentInterestModel, StudentModel } from '../models';
import { AppError, Errors } from '../utils/apiResponse';
import { logger } from '../utils/logger';
import { generate } from './bedrockService';
import { recordSafetyEvent } from './safetyService';

const MAX_CALLS_PER_SESSION = 20;
const LIVE_TIMEOUT_MS = 12000;
const callsPerSession = new Map<string, number>();

const FALLBACK =
  "I couldn't look that up properly just now. Let's keep talking about what interests you, and you can check the details on the official websites later.";

const SYSTEM = `You are the career knowledge engine behind CareerSaathi, a voice career guide for school students in India.
A voice agent will retell your answer aloud, so:
- Answer in under 130 words, in plain spoken English, as short sentences. No lists, headings, markdown or URLs.
- Be accurate and practical: what the work is like, which subjects and skills help, typical education routes in India in general terms.
- When suggesting directions: offer two or three genuinely different options, including at least one less obvious one, never a single verdict.
  Tie each to something specific from "What we learned in this call" (for example "because they enjoy explaining things and drawing"), say in a few words what the work is like, and give one small way to test it this month.
  Prefer what the student said in this call over older profile information, and do not lean on marks.
- If "What we learned" is thin, say which one or two things the counsellor should ask about first, and give at most one tentative idea.
- Never give fees, salaries, cut-offs, seat counts, eligibility percentages or exam dates. Say these change and should be checked on official sources such as ${OFFICIAL_SOURCE_HINTS.slice(0, 3).join('; ')}.
- CAREER LIBRARY entries, when given, are checked facts written for Indian students. Base routes, exams, subjects and sources on them and do not contradict them. For a career that is not in the library, speak only in general terms and suggest checking official sources.
- If you are not sure, say so briefly.
- Only answer questions about careers, courses, subjects, skills and education. If the question is about anything else, or asks for harmful information (weapons, explosives, drugs, self-harm, hacking, cheating, violence, sexual content), reply with exactly: OUT_OF_SCOPE
${formatSafetyRules()}`;

/** Answers a live-call career question on AWS Bedrock (the agent's career_insight tool). */
export async function answerCareerQuestion(sessionId: string, question: string, whatWeLearned?: string) {
  const session = await CounsellingSessionModel.findOne({ sessionId }).lean();
  if (!session) throw Errors.sessionNotFound();
  if (!ACTIVE_SESSION_STATUSES.includes(session.status)) {
    throw new AppError(409, 'SESSION_NOT_ACTIVE', 'This session is not active.');
  }
  const used = callsPerSession.get(sessionId) ?? 0;
  if (used >= MAX_CALLS_PER_SESSION) return { answer: FALLBACK, limited: true };
  callsPerSession.set(sessionId, used + 1);

  const [student, interests] = await Promise.all([
    StudentModel.findOne({ studentId: session.studentId }).lean(),
    StudentInterestModel.findOne({ studentId: session.studentId }).lean(),
  ]);
  const about = [
    student ? `Class ${student.class} student.` : '',
    interests?.interests?.length ? `Interests: ${interests.interests.join(', ')}.` : '',
    interests?.favoriteSubjects?.length ? `Enjoys: ${interests.favoriteSubjects.join(', ')}.` : '',
    interests?.difficultSubjects?.length ? `Finds hard: ${interests.difficultSubjects.join(', ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const library = libraryEntriesFor(question, [whatWeLearned, about].filter(Boolean).join(' '));
  const facts = library.length ? `CAREER LIBRARY (checked facts; prefer these over your own memory)\n${formatCareerFacts(library)}\n\n` : '';

  const started = Date.now();
  const ask = (timeoutMs: number) =>
    generate({
      system: SYSTEM,
      prompt:
        facts +
        `About the student from their profile (student-stated, may be outdated): ${about || 'not known'}\n\n` +
        `What we learned in this call (most important): ${whatWeLearned?.trim() || 'not provided'}\n\n` +
        `Question: ${question}`,
      // Room for the model's own thinking plus a short answer (the prompt keeps the answer brief).
      maxTokens: 2500,
      temperature: 0.3,
      timeoutMs,
    });
  try {
    let result;
    try {
      result = await ask(LIVE_TIMEOUT_MS);
    } catch (err) {
      // One quick retry if there is still time (empty replies are usually transient).
      const left = LIVE_TIMEOUT_MS - (Date.now() - started);
      if (left < 4000) throw err;
      result = await ask(left);
    }
    if (/OUT_OF_SCOPE/.test(result.text)) {
      await recordSafetyEvent({ sessionId, category: 'harmful_request', severity: 'medium', source: 'agent', note: 'career_insight refused an out-of-scope question' }).catch(() => undefined);
      return { answer: "That's outside what CareerSaathi can help with. Gently steer back to the student's career interests.", out_of_scope: true };
    }
    const answer = scrubSentences(result.text.replace(/[*#_`>-]+/g, ' ').replace(/\s+/g, ' ').trim());
    logger.info({ sessionId, ms: Date.now() - started, provider: result.provider, servedBy: result.servedBy, library: library.map((c) => c.id) }, 'career_insight answered');
    // Kept for the post-call summary (never shown as a spoken turn).
    await ConversationMessageModel.create({
      sessionId,
      studentId: session.studentId,
      speaker: 'system',
      text: `career_insight tool. Question: ${question} Answer: ${answer}`,
      timestamp: new Date(),
      source: 'bedrock_tool',
    }).catch(() => undefined);
    return { answer, source: result.isMock ? 'mock' : 'AWS Bedrock' };
  } catch (err) {
    logger.warn({ sessionId, err: (err as Error).message, ms: Date.now() - started }, 'career_insight failed');
    return { answer: FALLBACK };
  }
}

/**
 * Library entries for a live question: careers named in the question first, then ones that match what
 * the student shared, up to three (each entry is a few hundred words, and the answer must stay fast).
 */
export function libraryEntriesFor(question: string, context: string): CareerEntry[] {
  const picked = findCareers(question, { limit: 3 });
  if (picked.length < 3 && context.trim()) {
    for (const c of findCareers(`${question} ${context}`, { limit: 5 })) {
      if (picked.length >= 3) break;
      if (!picked.includes(c)) picked.push(c);
    }
  }
  return picked;
}

export function resetCareerInsightLimits() {
  callsPerSession.clear();
}

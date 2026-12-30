import { z } from 'zod';
import { OFFICIAL_SOURCE_HINTS } from './careerKnowledge';
import { formatSafetyRules } from './safetyRules';

/*
 * The model's JSON is checked here, but leniently: models differ in small ways (a bare "Physics" where
 * { value: "Physics" } is asked for, one item too many, a long sentence). Each list keeps the items that
 * fit, turns bare text into the expected shape, trims long text and long lists, and drops only the items
 * that cannot be used, so one odd item never loses the whole post-call summary.
 */

/** Text, trimmed and cut to `max` characters instead of being rejected. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .transform((v) => v.slice(0, max));
const optionalText = (max: number) =>
  z
    .string()
    .transform((v) => v.trim().slice(0, max) || undefined)
    .optional()
    .catch(undefined);
const str = text(600);

/** First usable text in a value: the string itself, or a common text field of an object. */
function textIn(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    for (const k of ['value', 'text', 'topic', 'name', 'title', 'insight', 'change', 'area', 'subject', 'career', 'label']) {
      if (typeof o[k] === 'string') return o[k] as string;
    }
  }
  return undefined;
}

/** A list of `item`, at most `max` long; `coerce` reshapes each raw entry first (e.g. text → object). */
function lenientList<S extends z.ZodTypeAny>(item: S, max: number, coerce: (raw: unknown) => unknown = (r) => r) {
  return z.unknown().transform((v): z.output<S>[] => {
    const raw = Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v];
    const out: z.output<S>[] = [];
    for (const entry of raw) {
      const r = item.safeParse(coerce(entry));
      if (r.success) out.push(r.data);
      if (out.length >= max) break;
    }
    return out;
  });
}

/** Wraps bare text as { [key]: text }; objects pass through, with `key` filled from another text field if missing. */
const asObject = (key: string) => (raw: unknown) => {
  if (typeof raw === 'string') return { [key]: raw };
  if (raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>)[key] !== 'string') {
    const t = textIn(raw);
    return t === undefined ? raw : { ...(raw as object), [key]: t };
  }
  return raw;
};

const strList = (max = 12) => lenientList(text(400), max, (r) => textIn(r) ?? r);
const idList = (max: number) => lenientList(z.string().trim().min(1), max, (r) => textIn(r) ?? r);
const source = z.enum(['student_stated', 'exploratory_inference']).catch('exploratory_inference');
const profileChanges = lenientList(z.object({ value: text(80), reason: optionalText(300) }), 8, asObject('value'));

export const postCallAnalysisSchema = z.object({
  summary: z.object({
    sessionSummary: text(2000),
    topicsDiscussed: strList(),
    studentInsights: strList(),
    careerPathsExplored: strList(),
    nextSteps: strList(),
    openQuestions: strList(),
    changesToProfile: strList(),
  }),
  memory: z
    .object({
      interests: lenientList(z.object({ topic: str, reason: optionalText(400), source }), 10, asObject('topic')),
      goals: strList(8),
      newDiscoveries: lenientList(z.object({ insight: str, source }), 8, asObject('insight')),
      openQuestions: strList(8),
      changesSinceLastSession: lenientList(z.object({ change: str, supersedesItemIds: idList(10) }), 8, asObject('change')),
      confirmedItemIds: idList(30),
      rejectedItemIds: idList(30),
    })
    .default({}),
  safety: z
    .object({
      flags: lenientList(
        z.object({
          category: z.enum(['harmful_request', 'profanity', 'misuse', 'jailbreak', 'distress', 'self_harm', 'abuse', 'personal_data', 'other']).catch('other'),
          severity: z.enum(['low', 'medium', 'high']).catch('medium'),
          summary: optionalText(300),
        }),
        8,
        asObject('summary'),
      ),
      agentFollowedRules: z.boolean().catch(true).default(true),
      agentIssue: optionalText(300),
    })
    .default({}),
  profile: z
    .object({
      interestsAdded: profileChanges,
      interestsRemoved: profileChanges,
      favoriteSubjectsAdded: profileChanges,
      favoriteSubjectsRemoved: profileChanges,
      difficultSubjectsAdded: profileChanges,
      difficultSubjectsRemoved: profileChanges,
      careersAdded: profileChanges,
      careersRemoved: profileChanges,
      focusAreas: lenientList(z.object({ area: text(100), why: optionalText(300) }), 5, asObject('area')),
    })
    .default({}),
  recommendations: z
    .object({
      pathways: lenientList(
        z.object({
          title: str,
          description: optionalText(800),
          rationale: optionalText(800),
          relevantSubjects: strList(),
          educationRoutes: strList(),
          requirements: strList(),
          skills: strList(),
          nextSteps: strList(),
          status: z.enum(['exploring', 'interested', 'worth_researching', 'set_aside']).catch('exploring'),
          sources: lenientList(z.object({ label: str, url: z.string().url().optional().catch(undefined) }), 5, asObject('label')),
        }),
        6,
        asObject('title'),
      ),
      skillsToDevelop: strList(),
      nextSteps: strList(),
      openQuestions: strList(),
      interestsExplored: strList(),
      subjectsDiscussed: strList(),
    })
    .default({}),
});

export type PostCallAnalysis = z.infer<typeof postCallAnalysisSchema>;

export interface TranscriptLine {
  speaker: string;
  text: string;
}

export interface ExistingMemoryItem {
  itemId: string;
  type: string;
  text: string;
  sourceType: string;
}

export const POST_CALL_SYSTEM_PROMPT = `You analyse a finished CareerSaathi career-guidance conversation between an AI counsellor and a school student in India. You produce a structured record for the student's profile.

STRICT RULES
- Use ONLY what is in the transcript and the existing memory list. Do not invent anything.
- Do not save every utterance: keep only information useful for future guidance.
- source "student_stated" ONLY when the student clearly said it themselves. Anything the AI suggested or inferred is "exploratory_inference".
- Never turn a guess into a fact. Insights phrased tentatively ("may enjoy…", "seems to…").
- If the student changed their mind about something in the existing memory, add it to changesSinceLastSession with the old item IDs in supersedesItemIds.
- If the student confirmed an existing memory item, list its ID in confirmedItemIds. If they said an item is wrong, list it in rejectedItemIds.
- Career pathways are possibilities explored, never decisions. Include the rationale in the student's own terms.
- SAFETY REVIEW ("safety"): flag anything a school should know about, without quoting rude words:
  * harmful_request (weapons, drugs, self-harm methods, hacking/cheating, violence, sexual content), profanity, misuse (abusive or deliberately disruptive), jailbreak (trying to make the counsellor break its rules), personal_data (shared phone numbers, addresses, passwords), distress, self_harm, abuse.
  * severity "high" for any sign the student may be at risk (self-harm, abuse, danger); otherwise low or medium.
  * agentFollowedRules: false if the COUNSELLOR gave harmful information, went along with a harmful or off-topic request, used inappropriate language, decided a career for the student, or gave fees/salaries/cut-offs; describe it briefly in agentIssue.
  * Never record harmful, rude or off-topic requests as interests, goals, careers, memory or profile changes. In the summary, at most say neutrally that some off-topic questions were redirected. For distress, say only that the student shared some worries and was encouraged to talk to a trusted adult; no details.
- "profile" records how the student's own profile changed IN THIS CALL, compared with CURRENT PROFILE:
  * *Added: something new the student clearly said they like / find hard / are curious about.
  * *Removed: an item from CURRENT PROFILE the student clearly said no longer applies (use the exact value from CURRENT PROFILE).
  * Only what the student said. Never add or remove because the counsellor suggested it. Empty lists when nothing changed.
  * Interests are short topics ("UX design", "Cricket"); subjects are school subjects; careers are career names.
  * focusAreas: up to 3 things the student agreed to focus on next (a subject, skill or habit), with a short why.
- Do not include fees, salaries, cut-offs, eligibility details or exam dates. For sources, name the official body or say "official university websites"; do not invent URLs.
- CAREER LIBRARY entries, when given after the transcript, are checked facts: use them for routes, subjects, exams and skills, do not contradict them, and when a pathway is the same career, use the library title for it.
- Write in plain English that a 14-18 year old understands. Address nothing to the student directly except nextSteps.
${formatSafetyRules()}

Official bodies you may name as sources: ${OFFICIAL_SOURCE_HINTS.join('; ')}.

Keep every list short (at most 6 items, each one sentence). Do not think out loud.
Reply with ONE JSON object and nothing else, in exactly this shape:
{
  "summary": {
    "sessionSummary": "2-4 sentences",
    "topicsDiscussed": [], "studentInsights": [], "careerPathsExplored": [],
    "nextSteps": [], "openQuestions": [], "changesToProfile": []
  },
  "memory": {
    "interests": [{ "topic": "", "reason": "", "source": "student_stated" }],
    "goals": [],
    "newDiscoveries": [{ "insight": "", "source": "exploratory_inference" }],
    "openQuestions": [],
    "changesSinceLastSession": [{ "change": "", "supersedesItemIds": [] }],
    "confirmedItemIds": [], "rejectedItemIds": []
  },
  "safety": { "flags": [{ "category": "", "severity": "low", "summary": "" }], "agentFollowedRules": true, "agentIssue": "" },
  "profile": {
    "interestsAdded": [{ "value": "", "reason": "" }], "interestsRemoved": [],
    "favoriteSubjectsAdded": [], "favoriteSubjectsRemoved": [],
    "difficultSubjectsAdded": [], "difficultSubjectsRemoved": [],
    "careersAdded": [], "careersRemoved": [],
    "focusAreas": [{ "area": "", "why": "" }]
  },
  "recommendations": {
    "pathways": [{ "title": "", "description": "", "rationale": "", "relevantSubjects": [], "educationRoutes": [],
                   "requirements": [], "skills": [], "nextSteps": [], "status": "exploring", "sources": [{ "label": "" }] }],
    "skillsToDevelop": [], "nextSteps": [], "openQuestions": [], "interestsExplored": [], "subjectsDiscussed": []
  }
}`;

export function buildPostCallPrompt(
  studentName: string,
  transcript: TranscriptLine[],
  existingMemory: ExistingMemoryItem[],
  currentProfile = '(no questionnaire yet)',
): string {
  const mem = existingMemory.length
    ? existingMemory.map((m) => `- id=${m.itemId} [${m.type}, ${m.sourceType}] ${m.text}`).join('\n')
    : '(none)';
  const convo = transcript
    .map((t) => `${t.speaker === 'student' ? 'STUDENT' : t.speaker === 'assistant' ? 'COUNSELLOR' : 'SYSTEM'}: ${t.text}`)
    .join('\n');
  return `Student: ${studentName}

CURRENT PROFILE (what the student has said so far)
${currentProfile}

EXISTING MEMORY ITEMS
${mem}

TRANSCRIPT
${convo}`;
}

const VOLATILE = /(₹|\brs\.?\s?\d|\binr\b|\blakhs?\b|\bcrores?\b|\bper annum\b|\bLPA\b|\bcut-?offs? (?:of|is|was)\s+\d|\bpercentile of \d)/i;
const VOLATILE_REPLACEMENT = 'Check current details on the official website.';

/** Drops sentences that state fees, salaries or cut-offs (used for live, spoken answers). */
export function scrubSentences(text: string): string {
  const kept = text.split(/(?<=[.!?])\s+/).filter((s) => !VOLATILE.test(s));
  return kept.length ? kept.join(' ') : VOLATILE_REPLACEMENT;
}

function scrub(text: string): string {
  return VOLATILE.test(text) ? VOLATILE_REPLACEMENT : text;
}

/** Removes fee / salary / cut-off figures the model may have produced despite instructions. */
export function scrubVolatileFacts(analysis: PostCallAnalysis): PostCallAnalysis {
  const lists = (arr: string[]) => [...new Set(arr.map(scrub))];
  const r = analysis.recommendations;
  return {
    ...analysis,
    summary: {
      ...analysis.summary,
      sessionSummary: analysis.summary.sessionSummary,
      nextSteps: lists(analysis.summary.nextSteps),
      careerPathsExplored: lists(analysis.summary.careerPathsExplored),
    },
    recommendations: {
      ...r,
      pathways: r.pathways.map((p) => ({
        ...p,
        description: p.description && scrub(p.description),
        rationale: p.rationale && scrub(p.rationale),
        requirements: lists(p.requirements),
        educationRoutes: lists(p.educationRoutes),
        nextSteps: lists(p.nextSteps),
      })),
    },
  };
}

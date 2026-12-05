import { CareerRecommendationModel, CounsellingSessionModel, type CareerRecommendation, type CounsellingSessionDoc } from '../models';
import type { PostCallAnalysis } from '../agents/profileExtractor';
import type { AuthContext } from './authService';
import type { GenerationResult } from './bedrockService';
import { isStaff } from '../middleware/authorize';

type RecDoc = CareerRecommendation & { _id?: unknown };

function serializePathway(p: Record<string, any>, sessionId: string) {
  return {
    title: p.title,
    description: p.description ?? undefined,
    rationale: p.rationale ?? undefined,
    relevantSubjects: p.relevantSubjects ?? [],
    educationRoutes: p.educationRoutes ?? [],
    requirements: p.requirements ?? [],
    skills: p.skills ?? [],
    nextSteps: p.nextSteps ?? [],
    sources: (p.sources ?? []).map((s: { label: string; url?: string }) => ({ label: s.label, url: s.url ?? undefined })),
    needsVerification: p.needsVerification ?? true,
    status: p.status ?? 'exploring',
    sessionId,
  };
}

/** shared/types/student.ts → CareerRecommendations (one session). */
export function serializeRecommendation(doc: RecDoc) {
  return {
    studentId: doc.studentId,
    sessionId: doc.sessionId,
    pathways: (doc.pathways ?? []).map((p) => serializePathway(p, doc.sessionId)),
    nextSteps: doc.preparationSteps ?? [],
    skillsToDevelop: doc.skillsToDevelop ?? [],
    openQuestions: doc.openQuestions ?? [],
    subjectsDiscussed: doc.subjectsDiscussed ?? [],
    interestsExplored: doc.interestsExplored ?? [],
    officialSources: doc.officialSources ?? [],
    generatedAt: doc.generatedAt ? new Date(doc.generatedAt).toISOString() : undefined,
    isMock: doc.isMock || undefined,
  };
}

export async function saveRecommendations(
  session: CounsellingSessionDoc,
  rec: PostCallAnalysis['recommendations'],
  meta: GenerationResult,
) {
  const sources = new Map<string, { label: string; url?: string }>();
  for (const p of rec.pathways) for (const s of p.sources) sources.set(s.label, s);
  return CareerRecommendationModel.findOneAndUpdate(
    { sessionId: session.sessionId },
    {
      $set: {
        studentId: session.studentId,
        institutionId: session.institutionId,
        pathways: rec.pathways.map((p) => ({ ...p, needsVerification: true })),
        rationale: rec.pathways.map((p) => p.rationale).filter(Boolean).join(' '),
        requirements: [...new Set(rec.pathways.flatMap((p) => p.requirements))],
        preparationSteps: rec.nextSteps,
        officialSources: [...sources.values()],
        skillsToDevelop: rec.skillsToDevelop,
        openQuestions: rec.openQuestions,
        interestsExplored: rec.interestsExplored,
        subjectsDiscussed: rec.subjectsDiscussed,
        generatedAt: new Date(),
        generatedBy: { provider: meta.provider, model: meta.model },
        isMock: meta.isMock,
      },
    },
    { upsert: true, new: true },
  );
}

/** Staff only see recommendations from sessions the student chose to share. */
async function visibleSessionFilter(auth: AuthContext, studentId: string): Promise<Record<string, unknown>> {
  if (!isStaff(auth)) return { studentId };
  const shared = await CounsellingSessionModel.find({ studentId, summaryShared: true }).select('sessionId').lean();
  return { studentId, sessionId: { $in: shared.map((s) => s.sessionId) } };
}

/**
 * Student-level view: every pathway explored so far (latest discussion of each title wins),
 * with next steps and open questions from the most recent session that has them.
 */
export async function getStudentRecommendations(auth: AuthContext, studentId: string) {
  const docs = (await CareerRecommendationModel.find(await visibleSessionFilter(auth, studentId))
    .sort({ generatedAt: -1 })
    .lean()) as RecDoc[];

  const seen = new Set<string>();
  const pathways = [];
  for (const d of docs) {
    for (const p of d.pathways ?? []) {
      const key = p.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      pathways.push(serializePathway(p, d.sessionId));
    }
  }
  const firstWith = <K extends keyof RecDoc>(k: K) => docs.find((d) => Array.isArray(d[k]) && (d[k] as unknown[]).length)?.[k] ?? [];
  const unionOf = (k: 'interestsExplored' | 'subjectsDiscussed') => [...new Set(docs.flatMap((d) => d[k] ?? []))];

  return {
    studentId,
    pathways,
    nextSteps: firstWith('preparationSteps') as string[],
    skillsToDevelop: firstWith('skillsToDevelop') as string[],
    openQuestions: firstWith('openQuestions') as string[],
    interestsExplored: unionOf('interestsExplored'),
    subjectsDiscussed: unionOf('subjectsDiscussed'),
    generatedAt: docs[0]?.generatedAt ? new Date(docs[0].generatedAt).toISOString() : undefined,
  };
}

export async function getSessionRecommendations(session: CounsellingSessionDoc) {
  const doc = (await CareerRecommendationModel.findOne({ sessionId: session.sessionId }).lean()) as RecDoc | null;
  if (!doc) return { studentId: session.studentId, sessionId: session.sessionId, pathways: [] };
  return serializeRecommendation(doc);
}

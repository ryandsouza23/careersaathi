import {
  CounsellingSessionModel,
  SessionSummaryModel,
  type CounsellingSessionDoc,
  type SessionSummary,
} from '../models';
import type { PostCallAnalysis } from '../agents/profileExtractor';
import { Errors } from '../utils/apiResponse';
import type { AuthContext } from './authService';
import type { GenerationResult } from './bedrockService';
import { isStaff } from '../middleware/authorize';
import { teacherAccess } from './recordShareService';

export function serializeSummary(
  doc: SessionSummary & { _id?: unknown },
  session: Pick<CounsellingSessionDoc, 'sessionId' | 'startedAt' | 'durationSeconds'>,
  visibility: 'full' | 'shared',
) {
  return {
    sessionId: session.sessionId,
    date: session.startedAt ? new Date(session.startedAt).toISOString() : undefined,
    duration: session.durationSeconds ?? undefined,
    sessionSummary: doc.sessionSummary,
    topicsDiscussed: doc.topicsDiscussed ?? [],
    // Private reflections are only ever sent to the student.
    studentInsights: visibility === 'full' ? doc.studentInsights ?? [] : [],
    careerPathsExplored: doc.careerPathsExplored ?? [],
    nextSteps: doc.nextSteps ?? [],
    openQuestions: doc.openQuestions ?? [],
    changesToProfile: visibility === 'full' ? doc.changesToProfile ?? [] : [],
    generatedAt: doc.generatedAt ? new Date(doc.generatedAt).toISOString() : undefined,
    generatedBy: doc.generatedBy?.provider ? doc.generatedBy : undefined,
    isMock: doc.isMock || undefined,
    visibility,
  };
}

export async function saveSummary(
  session: CounsellingSessionDoc,
  summary: PostCallAnalysis['summary'],
  meta: GenerationResult,
) {
  const doc = await SessionSummaryModel.findOneAndUpdate(
    { sessionId: session.sessionId },
    {
      $set: {
        ...summary,
        studentId: session.studentId,
        institutionId: session.institutionId,
        generatedAt: new Date(),
        generatedBy: { provider: meta.servedBy ? `${meta.provider} (${meta.servedBy})` : meta.provider, model: meta.model },
        isMock: meta.isMock,
      },
    },
    { upsert: true, new: true },
  );
  await CounsellingSessionModel.updateOne(
    { _id: session._id },
    { summaryId: doc._id, topics: summary.topicsDiscussed.slice(0, 8) },
  );
  return doc;
}

/** Applies the summary visibility rules from the API contract. */
export async function getSummaryForViewer(auth: AuthContext, session: CounsellingSessionDoc) {
  if (isStaff(auth) && !session.summaryShared && !(await teacherAccess(auth, session.sessionId)).summary) {
    throw Errors.summaryNotShared();
  }
  const doc = await SessionSummaryModel.findOne({ sessionId: session.sessionId }).lean();
  if (!doc) throw Errors.summaryNotReady();
  return serializeSummary(doc, session, isStaff(auth) ? 'shared' : 'full');
}

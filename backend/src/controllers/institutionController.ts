import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { requireAuth } from '../middleware/authenticate';
import { loadAccessibleStudent, staffSessionFilter, staffStudentFilter } from '../middleware/authorize';
import {
  AcademicRecordModel,
  CounsellingSessionModel,
  SessionSummaryModel,
  StudentInterestModel,
  StudentModel,
} from '../models';
import { serializeSession } from '../services/counsellingService';
import { getMemoryForViewer } from '../services/memoryService';
import { getStudentView, listStudents, serializeInterests } from '../services/studentService';
import { sendSuccess } from '../utils/apiResponse';
import { listSafetyEvents, markSafetyEventReviewed } from '../services/safetyService';

const q = (req: Request) => ((req as Request & { validatedQuery?: Record<string, any> }).validatedQuery ?? {}) as Record<string, any>;

function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function dashboard(req: Request, res: Response) {
  const auth = requireAuth(req);
  const sFilter = staffStudentFilter(auth);
  const sessFilter = await staffSessionFilter(auth);
  const studentIds = (await StudentModel.find(sFilter).select('studentId').lean()).map((s) => s.studentId);

  const sixMonthsAgo = new Date();
  sixMonthsAgo.setUTCDate(1);
  sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 5);
  sixMonthsAgo.setUTCHours(0, 0, 0, 0);

  const [students, profilesCompleted, sessions, needsFollowUp, recentSessions, byMonth, newStudents, completedProfiles, records] =
    await Promise.all([
      StudentModel.countDocuments(sFilter),
      StudentModel.countDocuments({ ...sFilter, profileStatus: 'completed' }),
      CounsellingSessionModel.countDocuments({ ...sessFilter, status: 'completed' }),
      StudentModel.countDocuments({ ...sFilter, needsFollowUp: true }),
      CounsellingSessionModel.find(sessFilter).sort({ requestedAt: -1 }).limit(5).lean(),
      CounsellingSessionModel.aggregate<{ _id: string; count: number }>([
        // Aggregations are not cast by Mongoose: institutionId must be an ObjectId here.
        {
          $match: {
            ...sessFilter,
            institutionId: new Types.ObjectId(auth.institutionId),
            status: 'completed',
            startedAt: { $gte: sixMonthsAgo },
          },
        },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$startedAt' } }, count: { $sum: 1 } } },
      ]),
      StudentModel.find(sFilter).sort({ createdAt: -1 }).limit(5).lean(),
      StudentInterestModel.find({ studentId: { $in: studentIds }, status: 'completed' }).sort({ updatedAt: -1 }).limit(5).lean(),
      AcademicRecordModel.find({ studentId: { $in: studentIds } }).sort({ createdAt: -1 }).limit(5).lean(),
    ]);

  const nameOf = new Map((await StudentModel.find({ studentId: { $in: studentIds } }).select('studentId name').lean()).map((s) => [s.studentId, s.name]));
  const completedSessions = await CounsellingSessionModel.find({ ...sessFilter, status: 'completed' }).sort({ endedAt: -1 }).limit(5).lean();

  const activity = [
    ...completedSessions.map((s) => ({
      id: `session-${s.sessionId}`,
      type: 'session_completed',
      studentId: s.studentId,
      studentName: s.studentName ?? undefined,
      description: 'Completed a counselling session',
      timestamp: new Date(s.endedAt ?? s.startedAt ?? s.requestedAt!).toISOString(),
    })),
    ...newStudents.map((s) => ({
      id: `student-${s.studentId}`,
      type: 'student_created',
      studentId: s.studentId,
      studentName: s.name,
      description: `Added to Class ${s.class}`,
      timestamp: new Date(s.createdAt!).toISOString(),
    })),
    ...completedProfiles.map((i) => ({
      id: `profile-${i.studentId}`,
      type: 'profile_completed',
      studentId: i.studentId,
      studentName: nameOf.get(i.studentId),
      description: 'Completed the interests questionnaire',
      timestamp: new Date(i.updatedAt!).toISOString(),
    })),
    ...records.map((r) => ({
      id: `record-${r._id}`,
      type: 'record_added',
      studentId: r.studentId,
      studentName: nameOf.get(r.studentId),
      description: `${r.subject} result added`,
      timestamp: new Date(r.createdAt!).toISOString(),
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 10);

  const counts = new Map(byMonth.map((m) => [m._id, m.count]));
  const sessionsByMonth = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(sixMonthsAgo);
    d.setUTCMonth(d.getUTCMonth() + i);
    const key = monthKey(d);
    return { month: key, count: counts.get(key) ?? 0 };
  });

  return sendSuccess(
    res,
    {
      totals: { students, profilesCompleted, sessions, needsFollowUp },
      recentActivity: activity,
      recentSessions: recentSessions.map(serializeSession),
      sessionsByMonth,
    },
    'Dashboard retrieved',
  );
}

export async function safetyEvents(req: Request, res: Response) {
  const status = q(req).status;
  return sendSuccess(res, await listSafetyEvents(requireAuth(req), { status }), 'Safety alerts');
}

export async function reviewSafetyEvent(req: Request, res: Response) {
  return sendSuccess(res, await markSafetyEventReviewed(requireAuth(req), String(req.params.id)), 'Marked as reviewed');
}

export async function students(req: Request, res: Response) {
  const auth = requireAuth(req);
  const list = await listStudents(staffStudentFilter(auth), q(req));
  return sendSuccess(res, list, `${list.length} students`);
}

export async function sessions(req: Request, res: Response) {
  const auth = requireAuth(req);
  const query = q(req);
  const filter: Record<string, unknown> = { ...(await staffSessionFilter(auth)) };
  if (query.status) filter.status = query.status;
  if (query.studentId) filter.studentId = query.studentId;
  if (query.from || query.to) {
    filter.requestedAt = {
      ...(query.from ? { $gte: new Date(query.from) } : {}),
      ...(query.to ? { $lte: new Date(query.to) } : {}),
    };
  }
  const list = await CounsellingSessionModel.find(filter).sort({ requestedAt: -1 }).limit(query.limit ?? 200).lean();
  return sendSuccess(res, list.map(serializeSession), `${list.length} sessions`);
}

/**
 * Staff view of one student: profile, questionnaire, and only what the student chose to share
 * from their sessions. AI hypotheses and private reflections are never included.
 */
export async function studentDetail(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  const [view, interests, memory, shared] = await Promise.all([
    getStudentView(student, { includeCallChanges: false }),
    StudentInterestModel.findOne({ studentId: student.studentId }).lean(),
    getMemoryForViewer(auth, student.studentId),
    CounsellingSessionModel.find({ studentId: student.studentId, summaryShared: true }).select('sessionId').lean(),
  ]);
  const summaries = await SessionSummaryModel.find({ sessionId: { $in: shared.map((s) => s.sessionId) } }).lean();
  const careerPathwaysExplored = [...new Set(summaries.flatMap((s) => s.careerPathsExplored ?? []))];

  return sendSuccess(
    res,
    {
      student: view,
      interests: interests ? serializeInterests(student.studentId, interests, { includeCallChanges: false }) : null,
      aiInsights: memory.items,
      careerPathwaysExplored,
    },
    'Student retrieved successfully',
  );
}

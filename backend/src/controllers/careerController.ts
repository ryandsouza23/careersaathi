import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { isStaff, loadAccessibleSession, loadAccessibleStudent } from '../middleware/authorize';
import { getSessionRecommendations, getStudentRecommendations } from '../services/recommendationService';
import { Errors, sendSuccess } from '../utils/apiResponse';

export async function studentRecommendations(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  return sendSuccess(res, await getStudentRecommendations(auth, student.studentId), 'Recommendations retrieved');
}

export async function sessionRecommendations(req: Request, res: Response) {
  const auth = requireAuth(req);
  const session = await loadAccessibleSession(auth, String(req.params.sessionId));
  if (isStaff(auth) && !session.summaryShared) throw Errors.summaryNotShared();
  return sendSuccess(res, await getSessionRecommendations(session), 'Recommendations retrieved');
}

import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { loadAccessibleStudent } from '../middleware/authorize';
import { cancelFollowUp, listFollowUps } from '../services/followUpService';
import { callMeNowForFollowUp } from '../services/followUpScheduler';
import { sendSuccess } from '../utils/apiResponse';

/** GET /api/students/:studentId/follow-ups → { upcoming, items }. Staff see dates only, not topics. */
export async function list(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  return sendSuccess(res, await listFollowUps(auth, student.studentId), 'Follow-ups');
}

/** DELETE /api/follow-ups/:followUpId (student). */
export async function cancel(req: Request, res: Response) {
  return sendSuccess(res, await cancelFollowUp(requireAuth(req), String(req.params.followUpId)), 'Follow-up cancelled');
}

/** POST /api/follow-ups/:followUpId/call-me (student): ring my registered mobile now. */
export async function callMe(req: Request, res: Response) {
  return sendSuccess(res, await callMeNowForFollowUp(requireAuth(req), String(req.params.followUpId)), 'Calling your phone');
}

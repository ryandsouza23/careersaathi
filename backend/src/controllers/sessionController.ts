import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { isStaff, loadAccessibleSession } from '../middleware/authorize';
import * as counselling from '../services/counsellingService';
import { getSummaryForViewer } from '../services/summaryService';
import { getTranscript } from '../services/transcriptService';
import * as shares from '../services/recordShareService';
import { AppError, Errors, sendSuccess } from '../utils/apiResponse';

const load = (req: Request) => loadAccessibleSession(requireAuth(req), String(req.params.sessionId));

function studentOnly(req: Request) {
  if (requireAuth(req).role !== 'student') throw Errors.forbidden('Only the student can do that.');
}

export async function getSession(req: Request, res: Response) {
  const session = await load(req);
  return sendSuccess(res, counselling.serializeSession(session), 'Session retrieved');
}

export async function getSummary(req: Request, res: Response) {
  const session = await load(req);
  return sendSuccess(res, await getSummaryForViewer(requireAuth(req), session), 'Summary retrieved');
}

export async function getTranscriptHandler(req: Request, res: Response) {
  const auth = requireAuth(req);
  const session = await load(req);
  if (isStaff(auth) && !(await shares.teacherAccess(auth, session.sessionId)).transcript) throw Errors.transcriptPrivate();
  return sendSuccess(res, await getTranscript(session), 'Transcript retrieved');
}

export async function share(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  session.summaryShared = req.body.shared;
  await session.save();
  return sendSuccess(res, counselling.serializeSession(session), req.body.shared ? 'Summary shared with your school' : 'Summary is now private');
}

export async function end(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  return sendSuccess(res, await counselling.endSessionByStudent(session), 'Call ended');
}

export async function transcriptSegments(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  return sendSuccess(res, await counselling.ingestClientTranscript(session, req.body.segments), 'Transcript received');
}

export async function phoneCode(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  return sendSuccess(res, await counselling.refreshPhoneCode(session), 'New code ready');
}

export async function recording(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  return sendSuccess(res, await counselling.getRecordingLink(session), 'Recording link (expires soon)');
}

export async function regenerateSummary(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  if (session.status !== 'completed') throw new AppError(409, 'SESSION_NOT_COMPLETED', 'The session has not finished yet.');
  await counselling.finalizeSession(session.sessionId, { force: true });
  return sendSuccess(res, await getSummaryForViewer(requireAuth(req), session), 'Summary generated');
}

// ---- Teacher requests and student shares (summary / transcript) ----

export async function listAccess(req: Request, res: Response) {
  const session = await load(req);
  return sendSuccess(res, await shares.listForSession(requireAuth(req), session), 'Sharing retrieved');
}

export async function requestAccess(req: Request, res: Response) {
  const session = await load(req);
  const data = await shares.requestRecords(requireAuth(req), session, req.body);
  return sendSuccess(res, data, 'Request sent to the student', 201);
}

export async function shareWithTeacher(req: Request, res: Response) {
  studentOnly(req);
  const session = await load(req);
  const data = await shares.shareWithTeacher(requireAuth(req), session, req.body);
  return sendSuccess(res, data, `Shared with ${data.teacherName ?? 'your teacher'}`, 201);
}

export async function respondToRequest(req: Request, res: Response) {
  const data = await shares.respond(requireAuth(req), String(req.params.shareId), req.body.approve);
  return sendSuccess(res, data, req.body.approve ? 'Shared with your teacher' : 'Request declined');
}

export async function withdrawShare(req: Request, res: Response) {
  const data = await shares.withdraw(requireAuth(req), String(req.params.shareId));
  return sendSuccess(res, data, data.status === 'revoked' ? 'Stopped sharing' : data.status === 'cancelled' ? 'Request cancelled' : 'Request declined');
}

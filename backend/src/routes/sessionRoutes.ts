import { Router } from 'express';
import * as sessions from '../controllers/sessionController';
import { authenticate } from '../middleware/authenticate';
import { validateRequest } from '../middleware/validateRequest';
import { recordRequestBody, recordShareBody, sessionIdParam, shareBody, transcriptSegmentsBody } from '../validators/schemas';

export const sessionRoutes = Router();
sessionRoutes.use(authenticate);
const byId = validateRequest({ params: sessionIdParam });
sessionRoutes.get('/:sessionId', byId, sessions.getSession);
sessionRoutes.get('/:sessionId/summary', byId, sessions.getSummary);
sessionRoutes.get('/:sessionId/transcript', byId, sessions.getTranscriptHandler);
// Additions to the contract (student only):
sessionRoutes.put('/:sessionId/share', validateRequest({ params: sessionIdParam, body: shareBody }), sessions.share);
sessionRoutes.post('/:sessionId/end', byId, sessions.end);
sessionRoutes.post(
  '/:sessionId/transcript-segments',
  validateRequest({ params: sessionIdParam, body: transcriptSegmentsBody }),
  sessions.transcriptSegments,
);
sessionRoutes.post('/:sessionId/summary/regenerate', byId, sessions.regenerateSummary);
sessionRoutes.get('/:sessionId/recording', byId, sessions.recording);
sessionRoutes.post('/:sessionId/phone-code', byId, sessions.phoneCode);
// Teacher requests / student shares of the summary and transcript:
sessionRoutes.get('/:sessionId/access', byId, sessions.listAccess);
sessionRoutes.post('/:sessionId/access-requests', validateRequest({ params: sessionIdParam, body: recordRequestBody }), sessions.requestAccess);
sessionRoutes.post('/:sessionId/shares', validateRequest({ params: sessionIdParam, body: recordShareBody }), sessions.shareWithTeacher);

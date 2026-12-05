import { Router } from 'express';
import * as sessions from '../controllers/sessionController';
import { authenticate } from '../middleware/authenticate';
import { validateRequest } from '../middleware/validateRequest';
import { respondBody, shareIdParam } from '../validators/schemas';

/** Answering, stopping or cancelling a teacher request / student share. */
export const shareRoutes = Router();
shareRoutes.use(authenticate);
shareRoutes.put('/:shareId/respond', validateRequest({ params: shareIdParam, body: respondBody }), sessions.respondToRequest);
shareRoutes.delete('/:shareId', validateRequest({ params: shareIdParam }), sessions.withdrawShare);

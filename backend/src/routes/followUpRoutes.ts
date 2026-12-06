import { Router } from 'express';
import { z } from 'zod';
import * as followUps from '../controllers/followUpController';
import { authenticate } from '../middleware/authenticate';
import { validateRequest } from '../middleware/validateRequest';

export const followUpRoutes = Router();
followUpRoutes.use(authenticate);
followUpRoutes.delete('/:followUpId', validateRequest({ params: z.object({ followUpId: z.string().min(1).max(64) }) }), followUps.cancel);
followUpRoutes.post('/:followUpId/call-me', validateRequest({ params: z.object({ followUpId: z.string().min(1).max(64) }) }), followUps.callMe);

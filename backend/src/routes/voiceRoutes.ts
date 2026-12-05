import { Router } from 'express';
import * as voice from '../controllers/voiceController';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/authorize';
import { callLimiter, webhookLimiter } from '../middleware/rateLimits';
import { validateRequest } from '../middleware/validateRequest';
import { agentConfigBody, sessionIdParam, studentIdParam } from '../validators/schemas';
import { z } from 'zod';

/** Mounted at /api. */
export const voiceRoutes = Router();
voiceRoutes.post(
  '/students/:studentId/request-call',
  authenticate,
  requireRole('student'),
  callLimiter,
  validateRequest({ params: studentIdParam, body: z.object({ channel: z.literal('web').optional() }).passthrough() }),
  voice.requestCall,
);
// Provider webhooks: authenticated by the shared secret in ?key=, not by user sessions.
voiceRoutes.post('/voice/config', webhookLimiter, validateRequest({ body: agentConfigBody }), voice.agentConfig);
voiceRoutes.post('/voice/events', webhookLimiter, voice.callEvents);
voiceRoutes.get('/voice/sessions/:sessionId', authenticate, validateRequest({ params: sessionIdParam }), voice.voiceSession);

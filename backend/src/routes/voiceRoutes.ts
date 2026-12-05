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
  validateRequest({ params: studentIdParam, body: z.object({ channel: z.enum(['web', 'phone']).optional() }).passthrough() }),
  voice.requestCall,
);
// Provider webhooks: authenticated by the shared secret in ?key=, not by user sessions.
voiceRoutes.post('/voice/config', webhookLimiter, validateRequest({ body: agentConfigBody }), voice.agentConfig);
voiceRoutes.post('/voice/events', webhookLimiter, voice.callEvents);
voiceRoutes.post(
  '/voice/tools/:sessionId/career-insight',
  webhookLimiter,
  validateRequest({ params: sessionIdParam, body: z.object({ question: z.string().trim().min(2).max(1000) }).passthrough() }),
  voice.careerInsightTool,
);
voiceRoutes.post(
  '/voice/tools/:attemptId/verify-code',
  webhookLimiter,
  validateRequest({
    params: z.object({ attemptId: z.string().regex(/^PA-[A-Za-z0-9_-]{4,40}$/) }),
    body: z.object({ code: z.union([z.string().max(40), z.number()]) }).passthrough(),
  }),
  voice.verifyCodeTool,
);
voiceRoutes.get('/voice/sessions/:sessionId', authenticate, validateRequest({ params: sessionIdParam }), voice.voiceSession);

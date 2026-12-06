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
  validateRequest({
    params: sessionIdParam,
    body: z.object({ question: z.string().trim().min(2).max(1000), what_we_learned: z.string().max(3000).optional() }).passthrough(),
  }),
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
voiceRoutes.post(
  '/voice/tools/:sessionId/verify-student',
  webhookLimiter,
  validateRequest({
    params: sessionIdParam,
    body: z.object({ digits: z.union([z.string().max(40), z.number()]).optional(), code: z.union([z.string().max(40), z.number()]).optional() }).passthrough(),
  }),
  voice.verifyStudentTool,
);
voiceRoutes.post(
  '/voice/tools/:sessionId/schedule-follow-up',
  webhookLimiter,
  validateRequest({
    params: sessionIdParam,
    body: z
      .object({
        date: z.string().max(40),
        time: z.string().max(20),
        topics: z.union([z.string().max(600), z.array(z.string().max(120)).max(10)]).optional(),
        channel: z.string().max(20).optional(),
      })
      .passthrough(),
  }),
  voice.scheduleFollowUpTool,
);
voiceRoutes.post(
  '/voice/tools/:sessionId/report-concern',
  webhookLimiter,
  validateRequest({
    params: sessionIdParam,
    body: z.object({ category: z.string().max(40), severity: z.string().max(10).optional(), note: z.string().max(1000).optional() }).passthrough(),
  }),
  voice.reportConcernTool,
);
voiceRoutes.post(
  '/voice/tools/:sessionId/switch-language',
  webhookLimiter,
  validateRequest({ params: sessionIdParam, body: z.object({ language: z.string().max(60), reason: z.string().max(40).optional() }).passthrough() }),
  voice.switchLanguageTool,
);
voiceRoutes.get('/voice/sessions/:sessionId', authenticate, validateRequest({ params: sessionIdParam }), voice.voiceSession);

import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { loadAccessibleSession, loadAccessibleStudent } from '../middleware/authorize';
import * as counselling from '../services/counsellingService';
import { verifyWebhookKey } from '../services/heykoalaService';
import { AppError, sendSuccess } from '../utils/apiResponse';
import { logger } from '../utils/logger';

function assertWebhookKey(req: Request) {
  if (!verifyWebhookKey(req.query.key)) {
    logger.warn({ path: req.path }, 'Rejected webhook with an invalid key');
    throw new AppError(401, 'INVALID_WEBHOOK_KEY', 'Webhook authentication failed.');
  }
}

export async function requestCall(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  const data = await counselling.requestCall(auth, student);
  return sendSuccess(res, data, data.mock ? 'Mock call created (no real agent)' : 'Call created. Join when ready.', 201);
}

/**
 * Hey Koala agent configuration webhook. Responds with the raw agent configuration JSON
 * (not the API envelope), because that is what the provider reads.
 */
export async function agentConfig(req: Request, res: Response) {
  assertWebhookKey(req);
  const config = await counselling.handleAgentConfig(req.body ?? {});
  return res.status(200).json(config);
}

/** Hey Koala call-event webhook (call_event_webhook.webhook_url). */
export async function callEvents(req: Request, res: Response) {
  assertWebhookKey(req);
  const result = await counselling.handleCallEvent(req.body ?? {});
  return sendSuccess(res, result, 'Event received');
}

export async function voiceSession(req: Request, res: Response) {
  const session = await loadAccessibleSession(requireAuth(req), String(req.params.sessionId));
  return sendSuccess(res, counselling.serializeVoiceState(session), 'Session status');
}

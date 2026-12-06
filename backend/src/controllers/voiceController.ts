import type { Request, Response } from 'express';
import { requireAuth } from '../middleware/authenticate';
import { loadAccessibleSession, loadAccessibleStudent } from '../middleware/authorize';
import * as counselling from '../services/counsellingService';
import { verifyWebhookKey } from '../services/heykoalaService';
import { answerCareerQuestion } from '../services/careerInsightService';
import { sessionIdForToolRef, verifyPhoneCode, verifyOutboundStudent } from '../services/phoneVerificationService';
import { bookFollowUpFromCall } from '../services/followUpService';
import { agentReportConcern } from '../services/safetyService';
import { requestLanguageSwitch } from '../services/languageService';
import { AppError, sendSuccess } from '../utils/apiResponse';
import { logger } from '../utils/logger';

function assertWebhookKey(req: Request) {
  if (!verifyWebhookKey(req.query.key ?? req.get('x-webhook-key'))) {
    logger.warn({ path: req.path }, 'Rejected webhook with an invalid key');
    throw new AppError(401, 'INVALID_WEBHOOK_KEY', 'Webhook authentication failed.');
  }
}

export async function requestCall(req: Request, res: Response) {
  const auth = requireAuth(req);
  const student = await loadAccessibleStudent(auth, String(req.params.studentId));
  const channel = req.body?.channel === 'phone' ? 'phone' : 'web';
  const data = await counselling.requestCall(auth, student, channel);
  const message = data.mock
    ? 'Mock call created (no real agent)'
    : channel === 'phone'
      ? 'Calling your registered mobile now.'
      : 'Call created. Join when ready.';
  return sendSuccess(res, data, message, 201);
}

/** ?session=CS-… on webhook URLs for outbound calls (whose requests carry no metadata). */
function querySession(req: Request): string | undefined {
  const v = req.query?.session;
  return typeof v === 'string' && /^CS-\d{1,10}$/.test(v) ? v : undefined;
}

/**
 * Hey Koala agent configuration webhook. Responds with the raw agent configuration JSON
 * (not the API envelope), because that is what the provider reads.
 */
export async function agentConfig(req: Request, res: Response) {
  assertWebhookKey(req);
  try {
    const config = await counselling.handleAgentConfig(req.body ?? {}, querySession(req));
    logger.info(
      { sessionId: req.body?.metadata?.sessionId ?? querySession(req), roomName: req.body?.room_name },
      'Agent config sent to Hey Koala',
    );
    return res.status(200).json(config);
  } catch (err) {
    // The guide's documented way to refuse a call is {"allow": false} (HTTP 200).
    if (err instanceof AppError && err.status < 500) {
      logger.warn(
        { code: err.code, sessionId: req.body?.metadata?.sessionId ?? querySession(req), roomName: req.body?.room_name },
        'Agent config refused',
      );
      return res.status(200).json({ allow: false, reason: err.code });
    }
    throw err;
  }
}

/** Hey Koala call-event webhook (call_event_webhook.webhook_url). */
export async function callEvents(req: Request, res: Response) {
  assertWebhookKey(req);
  const result = await counselling.handleCallEvent(req.body ?? {}, querySession(req));
  return sendSuccess(res, result, 'Event received');
}

export async function voiceSession(req: Request, res: Response) {
  const auth = requireAuth(req);
  const session = await loadAccessibleSession(auth, String(req.params.sessionId));
  return sendSuccess(res, counselling.serializeVoiceState(session, { forStudent: auth.role === 'student' }), 'Session status');
}

/**
 * The live agent's career_insight tool (declared in the agent config). Authenticated by the
 * x-webhook-key header; answers with AWS Bedrock. Raw JSON, read by the agent's LLM.
 */
export async function careerInsightTool(req: Request, res: Response) {
  assertWebhookKey(req);
  const sessionId = await sessionIdForToolRef(String(req.params.sessionId));
  if (!sessionId) {
    return res.status(200).json({ answer: 'First ask the caller for the six-digit code and check it with verify_code.' });
  }
  const result = await answerCareerQuestion(sessionId, req.body.question, req.body.what_we_learned);
  return res.status(200).json(result);
}

/** The agent's switch_language tool (language guardrail). */
export async function switchLanguageTool(req: Request, res: Response) {
  assertWebhookKey(req);
  const sessionId = await sessionIdForToolRef(String(req.params.sessionId));
  if (!sessionId) return res.status(200).json({ allowed: false, guidance: 'First ask for the six-digit code and check it with verify_code.' });
  return res.status(200).json(await requestLanguageSwitch(sessionId, req.body ?? {}));
}

/** The agent's report_concern tool (guardrails). */
export async function reportConcernTool(req: Request, res: Response) {
  assertWebhookKey(req);
  const ref = String(req.params.sessionId);
  const sessionId = await sessionIdForToolRef(ref);
  return res.status(200).json(await agentReportConcern(sessionId, ref.startsWith('PA-') ? ref : undefined, req.body ?? {}));
}

/** The agent's schedule_follow_up tool. */
export async function scheduleFollowUpTool(req: Request, res: Response) {
  assertWebhookKey(req);
  const sessionId = await sessionIdForToolRef(String(req.params.sessionId));
  if (!sessionId) {
    return res.status(200).json({ scheduled: false, message: 'First ask the caller for the six-digit code and check it with verify_code.' });
  }
  return res.status(200).json(await bookFollowUpFromCall(sessionId, req.body ?? {}));
}

/** The outbound agent's verify_student tool: last four digits of the student ID. */
export async function verifyStudentTool(req: Request, res: Response) {
  assertWebhookKey(req);
  return res.status(200).json(await verifyOutboundStudent(String(req.params.sessionId), req.body.digits ?? req.body.code));
}

/** The phone agent's verify_code tool: checks the one-time code the caller said or typed. */
export async function verifyCodeTool(req: Request, res: Response) {
  assertWebhookKey(req);
  const result = await verifyPhoneCode(String(req.params.attemptId), req.body.code);
  return res.status(200).json(result);
}

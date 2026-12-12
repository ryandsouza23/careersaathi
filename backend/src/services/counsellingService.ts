import { analyseConversation } from '../agents/counsellingEngine';
import { buildAgentConfig, buildOutboundGateConfig } from '../agents/counsellingEngine';
import { buildStudentContext } from '../agents/studentContextBuilder';
import { describeLiveVoiceModel, heyKoalaConfig } from '../config/heykoala';
import {
  ACTIVE_SESSION_STATUSES,
  ConversationMessageModel,
  CounsellingSessionModel,
  ProviderEventModel,
  StudentInterestModel,
  StudentMemoryModel,
  StudentModel,
  type CallStatus,
  type CounsellingSessionDoc,
  type StudentDoc,
} from '../models';
import { emitSessionEvent } from '../sockets/sessionSocket';
import { AppError, Errors } from '../utils/apiResponse';
import { nextSessionId } from '../utils/idGenerator';
import { logger } from '../utils/logger';
import type { AuthContext } from './authService';
import { createPhoneCall, createWebCall, normaliseCallEvent, toE164India, type NormalisedCallEvent } from './heykoalaService';
import { env } from '../config/environment';
import { sameMobile } from '../utils/ids';
import { dialInfo, isUnverifiedPhoneRoom, issuePhoneCode, startUnidentifiedCall } from './phoneVerificationService';
import { applyMemoryUpdate } from './memoryService';
import { assertCallAllowed } from './planService';
import { applyProfileUpdate, describeCurrentProfile } from './profileEvolutionService';
import { markFollowUpCompleted } from './followUpService';
import { misuseCooldownUntil, recordPostCallReview } from './safetyService';
import { followUpConfig } from '../config/followUp';
import { artifactsConfigured, fetchCallArtifacts, pullProviderTranscript } from './callArtifactsService';
import { saveRecommendations } from './recommendationService';
import { saveSummary } from './summaryService';
import { getTranscriptMessages, hasTranscript, ingestTurns, type IncomingTurn } from './transcriptService';

const ENDED = ['completed', 'failed', 'cancelled'];

// ---------------- Serialisation ----------------

/** shared/types/session.ts → SessionMeta */
export function serializeSession(s: Record<string, any>) {
  return {
    _id: String(s._id),
    sessionId: s.sessionId,
    studentId: s.studentId,
    studentName: s.studentName ?? undefined,
    studentClass: s.studentClass ?? undefined,
    institutionId: String(s.institutionId),
    status: s.status,
    channel: s.channel ?? 'web',
    direction: s.direction ?? undefined,
    startedAt: s.startedAt ? new Date(s.startedAt).toISOString() : undefined,
    endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : undefined,
    duration: s.durationSeconds ?? undefined,
    topics: s.topics ?? [],
    summaryAvailable: !!s.summaryId,
    summaryShared: !!s.summaryShared,
    transcriptAvailable: !!s.transcriptKind,
    recordingAvailable: !!s.recordingAvailable,
    identityVerified: !!s.identityVerified,
    isMock: s.isMock || undefined,
    createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : undefined,
  };
}

/** shared/types/voice.ts → VoiceSessionState */
export function serializeVoiceState(s: CounsellingSessionDoc, opts: { forStudent?: boolean } = {}) {
  return {
    ...serializeSession(s),
    // Only the student sees that support was offered, and why their call ended.
    wellbeingSupport: opts.forStudent ? !!s.wellbeingSupport : undefined,
    endReason: opts.forStudent ? s.endReason ?? undefined : undefined,
    callStatus: s.callStatus,
    room_name: s.roomName ?? undefined,
    pipelineStatus: s.pipelineStatus,
    liveVoiceModel: s.liveModel?.model ? `${s.liveModel.provider} / ${s.liveModel.model}` : undefined,
  };
}

function setCallStatus(session: CounsellingSessionDoc, status: CallStatus, extra: Record<string, unknown> = {}) {
  session.callStatus = status;
  emitSessionEvent(session.sessionId, 'call_status', { status, ...extra });
}

// ---------------- Request a call ----------------

/** Closes sessions that can no longer be live, so a student is never blocked by an abandoned call. */
async function expireStaleSessions(studentId: string) {
  const now = Date.now();
  const joinWindow = heyKoalaConfig.sessionStartWindowMinutes * 60_000;
  const maxCall = (heyKoalaConfig.maxCallDuration + 300) * 1000;
  const active = await CounsellingSessionModel.find({ studentId, status: { $in: ACTIVE_SESSION_STATUSES } });
  for (const s of active) {
    if (s.status !== 'in_progress' && now - +s.requestedAt! > joinWindow) {
      s.status = 'failed';
      s.endReason = 'agent_did_not_join';
      setCallStatus(s, 'failed', { reason: 'The call was not joined in time.' });
      await s.save();
    } else if (s.status === 'in_progress' && now - +(s.startedAt ?? s.requestedAt!) > maxCall) {
      s.status = 'completed';
      s.endedAt = new Date(+(s.startedAt ?? s.requestedAt!) + heyKoalaConfig.maxCallDuration * 1000);
      s.endReason = 'no_end_event_received';
      await s.save();
      scheduleFinalize(s.sessionId);
    }
  }
}

/**
 * A web call still marked live with no speech for 2+ minutes (the browser closed or the end event was
 * lost). Closes it and runs its summary, so it does not block a follow-up call. Returns true if closed.
 */
export async function closeIfQuietWebCall(sessionId: string, quietMs = 2 * 60_000): Promise<boolean> {
  const s = await CounsellingSessionModel.findOne({ sessionId });
  if (!s || (s.channel ?? 'web') !== 'web' || !ACTIVE_SESSION_STATUSES.includes(s.status)) return false;
  const last = await ConversationMessageModel.findOne({ sessionId }).sort({ timestamp: -1 }).select('timestamp').lean();
  const lastActivity = new Date(Math.max(+(last?.timestamp ?? 0), +(s.startedAt ?? s.requestedAt ?? 0)));
  if (Date.now() - +lastActivity < quietMs) return false;
  s.status = s.agentJoinedAt ? 'completed' : 'cancelled';
  s.endedAt ??= lastActivity;
  s.endReason = 'no_end_event_received';
  setCallStatus(s, 'ended', { reason: 'no_end_event_received' });
  await s.save();
  if (s.status === 'completed') scheduleFinalize(sessionId);
  logger.info({ sessionId }, 'Closed a quiet web call that was still marked live');
  return true;
}

export type CallChannel = 'web' | 'phone';

export async function requestCall(auth: AuthContext, student: StudentDoc, channel: CallChannel = 'web') {
  if (auth.role !== 'student' || auth.studentId !== student.studentId) {
    throw Errors.forbidden('Only the student can request their own call.');
  }
  // The school's plan: calls switched on and voice minutes left this month.
  await assertCallAllowed(student.institutionId, channel);
  // Guardrails: a short break after a call was ended for repeated misuse.
  const cooldown = await misuseCooldownUntil(student.studentId);
  if (cooldown) {
    const at = new Intl.DateTimeFormat('en-IN', { timeZone: followUpConfig.timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(cooldown);
    throw new AppError(429, 'CALL_COOLDOWN', `Let's take a short break. You can start a new call after ${at}.`, {
      availableAt: cooldown.toISOString(),
    });
  }
  await expireStaleSessions(student.studentId);
  // A call that was requested but never connected (not joined, code not used, tab closed) is
  // simply replaced by the new request.
  const abandoned = await CounsellingSessionModel.find({
    studentId: student.studentId,
    status: { $in: ['pending', 'initiated', 'connecting'] },
    agentJoinedAt: { $exists: false },
  });
  for (const old of abandoned) {
    old.status = 'cancelled';
    old.endReason = 'replaced_by_new_request';
    old.set('phoneCodeHash', undefined);
    old.phoneCodeExpiresAt = undefined;
    setCallStatus(old, 'ended', { reason: 'replaced_by_new_request' });
    await old.save();
  }
  const active = await CounsellingSessionModel.findOne({
    studentId: student.studentId,
    status: { $in: ACTIVE_SESSION_STATUSES },
  }).lean();
  if (active) {
    throw new AppError(409, 'CALL_IN_PROGRESS', 'You already have a call in progress. End it before starting a new one.', {
      sessionId: active.sessionId,
    });
  }

  const sessionId = await nextSessionId();
  const isMock = heyKoalaConfig.provider === 'mock';
  const session = await CounsellingSessionModel.create({
    sessionId,
    studentId: student.studentId,
    institutionId: student.institutionId,
    studentName: student.name,
    studentClass: student.class,
    provider: isMock ? 'mock' : 'heykoala',
    channel,
    direction: channel === 'phone' ? 'inbound' : undefined,
    studentLanguage: student.preferredLanguage ?? 'English',
    status: 'pending',
    callStatus: 'initializing',
    requestedAt: new Date(),
    isMock,
    liveModel: isMock
      ? { provider: 'mock', model: describeLiveVoiceModel() }
      : { provider: heyKoalaConfig.llm.provider, model: heyKoalaConfig.llm.model },
  });

  if (channel === 'phone') return startDialInPhoneSession(session);

  try {
    const call = await createWebCall({
      participantName: student.name,
      participantIdentity: `student-${student.studentId}-${sessionId}`,
      metadata: { studentId: student.studentId, sessionId },
    });
    session.roomName = call.roomName;
    session.agentName = call.agentName;
    session.providerCallId = call.providerCallId;
    session.status = 'initiated';
    session.callStatus = 'connecting';
    await session.save();
    logger.info({ sessionId, roomName: call.roomName, mock: call.isMock }, 'Web call created');

    return {
      sessionId,
      token: call.token,
      room_name: call.roomName,
      agent_name: call.agentName,
      livekit_url: call.livekitUrl,
      ...(call.isMock
        ? { mock: true, notice: 'MOCK MODE: no real voice agent will join this room. For local development only.' }
        : {}),
    };
  } catch (err) {
    session.status = 'failed';
    session.callStatus = 'failed';
    session.endReason = err instanceof AppError ? err.code : 'provider_error';
    await session.save();
    throw err;
  }
}



/**
 * Phone: the student dials the event number and proves who they are with the one-time code shown
 * on screen (see phoneVerificationService).
 */
async function startDialInPhoneSession(session: CounsellingSessionDoc) {
  const { dialNumber } = dialInfo();
  const isMock = heyKoalaConfig.provider === 'mock';
  if (!dialNumber || (!isMock && !heyKoalaConfig.inboundEnabled)) {
    session.status = 'failed';
    session.callStatus = 'failed';
    session.endReason = 'PHONE_NOT_CONFIGURED';
    await session.save();
    throw new AppError(503, 'PHONE_NOT_CONFIGURED', 'Phone calls are not set up yet. Please use a web call for now.');
  }
  session.status = 'initiated';
  session.callStatus = 'initializing';
  const code = await issuePhoneCode(session);
  logger.info({ sessionId: session.sessionId }, 'Phone session waiting for the student to dial in');
  return {
    sessionId: session.sessionId,
    channel: 'phone' as const,
    dialNumber,
    ...code,
    ...(isMock ? { mock: true, notice: 'MOCK MODE: no real phone line is connected. For local development only.' } : {}),
  };
}

/** A new code for a phone session that is still waiting (the old one expired). */
export async function refreshPhoneCode(session: CounsellingSessionDoc) {
  if (session.channel !== 'phone' || session.status !== 'initiated') {
    throw new AppError(409, 'SESSION_NOT_WAITING', 'This call is not waiting for a code.');
  }
  return { sessionId: session.sessionId, channel: 'phone' as const, ...dialInfo(), ...(await issuePhoneCode(session)) };
}

/**
 * CareerSaathi rings the student (a booked follow-up). Called by the follow-up scheduler or the
 * call:now script, never by a browser. The student's registered mobile is the only number used.
 */
export async function startOutboundPhoneSession(student: StudentDoc, opts: { followUpId?: string } = {}) {
  const toNumber = toE164India(student.registeredMobile ?? '');
  if (!toNumber) throw new AppError(422, 'NO_VALID_MOBILE', 'The student has no valid registered Indian mobile number.');
  await assertCallAllowed(student.institutionId, 'phone');
  if (await misuseCooldownUntil(student.studentId)) {
    throw new AppError(429, 'CALL_COOLDOWN', 'The student is in a short break after a call was ended for misuse.');
  }
  await expireStaleSessions(student.studentId);
  // Earlier calls that never connected (an unanswered ring, a dial-in code never used, a browser tab
  // closed before joining), 3+ minutes old, give way to this one.
  await CounsellingSessionModel.updateMany(
    {
      studentId: student.studentId,
      status: { $in: ['pending', 'initiated', 'connecting'] },
      agentJoinedAt: { $exists: false },
      requestedAt: { $lt: new Date(Date.now() - 3 * 60_000) },
    },
    { status: 'cancelled', callStatus: 'ended', endReason: 'replaced_by_follow_up_call', $unset: { phoneCodeHash: 1, phoneCodeExpiresAt: 1 } },
  );
  const active = await CounsellingSessionModel.findOne({ studentId: student.studentId, status: { $in: ACTIVE_SESSION_STATUSES } }).lean();
  if (active) throw new AppError(409, 'CALL_IN_PROGRESS', 'A CareerSaathi call is already in progress. End it first, or wait a few minutes if the phone just rang.', { sessionId: active.sessionId });

  const sessionId = await nextSessionId();
  const isMock = heyKoalaConfig.provider === 'mock';
  const session = await CounsellingSessionModel.create({
    sessionId,
    studentId: student.studentId,
    institutionId: student.institutionId,
    studentName: student.name,
    studentClass: student.class,
    provider: isMock ? 'mock' : 'heykoala',
    channel: 'phone',
    direction: 'outbound',
    studentLanguage: student.preferredLanguage ?? 'English',
    status: 'pending',
    callStatus: 'initializing',
    requestedAt: new Date(),
    isMock,
    liveModel: isMock
      ? { provider: 'mock', model: describeLiveVoiceModel() }
      : { provider: heyKoalaConfig.llm.provider, model: heyKoalaConfig.llm.model },
  });
  try {
    // Status first, so the config webhook (which can arrive quickly) finds the session ready.
    session.status = 'initiated';
    session.callStatus = 'connecting';
    await session.save();
    const call = await createPhoneCall({ toNumber, sessionId });
    if (call.roomName) session.roomName = call.roomName;
    if (call.providerCallId) session.providerCallId = call.providerCallId;
    await session.save();
    await ProviderEventModel.create({
      endpoint: 'outbound',
      sessionId,
      eventType: 'call_placed',
      accepted: true,
      note: opts.followUpId ? `follow-up ${opts.followUpId}` : 'manual',
      payload: { roomName: call.roomName, providerCallId: call.providerCallId, mock: call.isMock, response: call.providerResponse },
    }).catch(() => undefined);
    logger.info({ sessionId, followUpId: opts.followUpId, mock: call.isMock }, 'Outbound follow-up call placed');
    return { sessionId, roomName: call.roomName, isMock: call.isMock };
  } catch (err) {
    await ProviderEventModel.create({
      endpoint: 'outbound',
      sessionId,
      eventType: 'call_failed',
      accepted: false,
      note: opts.followUpId ? `follow-up ${opts.followUpId}` : 'manual',
      payload: { code: err instanceof AppError ? err.code : 'error', message: (err as Error).message },
    }).catch(() => undefined);
    logger.error({ sessionId, followUpId: opts.followUpId, code: err instanceof AppError ? err.code : undefined, err: (err as Error).message }, 'Outbound follow-up call failed');
    session.status = 'failed';
    session.callStatus = 'failed';
    session.endReason = err instanceof AppError ? err.code : 'provider_error';
    await session.save();
    throw err;
  }
}

// ---------------- Agent configuration webhook ----------------

export interface AgentConfigWebhookBody {
  room_name?: string;
  phone_number?: string;
  metadata?: { studentId?: string; sessionId?: string };
}

/**
 * Called by Hey Koala when the agent joins the room. Must answer within 10 s, so it only reads the
 * database (no model calls).
 */
export async function handleAgentConfig(body: AgentConfigWebhookBody, querySessionId?: string) {
  let sessionId = body.metadata?.sessionId;
  let studentId = body.metadata?.studentId;
  const callerNumber = body.phone_number && body.phone_number !== 'unknown' ? body.phone_number : undefined;
  // Outbound call (POST /call has no metadata): the session ID is in the webhook URL we gave Hey Koala.
  let outbound = false;
  if (!sessionId && !studentId && querySessionId) {
    const s = await CounsellingSessionModel.findOne({ sessionId: querySessionId }).select('studentId direction').lean();
    if (s?.direction === 'outbound') {
      sessionId = querySessionId;
      studentId = s.studentId;
      outbound = true;
    }
  }
  const log = (accepted: boolean, note?: string) =>
    ProviderEventModel.create({ endpoint: 'config', sessionId, eventType: 'agent_config', accepted, note, payload: body }).catch(
      () => undefined,
    );

  // Someone dialled the event number: no metadata. Ask for the one-time code before anything else.
  if (!sessionId && !studentId && (callerNumber || body.room_name)) {
    try {
      const gate = await startUnidentifiedCall(body.room_name, callerNumber);
      await log(true, 'phone call waiting for one-time code');
      return gate;
    } catch (err) {
      await log(false, err instanceof AppError ? err.code : 'inbound failed');
      throw err;
    }
  }
  if (!sessionId || !studentId) {
    await log(false, 'missing metadata');
    throw new AppError(400, 'INVALID_METADATA', 'metadata.sessionId and metadata.studentId are required.');
  }
  const session = await CounsellingSessionModel.findOne({ sessionId });
  if (!session) {
    await log(false, 'unknown session');
    throw Errors.sessionNotFound();
  }
  if (session.studentId !== studentId) {
    await log(false, 'student mismatch');
    throw new AppError(403, 'METADATA_MISMATCH', 'The call metadata does not match this session.');
  }
  // Outbound: the request is already tied to this session by the secret webhook URL we gave Hey Koala,
  // and the room it reports can differ from the name /call returned. Adopt it.
  if (outbound && body.room_name && session.roomName !== body.room_name) {
    if (session.roomName) logger.info({ sessionId, returned: session.roomName, reported: body.room_name }, 'Outbound room renamed');
    session.roomName = body.room_name;
  }
  if (session.roomName && body.room_name && session.roomName !== body.room_name) {
    await log(false, 'room mismatch');
    throw new AppError(403, 'METADATA_MISMATCH', 'The room does not match this session.');
  }
  if (ENDED.includes(session.status) || session.status === 'pending') {
    await log(false, `session status ${session.status}`);
    throw new AppError(409, 'SESSION_NOT_ACTIVE', 'This session is not waiting for an agent.');
  }
  const windowMs = heyKoalaConfig.sessionStartWindowMinutes * 60_000;
  if (session.status !== 'in_progress' && Date.now() - +session.requestedAt! > windowMs) {
    await log(false, 'start window expired');
    throw new AppError(410, 'SESSION_EXPIRED', 'This session request has expired.');
  }

  // Outbound follow-up: no student details until the person on the line proves who they are
  // (verify_student, see phoneVerificationService).
  if (outbound) {
    const student = await StudentModel.findOne({ studentId }).select('name registeredMobile preferredLanguage').lean();
    if (!student) {
      await log(false, 'student missing');
      throw Errors.studentNotFound();
    }
    if (callerNumber && !sameMobile(callerNumber, heyKoalaConfig.outbound.fromNumber) && !sameMobile(callerNumber, student.registeredMobile)) {
      await log(false, 'phone number mismatch');
      throw new AppError(403, 'PHONE_MISMATCH', 'The phone number does not match the student.');
    }
    session.agentJoinedAt ??= new Date();
    session.startedAt ??= new Date();
    session.status = 'in_progress';
    session.callStatus = 'connected';
    await session.save();
    await log(true, 'outbound call: waiting for the student to confirm who they are');
    emitSessionEvent(sessionId, 'call_status', { status: 'connected' });
    return buildOutboundGateConfig(sessionId, {
      studentId,
      firstName: student.name.split(/\s+/)[0] ?? student.name,
      preferredLanguage: student.preferredLanguage ?? undefined,
    });
  }

  // Phone calls: the number on the line must be the student's registered mobile.
  let verifiedBy = 'authenticated_web_session';
  if (session.channel === 'phone') {
    const student = await StudentModel.findOne({ studentId }).select('registeredMobile').lean();
    if (callerNumber && !sameMobile(callerNumber, student?.registeredMobile)) {
      await log(false, 'phone number mismatch');
      throw new AppError(403, 'PHONE_MISMATCH', 'The phone number does not match the student.');
    }
    verifiedBy = callerNumber ? 'registered_mobile_match' : 'requested_by_signed_in_student';
  }

  const context = await buildStudentContext(studentId, sessionId);
  if (!context) {
    await log(false, 'student missing');
    throw Errors.studentNotFound();
  }
  const config = buildAgentConfig(sessionId, context);
  await markFollowUpCompleted(studentId, sessionId);

  const firstJoin = !session.agentJoinedAt;
  session.agentJoinedAt ??= new Date();
  session.startedAt ??= new Date();
  session.status = 'in_progress';
  session.identityVerified = true;
  session.callStatus = 'connected';
  await session.save();
  await log(true);

  if (firstJoin) {
    // Web: requested by the signed-in student with matching metadata and room.
    // Phone: the caller ID matches the student's registered mobile.
    emitSessionEvent(sessionId, 'identity_verified', { method: verifiedBy });
  }
  emitSessionEvent(sessionId, 'call_status', { status: 'connected', language: context.preferredLanguage });
  return config;
}

// ---------------- Call event webhook ----------------

export async function handleCallEvent(body: Record<string, any>, querySessionId?: string) {
  const event = normaliseCallEvent(body);
  const session =
    (event.sessionId && (await CounsellingSessionModel.findOne({ sessionId: event.sessionId }))) ||
    (querySessionId && (await CounsellingSessionModel.findOne({ sessionId: querySessionId }))) ||
    (event.roomName && (await CounsellingSessionModel.findOne({ roomName: event.roomName }))) ||
    (event.providerCallId && (await CounsellingSessionModel.findOne({ providerCallId: event.providerCallId }))) ||
    null;

  const record = (accepted: boolean, note?: string) =>
    ProviderEventModel.create({
      endpoint: 'events',
      sessionId: session?.sessionId ?? event.sessionId,
      eventType: event.rawType ?? event.kind,
      accepted,
      note,
      payload: body,
    }).catch(() => undefined);

  if (!session) {
    if (await isUnverifiedPhoneRoom(event.roomName)) {
      // A phone caller who never gave a valid code: nothing to update.
      await record(true, 'phone call was never verified');
      return { sessionId: undefined, kind: event.kind, ignored: true };
    }
    await record(false, 'unknown session');
    throw Errors.sessionNotFound();
  }
  if (event.studentId && event.studentId !== session.studentId) {
    await record(false, 'student mismatch');
    throw new AppError(403, 'METADATA_MISMATCH', 'The event metadata does not match this session.');
  }
  if (event.roomName && session.roomName && event.roomName !== session.roomName) {
    await record(false, 'room mismatch');
    throw new AppError(403, 'METADATA_MISMATCH', 'The room does not match this session.');
  }

  await applyCallEvent(session, event);
  await record(true, event.kind === 'unknown' ? 'unrecognised event type: stored only' : undefined);
  return { sessionId: session.sessionId, kind: event.kind };
}

async function applyCallEvent(session: CounsellingSessionDoc, event: NormalisedCallEvent) {
  if (event.providerCallId && !session.providerCallId) session.providerCallId = event.providerCallId;
  if (event.roomName && !session.roomName) session.roomName = event.roomName;
  if (event.recordingUrl) session.recordingUrl = event.recordingUrl;
  const isEnded = ENDED.includes(session.status);

  switch (event.kind) {
    case 'started':
      if (!isEnded) {
        session.status = 'in_progress';
        session.startedAt = event.startedAt ?? session.startedAt ?? new Date();
        setCallStatus(session, 'connected');
      }
      break;
    case 'status':
      if (!isEnded && event.agentState) {
        const s = event.agentState.includes('listen')
          ? 'listening'
          : event.agentState.includes('think')
            ? 'thinking'
            : 'speaking';
        setCallStatus(session, s);
      }
      break;
    case 'ended':
    case 'failed': {
      if (!isEnded || event.durationSeconds !== undefined) {
        const endedAt = event.endedAt ?? session.endedAt ?? new Date();
        if (event.startedAt) session.startedAt = event.startedAt;
        session.endedAt = endedAt;
        session.durationSeconds =
          event.durationSeconds ??
          (session.startedAt ? Math.max(0, Math.round((+endedAt - +session.startedAt) / 1000)) : undefined);
        if (!isEnded) {
          const failed = event.kind === 'failed' && !session.agentJoinedAt;
          session.status = failed ? 'failed' : 'completed';
          session.endReason = event.reason ?? event.rawType;
          setCallStatus(session, failed ? 'failed' : 'ended', { reason: event.reason });
        }
      }
      break;
    }
    default:
      break;
  }
  await session.save();

  if (event.turns.length) {
    await ingestTurns(session, event.turns.map((t): IncomingTurn => ({ ...t, source: 'heykoala_webhook' })));
  }
  if (session.status === 'completed' && (event.kind === 'ended' || event.turns.length)) {
    scheduleFinalize(session.sessionId);
  }
}

// ---------------- Student actions ----------------

/** The student pressed End call. Idempotent. */
export async function endSessionByStudent(session: CounsellingSessionDoc) {
  if (!ENDED.includes(session.status)) {
    const now = new Date();
    session.endedAt = now;
    if (session.startedAt) {
      session.status = 'completed';
      session.durationSeconds = Math.max(0, Math.round((+now - +session.startedAt) / 1000));
    } else {
      session.status = 'cancelled';
    }
    session.endReason = 'ended_by_student';
    setCallStatus(session, 'ended', { reason: 'ended_by_student' });
    await session.save();
    if (session.status === 'completed') scheduleFinalize(session.sessionId);
  }
  return serializeVoiceState(session);
}

export const MISUSE_END_MESSAGE =
  "This call was ended because the conversation wasn't respectful. You can start a new call after a short break.";

/**
 * Guardrails: the agent can only say goodbye (Hey Koala gives it no way to hang up), so the backend
 * closes the session itself after a short pause and tells the student's browser to disconnect.
 * Phone calls are marked ended too; the phone line itself closes when the agent ends the call.
 */
export function endSessionForMisuse(sessionId: string, delayMs = env.SAFETY_END_CALL_DELAY_SECONDS * 1000) {
  const run = async () => {
    const session = await CounsellingSessionModel.findOne({ sessionId });
    if (!session || ENDED.includes(session.status)) return;
    const now = new Date();
    session.endedAt = now;
    session.endedForMisuse = true;
    if (session.startedAt) {
      session.status = 'completed';
      session.durationSeconds = Math.max(0, Math.round((+now - +session.startedAt) / 1000));
    } else {
      session.status = 'cancelled';
    }
    session.endReason = 'ended_for_misuse';
    setCallStatus(session, 'ended', { reason: 'ended_for_misuse', message: MISUSE_END_MESSAGE });
    await session.save();
    logger.warn({ sessionId }, 'Call ended by the backend after repeated misuse');
    if (session.status === 'completed') scheduleFinalize(sessionId);
  };
  const p = new Promise<void>((resolve) => {
    const t = setTimeout(() => run().catch((err) => logger.error({ err, sessionId }, 'Ending the call failed')).finally(resolve), delayMs);
    t.unref?.();
  });
  pending.add(p);
  p.finally(() => pending.delete(p));
  return p;
}

/**
 * Transcript segments the student's browser received from LiveKit (published by the provider's
 * agent) and relays here. Accepted while the call runs and for 10 minutes after it ends.
 */
export async function ingestClientTranscript(
  session: CounsellingSessionDoc,
  segments: { id?: string; speaker: 'student' | 'assistant'; text: string; final?: boolean; timestamp?: string }[],
) {
  if (session.status === 'pending' || session.status === 'cancelled' || session.status === 'failed') {
    throw new AppError(409, 'SESSION_NOT_ACTIVE', 'This session is not active.');
  }
  if (session.endedAt && Date.now() - +session.endedAt > 10 * 60_000) {
    throw new AppError(409, 'SESSION_NOT_ACTIVE', 'This session ended too long ago to add transcript.');
  }
  const stored = await ingestTurns(
    session,
    segments.map((s) => ({
      speaker: s.speaker,
      text: s.text,
      final: s.final,
      providerEventId: s.id ? `lk-${s.id}` : undefined,
      timestamp: s.timestamp ? new Date(s.timestamp) : undefined,
      source: 'livekit_transcription',
    })),
  );
  if (stored && session.status === 'completed' && session.pipelineStatus !== 'running') scheduleFinalize(session.sessionId);
  return { stored };
}

/** Fresh, short-lived link to the call recording (student only). */
export async function getRecordingLink(session: CounsellingSessionDoc) {
  if (!session.roomName || !artifactsConfigured()) {
    throw new AppError(404, 'RECORDING_NOT_AVAILABLE', 'There is no recording for this session.');
  }
  const artifacts = await fetchCallArtifacts(session.roomName, session.sessionId);
  if (!artifacts?.recordingUrl) throw new AppError(404, 'RECORDING_NOT_AVAILABLE', 'There is no recording for this session.');
  return { url: artifacts.recordingUrl, expiresIn: artifacts.expiresIn };
}

// ---------------- Post-call pipeline ----------------

const MAX_TRANSCRIPT_FETCHES = 3;
const pending = new Set<Promise<unknown>>();
const timers = new Map<string, NodeJS.Timeout>();
let finalizeDelayMs = 5000;

export function setFinalizeDelay(ms: number) {
  finalizeDelayMs = ms;
}

/** Tests: wait until every scheduled post-call pipeline has finished. */
export async function waitForPipelines() {
  while (timers.size || pending.size) {
    await Promise.allSettled([...pending]);
    if (timers.size) await new Promise((r) => setTimeout(r, Math.max(10, finalizeDelayMs)));
  }
}

/** Debounced: late transcript deliveries just push the run back a little. */
export function scheduleFinalize(sessionId: string, delayMs = finalizeDelayMs) {
  const existing = timers.get(sessionId);
  if (existing) clearTimeout(existing);
  const t = setTimeout(() => {
    timers.delete(sessionId);
    const p = finalizeSession(sessionId).catch((err) => logger.error({ err, sessionId }, 'Post-call pipeline failed'));
    pending.add(p);
    p.finally(() => pending.delete(p));
  }, delayMs);
  t.unref?.();
  timers.set(sessionId, t);
}

/**
 * Generates the summary, memory updates and career recommendations for a finished session using
 * the reasoning engine (AWS Bedrock). Runs only on real transcript turns; never invents a summary.
 */
export async function finalizeSession(sessionId: string, opts: { force?: boolean } = {}) {
  const claim = await CounsellingSessionModel.findOneAndUpdate(
    {
      sessionId,
      status: 'completed',
      pipelineStatus: { $ne: 'running' },
      ...(opts.force ? {} : { summaryId: { $exists: false } }),
    },
    { pipelineStatus: 'running', $unset: { pipelineError: 1 } },
    { new: true },
  );
  if (!claim) return null;
  const session = claim;

  try {
    // Phone calls (and web calls whose browser sent nothing): fetch Hey Koala's post-call transcript.
    if (!(await hasTranscript(sessionId)) && artifactsConfigured() && session.roomName) {
      const stored = await pullProviderTranscript(session);
      if (!stored && (session.transcriptFetchAttempts ?? 0) < MAX_TRANSCRIPT_FETCHES) {
        // The file may not be uploaded yet: try again shortly.
        session.transcriptFetchAttempts = (session.transcriptFetchAttempts ?? 0) + 1;
        session.pipelineStatus = 'not_started';
        await session.save();
        scheduleFinalize(sessionId, finalizeDelayMs === 0 ? 0 : 30000 * session.transcriptFetchAttempts);
        return null;
      }
    }
    if (session.direction === 'outbound' && !session.identityVerified) {
      // Whoever answered never proved they were the student (a parent, a wrong number, or no reply):
      // keep nothing they said on the student's record.
      await ConversationMessageModel.deleteMany({ sessionId });
      session.transcriptKind = undefined;
      session.pipelineStatus = 'skipped_no_transcript';
      session.endReason = 'identity_not_verified';
      await session.save();
      emitSessionEvent(sessionId, 'call_status', {
        status: 'ended',
        reason: 'The person who answered did not confirm they were the student, so nothing from this call was saved.',
      });
      return null;
    }
    if (!(await hasTranscript(sessionId))) {
      session.pipelineStatus = 'skipped_no_transcript';
      await session.save();
      emitSessionEvent(sessionId, 'call_status', {
        status: 'ended',
        reason: 'No transcript was received from the voice provider, so a summary could not be generated.',
      });
      return null;
    }

    const student = await StudentModel.findOne({ studentId: session.studentId });
    if (!student) throw new Error('student missing');
    const messages = await getTranscriptMessages(sessionId);
    const memory = await StudentMemoryModel.findOne({ studentId: session.studentId }).lean();
    const existing = (memory?.memoryItems ?? [])
      .filter((m) => m.status === 'active')
      .map((m) => ({ itemId: m.itemId, type: m.type, text: m.text, sourceType: m.sourceType }));

    const interestDoc = await StudentInterestModel.findOne({ studentId: session.studentId }).lean();
    const { analysis, meta } = await analyseConversation(
      student.name,
      messages.map((m) => ({ speaker: m.speaker, text: m.text })),
      existing,
      describeCurrentProfile(interestDoc),
    );

    await saveSummary(session, analysis.summary, meta);
    await saveRecommendations(session, analysis.recommendations, meta);
    const { added, changes } = await applyMemoryUpdate(student, session, analysis.memory);
    const profileChanges = await applyProfileUpdate(student, sessionId, analysis.profile);
    await recordPostCallReview(session, analysis.safety).catch((err) =>
      logger.warn({ err: (err as Error).message, sessionId }, 'Could not store the safety review'),
    );

    await CounsellingSessionModel.updateOne({ _id: session._id }, { pipelineStatus: 'completed', callStatus: 'summary_ready' });

    for (const c of profileChanges) emitSessionEvent(sessionId, 'profile_updated', { text: c.text, field: c.field, source: 'student_stated' });
    for (const c of changes) emitSessionEvent(sessionId, 'profile_updated', { text: c.text, field: 'memory', source: 'student_stated' });
    for (const m of added.slice(0, 15)) {
      emitSessionEvent(sessionId, 'memory_saved', {
        text: m.text,
        type: m.type,
        source: m.sourceType,
        confidence: m.confidence,
      });
    }
    emitSessionEvent(sessionId, 'summary_generated', { generatedBy: meta.provider, model: meta.model, isMock: meta.isMock || undefined });
    emitSessionEvent(sessionId, 'call_status', { status: 'summary_ready' });
    logger.info({ sessionId, provider: meta.provider, servedBy: meta.servedBy, model: meta.model }, 'Post-call summary generated');
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'unknown error';
    await CounsellingSessionModel.updateOne({ _id: session._id }, { pipelineStatus: 'failed', pipelineError: message.slice(0, 500) });
    emitSessionEvent(sessionId, 'error', { message: 'We could not generate the session summary yet. You can try again later.' });
    throw err;
  }
}

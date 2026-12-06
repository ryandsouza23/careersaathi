import crypto from 'node:crypto';
import { heyKoalaConfig, webhookUrl } from '../config/heykoala';
import { isProduction } from '../config/environment';
import { AppError } from '../utils/apiResponse';
import { logger } from '../utils/logger';

export interface WebCallRequest {
  participantName: string;
  participantIdentity: string;
  metadata: { studentId: string; sessionId: string };
}

export interface WebCallResult {
  token: string;
  roomName: string;
  agentName?: string;
  providerCallId?: string;
  livekitUrl?: string;
  isMock: boolean;
}

/** Body sent to POST {HEYKOALA_BASE_URL}/webCall, using only fields documented in the Web Call API guide. */
export function buildWebCallBody(req: WebCallRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    participant_name: req.participantName,
    participant_identity: req.participantIdentity,
    webhook_url: webhookUrl('/api/voice/config'),
    metadata: req.metadata,
  };
  const nc = heyKoalaConfig.noiseCancellation;
  if (nc.enabled !== undefined) body.noise_cancellation = ['1', 'true', 'yes', 'on'].includes(nc.enabled.toLowerCase());
  if (nc.provider) body.noise_cancellation_provider = nc.provider;
  if (nc.level && Number.isFinite(Number(nc.level))) body.noise_cancellation_level = Number(nc.level);
  return body;
}

function providerError(message: string) {
  return new AppError(502, 'VOICE_PROVIDER_ERROR', message);
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) if (typeof v === 'string' && v.trim()) return v.trim();
  return undefined;
}

export async function createWebCall(req: WebCallRequest): Promise<WebCallResult> {
  if (heyKoalaConfig.provider === 'mock') {
    // MOCK MODE: no provider call is made and nobody will join this room.
    return {
      token: `mock-token-${crypto.randomUUID()}`,
      roomName: `mock-room-${req.metadata.sessionId}`,
      agentName: 'careersaathi-mock-agent',
      isMock: true,
    };
  }

  const { baseUrl, apiKey, timeoutMs } = heyKoalaConfig;
  if (!baseUrl || !apiKey) {
    throw new AppError(503, 'VOICE_NOT_CONFIGURED', 'Voice calling is not configured yet. Please try again later.');
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/webCall`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(buildWebCallBody(req)),
    });
  } catch (err) {
    logger.error({ err: (err as Error).message }, 'Hey Koala webCall request failed');
    throw providerError('We could not reach the voice service. Please try again.');
  }

  const body = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok || !body) {
    logger.error({ status: res.status, providerMessage: body?.message ?? body?.error }, 'Hey Koala webCall rejected');
    throw providerError('The voice service could not start the call. Please try again.');
  }

  const data = (body.data && typeof body.data === 'object' ? body.data : body) as Record<string, any>;
  const token = firstString(data.token);
  const roomName = firstString(data.room_name);
  if (!token || !roomName) {
    logger.error({ keys: Object.keys(data) }, 'Hey Koala webCall response missing token or room_name');
    throw providerError('The voice service returned an incomplete response.');
  }
  return {
    token,
    roomName,
    agentName: firstString(data.agent_name),
    // Not documented in the guide: kept only if the provider happens to return one.
    providerCallId: firstString(data.call_id, data.callId, data.id),
    livekitUrl: firstString(data.livekit_url, data.url, data.server_url, data.serverUrl) ?? heyKoalaConfig.livekitUrl,
    isMock: false,
  };
}

export interface PhoneCallRequest {
  /** Student's registered mobile. */
  toNumber: string;
  sessionId: string;
}

export interface PhoneCallResult {
  roomName?: string;
  providerCallId?: string;
  isMock: boolean;
  /** What Hey Koala answered, with phone numbers masked (for check:call). */
  providerResponse?: unknown;
}

/** Copies a provider response with every long digit run masked (phone numbers) and size capped. */
function maskDigits(value: unknown): unknown {
  try {
    const text = JSON.stringify(value ?? null).replace(/\+?\d{7,}/g, (m) => `…${m.slice(-3)}`);
    return JSON.parse(text.length > 4000 ? JSON.stringify(text.slice(0, 4000)) : text);
  } catch {
    return undefined;
  }
}

/** "+91 98765-43210" / "9876543210" -> "+919876543210". */
export function toE164India(input: string): string | undefined {
  const digits = input.replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^0[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(1)}`;
  return undefined;
}

function noiseFields() {
  const nc = heyKoalaConfig.noiseCancellation;
  const out: Record<string, unknown> = {};
  if (nc.enabled !== undefined) out.noise_cancellation = ['1', 'true', 'yes', 'on'].includes(nc.enabled.toLowerCase());
  if (nc.provider) out.noise_cancellation_provider = nc.provider;
  if (nc.level && Number.isFinite(Number(nc.level))) out.noise_cancellation_level = Number(nc.level);
  return out;
}

/**
 * Body for POST {HEYKOALA_BASE_URL}/call ("Make Phone Call"), using the fields in the organisers'
 * example. There is no metadata field, so the session ID rides in the webhook URL (?session=).
 */
export function buildOutboundCallBody(req: PhoneCallRequest): Record<string, unknown> {
  const { fromNumber, fromNumberAsWritten, sipTrunkId, recordingDisclosure } = heyKoalaConfig.outbound;
  return {
    phone_numbers: [toE164India(req.toNumber) ?? req.toNumber],
    // HEYKOALA_FROM_NUMBER is sent exactly as written (spaces removed): the trunk may expect its own format.
    from_number: fromNumberAsWritten
      ? fromNumberAsWritten.replace(/[\s-]/g, '')
      : fromNumber
        ? toE164India(fromNumber) ?? fromNumber.replace(/[^\d+]/g, '')
        : undefined,
    sip_trunk_id: sipTrunkId,
    webhook_url: webhookUrl('/api/voice/config', { session: req.sessionId }),
    ...noiseFields(),
    recording_disclosure: recordingDisclosure,
  };
}

export function outboundConfigured(): boolean {
  if (heyKoalaConfig.provider === 'mock') return true;
  const { fromNumber, sipTrunkId } = heyKoalaConfig.outbound;
  return !!(heyKoalaConfig.baseUrl && heyKoalaConfig.apiKey && fromNumber && sipTrunkId);
}

/** Rings the student's phone through Hey Koala's POST /call using the event's SIP trunk. */
export async function createPhoneCall(req: PhoneCallRequest): Promise<PhoneCallResult> {
  if (heyKoalaConfig.provider === 'mock') {
    // MOCK MODE: no phone rings.
    return { roomName: `mock-phone-${req.sessionId}`, isMock: true };
  }
  const { baseUrl, apiKey, timeoutMs } = heyKoalaConfig;
  if (!outboundConfigured()) {
    throw new AppError(
      503,
      'PHONE_NOT_CONFIGURED',
      'Outbound calls need HEYKOALA_FROM_NUMBER (or HEYKOALA_PHONE_NUMBER) and HEYKOALA_OUTBOUND_SIP_TRUNK_ID (or HEYKOALA_SIP_TRUNK_ID).',
    );
  }
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/call`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'X-API-Key': apiKey!, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(buildOutboundCallBody(req)),
    });
  } catch (err) {
    logger.error({ err: (err as Error).message, sessionId: req.sessionId }, 'Hey Koala /call request failed');
    throw providerError('We could not reach the voice service to place the call.');
  }
  const body = (await res.json().catch(() => null)) as Record<string, any> | null;
  if (!res.ok) {
    logger.error({ status: res.status, sessionId: req.sessionId, response: maskDigits(body) }, 'Hey Koala /call rejected');
    throw providerError('The voice service could not place the call.');
  }
  // The response shape is not documented: read the common places a room or call id could be.
  const data = (body?.data && typeof body.data === 'object' ? body.data : body ?? {}) as Record<string, any>;
  const first = (Array.isArray(data.calls) ? data.calls[0] : Array.isArray(data.results) ? data.results[0] : undefined) ?? {};
  return {
    roomName: firstString(data.room_name, data.roomName, first.room_name, first.roomName),
    providerCallId: firstString(data.call_id, data.callId, data.id, first.call_id, first.callId, first.id),
    isMock: false,
    providerResponse: maskDigits(body),
  };
}

/**
 * Webhook authentication. The guide documents no signature scheme, so the URLs we give Hey Koala
 * carry a random shared secret (?key=…) that is compared in constant time.
 */
export function verifyWebhookKey(provided: unknown): boolean {
  const secret = heyKoalaConfig.webhookSecret;
  if (!secret) return !isProduction; // dev convenience only; production refuses to start without it
  if (typeof provided !== 'string') return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------------- Call event normalisation ----------------

export type CallEventKind = 'started' | 'ended' | 'failed' | 'transcript' | 'status' | 'unknown';

export interface NormalisedTurn {
  speaker: 'student' | 'assistant' | 'system';
  text: string;
  timestamp?: Date;
  providerEventId?: string;
  final?: boolean;
}

export interface NormalisedCallEvent {
  kind: CallEventKind;
  rawType?: string;
  sessionId?: string;
  studentId?: string;
  roomName?: string;
  providerCallId?: string;
  durationSeconds?: number;
  startedAt?: Date;
  endedAt?: Date;
  recordingUrl?: string;
  reason?: string;
  agentState?: string;
  turns: NormalisedTurn[];
}

function toDate(v: unknown): Date | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const d = typeof v === 'number' ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(+d) ? undefined : d;
}

function toNumber(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
}

export function mapSpeaker(role: unknown): NormalisedTurn['speaker'] | undefined {
  const r = String(role ?? '').toLowerCase();
  if (['user', 'student', 'human', 'participant', 'caller', 'customer'].includes(r)) return 'student';
  if (['assistant', 'agent', 'ai', 'bot', 'model'].includes(r)) return 'assistant';
  if (r === 'system') return 'system';
  return undefined;
}

/** A spoken one-time code ("5 5 8 9 6 9") is replaced so it never appears in a transcript. */
function maskSpokenCode(text: string) {
  return /^[\d\s.,-]+$/.test(text) && text.replace(/\D/g, '').length >= 4 ? '[one-time code]' : text;
}

/**
 * Plain-text transcripts: lines like "AGENT: …" / "USER: …", optionally prefixed with a time
 * ("[13:40:12] AGENT: …", Hey Koala's format). Tool calls and results are left out (they carry the
 * student context given to the agent), lines without a speaker continue the previous turn, and
 * `offsetSeconds` gives each turn's time relative to the first.
 */
function parseTextTranscript(raw: string, idPrefix?: string): (NormalisedTurn & { offsetSeconds?: number })[] {
  const turns: (NormalisedTurn & { offsetSeconds?: number })[] = [];
  let first: number | undefined;
  let lastWasSkipped = false;
  raw.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const m = /^\s*(?:\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]\s*)?([A-Za-z][A-Za-z ]{0,20}?)\s*:\s*(.*)$/.exec(line);
    const label = m?.[4]?.trim().toLowerCase();
    if (m && label && /^tool( call| result)?$|^function|^system$/.test(label)) {
      lastWasSkipped = true;
      return;
    }
    const speaker = m ? mapSpeaker(label) : undefined;
    if (!speaker || !m) {
      // Continuation of the previous line (unless that one was a tool line we skipped).
      const prev = turns[turns.length - 1];
      if (prev && !lastWasSkipped) prev.text = `${prev.text} ${line.trim()}`;
      return;
    }
    lastWasSkipped = false;
    let offsetSeconds: number | undefined;
    if (m[1]) {
      let secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
      first ??= secs;
      if (secs < first) secs += 24 * 3600; // call crossed midnight
      offsetSeconds = secs - first;
    }
    const text = speaker === 'student' ? maskSpokenCode(m[5].trim()) : m[5].trim();
    if (!text) return;
    turns.push({ speaker, text, providerEventId: idPrefix ? `${idPrefix}-${i}` : undefined, offsetSeconds });
  });
  return turns;
}

export function parseTurns(raw: unknown, idPrefix?: string): NormalisedTurn[] {
  if (typeof raw === 'string') return parseTextTranscript(raw, idPrefix);
  if (!Array.isArray(raw)) return [];
  return raw
    .map((t, i) => {
      if (!t || typeof t !== 'object') return null;
      const o = t as Record<string, unknown>;
      const speaker = mapSpeaker(o.speaker ?? o.role ?? o.participant ?? o.from);
      const content = Array.isArray(o.content)
        ? o.content.filter((c): c is string => typeof c === 'string').join(' ')
        : o.content;
      const text = firstString(o.text, content, o.message, o.transcript);
      if (!speaker || !text) return null;
      return {
        speaker,
        text,
        timestamp: toDate(o.timestamp ?? o.time ?? o.created_at),
        providerEventId: firstString(o.id, o.event_id, o.segment_id) ?? (idPrefix ? `${idPrefix}-${i}` : undefined),
        final: typeof o.final === 'boolean' ? o.final : typeof o.is_final === 'boolean' ? o.is_final : undefined,
      };
    })
    .filter((t): t is NonNullable<typeof t> => !!t);
}

/**
 * The guide describes the call-event webhook only loosely ("call completion and duration"), so this
 * accepts the common field spellings and records anything unrecognised as 'unknown' rather than guessing.
 */
export function normaliseCallEvent(body: Record<string, any>): NormalisedCallEvent {
  const data = (body.data && typeof body.data === 'object' ? body.data : {}) as Record<string, any>;
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      if (body[k] !== undefined && body[k] !== null) return body[k];
      if (data[k] !== undefined && data[k] !== null) return data[k];
    }
    return undefined;
  };
  const metadata = (pick('metadata') ?? {}) as Record<string, any>;
  const rawType = firstString(pick('event', 'event_type', 'type', 'status', 'call_status'));
  const t = (rawType ?? '').toLowerCase();

  let kind: CallEventKind = 'unknown';
  if (/(end|complete|finish|hangup|hang_up|disconnect|terminat)/.test(t)) kind = 'ended';
  else if (/(fail|error|reject|busy|no_answer)/.test(t)) kind = 'failed';
  else if (/(transcri|message|utterance|speech)/.test(t)) kind = 'transcript';
  else if (/(start|answer|connect|join|in_progress|ongoing)/.test(t)) kind = 'started';
  else if (/(listen|think|speak|respond)/.test(t)) kind = 'status';

  const providerCallId = firstString(pick('call_id', 'callId'));
  const eventId = firstString(pick('event_id', 'eventId', 'id'));
  let turns = parseTurns(pick('transcript', 'messages', 'conversation'), providerCallId ?? eventId ?? undefined);
  if (!turns.length) {
    const speaker = mapSpeaker(pick('speaker', 'role'));
    const text = firstString(pick('text', 'content'));
    if (speaker && text) {
      const finalFlag = pick('final', 'is_final');
      turns = [
        {
          speaker,
          text,
          timestamp: toDate(pick('timestamp')),
          providerEventId: eventId,
          final: typeof finalFlag === 'boolean' ? finalFlag : undefined,
        },
      ];
    }
  }
  if (kind === 'unknown' && turns.length) kind = 'transcript';

  // An end event that only carries a duration still counts as the call ending.
  const durationSeconds = toNumber(pick('duration', 'duration_seconds', 'call_duration', 'durationSeconds'));
  if (kind === 'unknown' && durationSeconds !== undefined) kind = 'ended';

  return {
    kind,
    rawType,
    sessionId: firstString(metadata.sessionId, metadata.session_id),
    studentId: firstString(metadata.studentId, metadata.student_id),
    roomName: firstString(pick('room_name', 'roomName', 'room')),
    providerCallId,
    durationSeconds,
    startedAt: toDate(pick('started_at', 'start_time', 'startedAt')),
    endedAt: toDate(pick('ended_at', 'end_time', 'endedAt')),
    recordingUrl: firstString(pick('recording_url', 'recordingUrl', 'recording')),
    reason: firstString(pick('reason', 'end_reason', 'ended_reason', 'error')),
    agentState: kind === 'status' ? t : undefined,
    turns,
  };
}

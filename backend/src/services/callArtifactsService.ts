import { heyKoalaConfig } from '../config/heykoala';
import { CounsellingSessionModel, ProviderEventModel, type CounsellingSessionDoc } from '../models';
import { logger } from '../utils/logger';
import { parseTurns, type NormalisedTurn } from './heykoalaService';
import { ingestTurns } from './transcriptService';

const MAX_TRANSCRIPT_BYTES = 2 * 1024 * 1024;

export interface CallArtifacts {
  recordingUrl?: string;
  transcriptUrl?: string;
  expiresIn?: number;
}

export function artifactsConfigured() {
  return heyKoalaConfig.provider === 'heykoala' && !!heyKoalaConfig.artifactsPath && !!heyKoalaConfig.baseUrl && !!heyKoalaConfig.apiKey;
}

/** Finds the recording / transcript URLs whatever the exact field names are. */
export function pickArtifactUrls(body: unknown): CallArtifacts {
  const out: CallArtifacts = {};
  const visit = (v: unknown, key = '') => {
    if (typeof v === 'string' && /^https?:\/\//.test(v)) {
      if (/transcri/i.test(key) && !out.transcriptUrl) out.transcriptUrl = v;
      else if (/record|audio/i.test(key) && !out.recordingUrl) out.recordingUrl = v;
    } else if (typeof v === 'number' && /expire/i.test(key)) {
      out.expiresIn = v;
    } else if (v && typeof v === 'object') {
      for (const [k, child] of Object.entries(v)) visit(child, k);
    }
  };
  visit(body);
  return out;
}

/** GET the signed URLs for a call (Hey Koala keys the files by room_name). */
export async function fetchCallArtifacts(roomName: string, sessionId?: string): Promise<CallArtifacts | null> {
  if (!artifactsConfigured()) return null;
  const url = `${heyKoalaConfig.baseUrl}${heyKoalaConfig.artifactsPath}?room_name=${encodeURIComponent(roomName)}`;
  try {
    const res = await fetch(url, {
      headers: { 'X-API-Key': heyKoalaConfig.apiKey!, Accept: 'application/json' },
      signal: AbortSignal.timeout(heyKoalaConfig.timeoutMs),
    });
    const body = await res.json().catch(() => null);
    await ProviderEventModel.create({
      endpoint: 'artifacts',
      sessionId,
      eventType: `artifacts_${res.status}`,
      accepted: res.ok,
      // Signed URLs are credentials while they last: keep only the shape.
      payload: body ? JSON.parse(JSON.stringify(body, (_k, v) => (typeof v === 'string' && /^https?:/.test(v) ? '[signed url]' : v))) : null,
    }).catch(() => undefined);
    if (!res.ok) {
      logger.warn({ status: res.status, sessionId }, 'Hey Koala artifacts lookup failed');
      return null;
    }
    return pickArtifactUrls(body);
  } catch (err) {
    logger.warn({ err: (err as Error).message, sessionId }, 'Hey Koala artifacts lookup failed');
    return null;
  }
}

/** Reads a transcript file: JSON (array, or an object holding items/messages/transcript) or "Speaker: text" lines. */
export function parseTranscriptFile(text: string, idPrefix: string, callStartedAt?: Date): NormalisedTurn[] {
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* plain text */
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const o = data as Record<string, unknown>;
    data = o.items ?? o.messages ?? o.transcript ?? o.conversation ?? o.chat_history ?? o.turns ?? o.segments ?? data;
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const inner = data as Record<string, unknown>;
      data = inner.items ?? inner.messages ?? data;
    }
  }
  const turns = parseTurns(data, idPrefix) as (NormalisedTurn & { offsetSeconds?: number })[];
  // "[13:40:12]"-style times are relative: place them from the call's start, keeping their order.
  const base = callStartedAt ? +callStartedAt : Date.now();
  return turns.map(({ offsetSeconds, ...t }, i) => ({
    ...t,
    timestamp: t.timestamp ?? new Date(base + (offsetSeconds ?? 0) * 1000 + i),
  }));
}

/**
 * Downloads Hey Koala's post-call transcript and stores it (labelled post_call). Returns how many
 * turns were stored. Records whether a recording exists.
 */
export async function pullProviderTranscript(session: CounsellingSessionDoc): Promise<number> {
  if (!session.roomName || !artifactsConfigured()) return 0;
  const artifacts = await fetchCallArtifacts(session.roomName, session.sessionId);
  if (!artifacts) return 0;
  if (artifacts.recordingUrl && !session.recordingAvailable) {
    await CounsellingSessionModel.updateOne({ _id: session._id }, { recordingAvailable: true });
    session.recordingAvailable = true;
  }
  if (!artifacts.transcriptUrl) return 0;
  try {
    const res = await fetch(artifacts.transcriptUrl, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return 0;
    const text = (await res.text()).slice(0, MAX_TRANSCRIPT_BYTES);
    const turns = parseTranscriptFile(text, `hkt-${session.roomName}`, session.startedAt ?? undefined);
    if (!turns.length) {
      logger.warn({ sessionId: session.sessionId, bytes: text.length }, 'Hey Koala transcript had no readable turns');
      return 0;
    }
    return ingestTurns(session, turns.map((t) => ({ ...t, final: true, source: 'heykoala_transcript' })));
  } catch (err) {
    logger.warn({ err: (err as Error).message, sessionId: session.sessionId }, 'Downloading the transcript failed');
    return 0;
  }
}

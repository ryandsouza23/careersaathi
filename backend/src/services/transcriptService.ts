import { ConversationMessageModel, CounsellingSessionModel, type CounsellingSessionDoc } from '../models';
import { emitSessionEvent } from '../sockets/sessionSocket';
import { logger } from '../utils/logger';
import { liveCheckStudentTurn } from './safetyService';

export interface IncomingTurn {
  speaker: 'student' | 'assistant' | 'system';
  text: string;
  timestamp?: Date;
  providerEventId?: string;
  /** Where the text came from, e.g. "heykoala_webhook", "livekit_transcription". */
  source: string;
  /** false = interim (partial) text: broadcast only, never stored. */
  final?: boolean;
}

export function serializeMessage(m: Record<string, any>) {
  return {
    id: String(m._id),
    _id: String(m._id),
    providerEventId: m.providerEventId ?? undefined,
    speaker: m.speaker,
    text: m.text,
    timestamp: new Date(m.timestamp).toISOString(),
    source: m.source,
  };
}

/**
 * Persists provider transcript turns (de-duplicated by providerEventId) and broadcasts them.
 * `kind` is 'live' while the call runs and 'post_call' once it has ended.
 */
export async function ingestTurns(session: CounsellingSessionDoc, turns: IncomingTurn[]) {
  const ended = ['completed', 'failed', 'cancelled'].includes(session.status);
  const kind: 'live' | 'post_call' = ended ? 'post_call' : 'live';
  let stored = 0;

  for (const turn of turns) {
    const text = turn.text?.trim();
    if (!text) continue;
    const timestamp = turn.timestamp ?? new Date();

    if (turn.final === false) {
      if (!ended) {
        emitSessionEvent(
          session.sessionId,
          turn.speaker === 'assistant' ? 'ai_response' : 'transcript',
          { speaker: turn.speaker, text, source: turn.source, providerEventId: turn.providerEventId, final: false },
          { timestamp },
        );
      }
      continue;
    }

    if (turn.providerEventId) {
      const existing = await ConversationMessageModel.findOne({ sessionId: session.sessionId, providerEventId: turn.providerEventId });
      if (existing) {
        // Same segment delivered again with more text (streamed speech): keep the fuller version.
        if (text.length > existing.text.length && existing.speaker === turn.speaker) {
          existing.text = text;
          await existing.save();
          emitSessionEvent(
            session.sessionId,
            turn.speaker === 'assistant' ? 'ai_response' : 'transcript',
            { speaker: turn.speaker, text, source: turn.source, providerEventId: turn.providerEventId, final: true, kind, updated: true },
            { eventId: `msg-${turn.providerEventId}-${text.length}`, timestamp: existing.timestamp },
          );
        }
        continue;
      }
    } else {
      // No provider ID: treat an identical turn at the same moment as a duplicate delivery.
      const dup = await ConversationMessageModel.exists({ sessionId: session.sessionId, speaker: turn.speaker, text, timestamp });
      if (dup) continue;
    }

    try {
      const doc = await ConversationMessageModel.create({
        sessionId: session.sessionId,
        studentId: session.studentId,
        speaker: turn.speaker,
        text,
        timestamp,
        source: turn.source,
        providerEventId: turn.providerEventId,
        kind,
      });
      stored++;
      if (turn.speaker === 'student') {
        // Guardrails: quick word-and-phrase check; never blocks storing the turn.
        liveCheckStudentTurn(session, text).catch((err) => logger.warn({ err: (err as Error).message }, 'Live safety check failed'));
      }
      if (turn.speaker !== 'system') {
        emitSessionEvent(
          session.sessionId,
          turn.speaker === 'assistant' ? 'ai_response' : 'transcript',
          {
            speaker: turn.speaker,
            text,
            source: turn.source,
            providerEventId: turn.providerEventId,
            final: true,
            kind,
          },
          { eventId: turn.providerEventId ? `msg-${turn.providerEventId}` : `msg-${doc._id}`, timestamp },
        );
      }
    } catch (err: any) {
      if (err?.code === 11000) continue; // concurrent duplicate delivery
      throw err;
    }
  }

  if (stored > 0 && !session.transcriptKind) {
    session.transcriptKind = kind;
    await CounsellingSessionModel.updateOne({ _id: session._id, transcriptKind: { $exists: false } }, { transcriptKind: kind });
  }
  if (stored) logger.debug({ sessionId: session.sessionId, stored, kind }, 'Transcript turns stored');
  return stored;
}

export async function getTranscriptMessages(sessionId: string) {
  return ConversationMessageModel.find({ sessionId }).sort({ timestamp: 1, _id: 1 }).lean();
}

export async function getTranscript(session: CounsellingSessionDoc) {
  const messages = (await getTranscriptMessages(session.sessionId)).filter((m) => m.speaker !== 'system');
  return {
    sessionId: session.sessionId,
    kind: (session.transcriptKind ?? 'live') as 'live' | 'post_call',
    messages: messages.map(serializeMessage),
  };
}

export async function hasTranscript(sessionId: string) {
  return !!(await ConversationMessageModel.exists({ sessionId, speaker: { $in: ['student', 'assistant'] } }));
}

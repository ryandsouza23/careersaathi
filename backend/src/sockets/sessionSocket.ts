import crypto from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { parseCookie } from 'cookie';
import { WebSocketServer, WebSocket } from 'ws';
import { env } from '../config/environment';
import { CounsellingSessionModel } from '../models';
import { resolveToken } from '../services/authService';
import { logger } from '../utils/logger';

/** shared/types/voice.ts → LiveEventType */
export type LiveEventType =
  | 'call_status'
  | 'transcript'
  | 'ai_response'
  | 'identity_verified'
  | 'profile_updated'
  | 'memory_saved'
  | 'summary_generated'
  | 'safety_notice'
  | 'error';

export interface LiveEvent {
  type: LiveEventType;
  sessionId: string;
  timestamp: string;
  eventId: string;
  payload: Record<string, unknown>;
}

const PATH = /^\/ws\/sessions\/([A-Za-z0-9_-]{1,64})\/?$/;
export const CLOSE_UNAUTHORISED = 4401;
export const CLOSE_FORBIDDEN = 4403;

const rooms = new Map<string, Set<WebSocket>>();
const listeners = new Set<(event: LiveEvent) => void>();

/** Publish an event to every authorised client watching the session. */
export function emitSessionEvent(
  sessionId: string,
  type: LiveEventType,
  payload: Record<string, unknown> = {},
  opts: { eventId?: string; timestamp?: Date | string } = {},
): LiveEvent {
  const event: LiveEvent = {
    type,
    sessionId,
    timestamp: new Date(opts.timestamp ?? Date.now()).toISOString(),
    eventId: opts.eventId ?? crypto.randomUUID(),
    payload,
  };
  const data = JSON.stringify(event);
  for (const ws of rooms.get(sessionId) ?? []) {
    if (ws.readyState === WebSocket.OPEN) ws.send(data);
  }
  for (const l of listeners) l(event);
  return event;
}

/** Test/diagnostic hook: observe every emitted event. Returns an unsubscribe function. */
export function onSessionEvent(listener: (event: LiveEvent) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function connectedClients(sessionId: string) {
  return rooms.get(sessionId)?.size ?? 0;
}

function tokenFrom(req: IncomingMessage, url: URL): string | undefined {
  const q = url.searchParams.get('token');
  if (q) return q;
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) return auth.slice(7);
  if (req.headers.cookie) return parseCookie(req.headers.cookie)[env.COOKIE_NAME] || undefined;
  return undefined;
}

/**
 * Only the student who owns the session may subscribe: live events carry transcript text,
 * which is private to the student.
 */
async function authorise(req: IncomingMessage, url: URL, sessionId: string): Promise<number | null> {
  const token = tokenFrom(req, url);
  if (!token) return CLOSE_UNAUTHORISED;
  let auth;
  try {
    auth = await resolveToken(token);
  } catch {
    return CLOSE_UNAUTHORISED;
  }
  const session = await CounsellingSessionModel.findOne({ sessionId }).select('studentId').lean();
  if (!session || auth.role !== 'student' || session.studentId !== auth.studentId) return CLOSE_FORBIDDEN;
  return null;
}

export function attachSessionSocket(server: Server, allowedOrigins: string[]) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const match = PATH.exec(url.pathname);
    if (!match) return; // not ours

    const origin = req.headers.origin?.replace(/\/$/, '');
    if (origin && !allowedOrigins.includes(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const sessionId = match[1];
      authorise(req, url, sessionId)
        .then((closeCode) => {
          if (closeCode) {
            ws.close(closeCode, closeCode === CLOSE_UNAUTHORISED ? 'not authenticated' : 'not authorised');
            return;
          }
          let room = rooms.get(sessionId);
          if (!room) rooms.set(sessionId, (room = new Set()));
          room.add(ws);
          (ws as WebSocket & { isAlive?: boolean }).isAlive = true;
          ws.on('pong', () => ((ws as WebSocket & { isAlive?: boolean }).isAlive = true));
          ws.on('message', (raw) => {
            // Clients only need to listen; answer pings so simple keep-alives work.
            if (raw.toString() === 'ping') ws.send('pong');
          });
          ws.on('close', () => {
            room!.delete(ws);
            if (room!.size === 0) rooms.delete(sessionId);
          });
          logger.debug({ sessionId }, 'Live session client connected');
        })
        .catch((err) => {
          logger.error({ err }, 'WebSocket authorisation failed');
          ws.close(1011, 'server error');
        });
    });
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const ws of room) {
        const w = ws as WebSocket & { isAlive?: boolean };
        if (w.isAlive === false) {
          w.terminate();
          continue;
        }
        w.isAlive = false;
        w.ping();
      }
    }
  }, 30000);
  heartbeat.unref();

  server.on('close', () => {
    clearInterval(heartbeat);
    wss.close();
  });
  return wss;
}

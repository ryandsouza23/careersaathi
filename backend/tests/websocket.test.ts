import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { emitSessionEvent, attachSessionSocket } from '../src/sockets/sessionSocket';
import { AISHA, RAHUL, app, setupDatabase, teardownDatabase, tokenFor } from './helpers';

let server: http.Server;
let base: string;

beforeAll(async () => {
  await setupDatabase();
  server = http.createServer(app);
  attachSessionSocket(server, ['http://localhost:5173']);
  await new Promise<void>((r) => server.listen(0, r));
  base = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await teardownDatabase();
});

function connect(path: string, headers: Record<string, string> = {}) {
  return new WebSocket(`${base}${path}`, { headers: { Origin: 'http://localhost:5173', ...headers } });
}

function closeCode(ws: WebSocket) {
  return new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
}

describe('live session WebSocket', () => {
  it('delivers events to the student who owns the session', async () => {
    const token = await tokenFor(AISHA);
    const ws = connect(`/ws/sessions/CS-0002?token=${token}`);
    await new Promise((r) => ws.on('open', r));
    await new Promise((r) => setTimeout(r, 100)); // authorisation runs after the upgrade
    const received = new Promise<any>((resolve) => ws.on('message', (d) => resolve(JSON.parse(String(d)))));
    emitSessionEvent('CS-0002', 'transcript', { speaker: 'student', text: 'Hello', source: 'provider', final: true });
    const event = await received;
    expect(event).toMatchObject({
      type: 'transcript',
      sessionId: 'CS-0002',
      eventId: expect.any(String),
      timestamp: expect.any(String),
      payload: { speaker: 'student', text: 'Hello', source: 'provider' },
    });
    ws.close();
  });

  it('also accepts the session cookie', async () => {
    const token = await tokenFor(AISHA);
    const ws = connect('/ws/sessions/CS-0002', { Cookie: `cs_session=${token}` });
    await new Promise((r) => ws.on('open', r));
    await new Promise((r) => setTimeout(r, 100));
    expect(ws.readyState).toBe(WebSocket.OPEN);
    ws.close();
  });

  it('closes with 4401 without a token and 4403 for another student', async () => {
    expect(await closeCode(connect('/ws/sessions/CS-0002'))).toBe(4401);
    const rahul = await tokenFor(RAHUL);
    expect(await closeCode(connect(`/ws/sessions/CS-0002?token=${rahul}`))).toBe(4403);
    const admin = await tokenFor('admin@nexus.example');
    expect(await closeCode(connect(`/ws/sessions/CS-0002?token=${admin}`))).toBe(4403);
  });

  it('refuses unknown origins', async () => {
    const token = await tokenFor(AISHA);
    const ws = new WebSocket(`${base}/ws/sessions/CS-0002?token=${token}`, { headers: { Origin: 'https://evil.example' } });
    const err = await new Promise<Error>((resolve) => ws.on('error', resolve));
    expect(err.message).toMatch(/403/);
  });
});

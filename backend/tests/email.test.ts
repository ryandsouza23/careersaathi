import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrevoEmailSender, emailStats } from '../src/services/messagingService';
import { logger } from '../src/utils/logger';

const msg = { channel: 'email' as const, to: 'meera@nexus.example', subject: 'Your Raahi sign-in code', text: 'Your code is 482913', template: 'staff_otp' };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Brevo email sender', () => {
  it('posts the email to Brevo with the API key and sender', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messageId: '<abc@brevo>' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await new BrevoEmailSender('test-key', { email: 'no-reply@raahi.example', name: 'Raahi' }).send(msg);
    expect(result).toEqual({ queued: true, providerId: '<abc@brevo>' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers['api-key']).toBe('test-key');
    expect(JSON.parse(init.body)).toEqual({
      sender: { email: 'no-reply@raahi.example', name: 'Raahi' },
      to: [{ email: 'meera@nexus.example' }],
      subject: 'Your Raahi sign-in code',
      textContent: 'Your code is 482913',
    });
  });

  it('reports a refusal or network failure without logging the content or full address', async () => {
    const logs: string[] = [];
    vi.spyOn(logger, 'error').mockImplementation(((obj: unknown, text?: string) => void logs.push(JSON.stringify(obj) + (text ?? ''))) as never);
    vi.spyOn(logger, 'info').mockImplementation(((obj: unknown, text?: string) => void logs.push(JSON.stringify(obj) + (text ?? ''))) as never);
    const before = emailStats().failed;
    const sender = new BrevoEmailSender('test-key', { email: 'no-reply@raahi.example', name: 'Raahi' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"code":"unauthorized"}', { status: 401 })));
    expect(await sender.send(msg)).toEqual({ queued: false });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('getaddrinfo ENOTFOUND')));
    expect(await sender.send(msg)).toEqual({ queued: false });

    expect(emailStats().failed).toBe(before + 2);
    expect(logs.join('\n')).not.toMatch(/482913|meera@nexus\.example|test-key/);
  });
});

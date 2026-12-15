/**
 * Email / SMS / WhatsApp behind one adapter.
 * - Email goes through Brevo when EMAIL_PROVIDER=brevo; otherwise it is logged.
 * - SMS and WhatsApp have no provider yet, so they are logged.
 * Logging: development shows the text; production logs only that a message was queued, never its
 * content or the full recipient.
 */
import { env, isProduction, isTest } from '../config/environment';
import { maskEmail } from '../utils/crypto';
import { maskMobile } from '../utils/ids';
import { logger } from '../utils/logger';
import { UsageCounterModel } from '../models';

export type MessageChannel = 'email' | 'sms' | 'whatsapp';

export interface OutgoingMessage {
  /** The school the message is for (usage counting). */
  institutionId?: string;
  channel: MessageChannel;
  to: string;
  subject?: string;
  text: string;
  /** Template name, for logs and provider templates (e.g. DLT-registered SMS). */
  template: string;
}

export interface MessageSender {
  send(msg: OutgoingMessage): Promise<{ queued: boolean; providerId?: string }>;
}

const sent: OutgoingMessage[] = [];

/** Logs messages instead of sending them. Tests can read what was "sent" with sentMessages(). */
class LogSender implements MessageSender {
  async send(msg: OutgoingMessage) {
    const to = msg.channel === 'email' ? maskEmail(msg.to) : maskMobile(msg.to);
    if (isTest) sent.push(msg);
    else if (!isProduction && env.NODE_ENV === 'development') logger.info({ channel: msg.channel, to, template: msg.template, text: msg.text }, '[dev] message not sent: no provider configured');
    else logger.info({ channel: msg.channel, to, template: msg.template }, 'Message queued (no provider configured)');
    return { queued: true };
  }
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** Delivery results from the last 24 hours, for the health page (counts only). */
const outcomes: { at: number; ok: boolean }[] = [];
function record(ok: boolean) {
  const now = Date.now();
  outcomes.push({ at: now, ok });
  while (outcomes.length && outcomes[0].at < now - 86_400_000) outcomes.shift();
}
export function emailStats() {
  const since = Date.now() - 86_400_000;
  const recent = outcomes.filter((o) => o.at >= since);
  return { provider: env.EMAIL_PROVIDER, sent: recent.filter((o) => o.ok).length, failed: recent.filter((o) => !o.ok).length };
}

/** Sends email through Brevo's transactional email API. Never logs the content or full address. */
export class BrevoEmailSender implements MessageSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
  ) {}

  async send(msg: OutgoingMessage) {
    try {
      const res = await fetch(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': this.apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: this.from, to: [{ email: msg.to }], subject: msg.subject ?? 'Raahi', textContent: msg.text }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        record(false);
        logger.error({ status: res.status, to: maskEmail(msg.to), template: msg.template }, 'Email not sent: Brevo refused it');
        return { queued: false };
      }
      const body = (await res.json().catch(() => ({}))) as { messageId?: string };
      record(true);
      logger.info({ to: maskEmail(msg.to), template: msg.template }, 'Email sent');
      return { queued: true, providerId: body.messageId };
    } catch (err) {
      record(false);
      logger.error({ err: (err as Error).message, to: maskEmail(msg.to), template: msg.template }, 'Email not sent: could not reach Brevo');
      return { queued: false };
    }
  }
}

/** Email to the configured provider, everything else to the log. */
class ChannelSender implements MessageSender {
  constructor(
    private readonly email: MessageSender,
    private readonly other: MessageSender,
  ) {}
  send(msg: OutgoingMessage) {
    return msg.channel === 'email' ? this.email.send(msg) : this.other.send(msg);
  }
}

function defaultSender(): MessageSender {
  const log = new LogSender();
  if (isTest || env.EMAIL_PROVIDER !== 'brevo' || !env.BREVO_API_KEY || !env.EMAIL_FROM) return log;
  return new ChannelSender(new BrevoEmailSender(env.BREVO_API_KEY, { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME }), log);
}

let sender: MessageSender = defaultSender();

export function setMessageSender(s: MessageSender) {
  sender = s;
}

export async function sendMessage(msg: OutgoingMessage) {
  const result = await sender.send(msg);
  if (msg.institutionId) {
    const ist = new Date(Date.now() + 5.5 * 3_600_000);
    const month = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
    await UsageCounterModel.updateOne({ institutionId: msg.institutionId, month }, { $inc: { messages: 1 } }, { upsert: true }).catch(() => undefined);
  }
  return result;
}

/** Test helper: messages the log sender received, newest last. */
export function sentMessages() {
  return sent;
}

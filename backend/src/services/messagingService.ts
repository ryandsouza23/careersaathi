/**
 * Email / SMS / WhatsApp behind one adapter. No provider is chosen yet, so messages go to the backend
 * log (development shows the text; production logs only that a message was queued, never its content
 * or the full recipient). Plug a real provider in by implementing MessageSender.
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

let sender: MessageSender = new LogSender();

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

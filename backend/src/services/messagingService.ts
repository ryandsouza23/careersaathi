/**
 * Email / SMS / WhatsApp behind one adapter. No provider is chosen yet, so messages go to the backend
 * log (development shows the text; production logs only that a message was queued, never its content
 * or the full recipient). Plug a real provider in by implementing MessageSender.
 */
import { env, isProduction, isTest } from '../config/environment';
import { maskEmail } from '../utils/crypto';
import { maskMobile } from '../utils/ids';
import { logger } from '../utils/logger';

export type MessageChannel = 'email' | 'sms' | 'whatsapp';

export interface OutgoingMessage {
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

export function sendMessage(msg: OutgoingMessage) {
  return sender.send(msg);
}

/** Test helper: messages the log sender received, newest last. */
export function sentMessages() {
  return sent;
}

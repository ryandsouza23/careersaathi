import crypto from 'node:crypto';
import { env } from '../config/environment';

export const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

/** Keyed hash for short secrets (sign-in codes), so a database leak does not reveal them. */
export const hmac = (v: string, purpose = 'raahi') =>
  crypto.createHmac('sha256', env.JWT_SECRET).update(`${purpose}:${v}`).digest('hex');

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

let cachedKey: Buffer | undefined;
function dataKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = env.DATA_ENCRYPTION_KEY;
  if (raw) {
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters)');
    cachedKey = key;
  } else {
    // Development only (production requires DATA_ENCRYPTION_KEY, checked at start-up).
    cachedKey = crypto.createHash('sha256').update(`raahi-data-key:${env.JWT_SECRET}`).digest();
  }
  return cachedKey;
}

/** AES-256-GCM. Output: "v1.<iv>.<tag>.<ciphertext>" (base64url). */
export function encryptJson(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', dataKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptJson<T = unknown>(payload: string | undefined | null): T | undefined {
  if (!payload) return undefined;
  const [v, iv, tag, data] = payload.split('.');
  if (v !== 'v1' || !iv || !tag || !data) return undefined;
  const decipher = crypto.createDecipheriv('aes-256-gcm', dataKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const out = Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]);
  return JSON.parse(out.toString('utf8')) as T;
}

/** "admin@nexus.example" → "ad•••@nexus.example". */
export function maskEmail(email: string) {
  const [name, domain] = email.split('@');
  if (!domain) return '•••';
  return `${(name ?? '').slice(0, 2)}•••@${domain}`;
}

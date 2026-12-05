import pino from 'pino';
import { env, isTest } from '../config/environment';

/** Paths that must never reach the logs. */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'password',
  'token',
  'apiKey',
  '*.password',
  '*.token',
  '*.apiKey',
  '*.passwordHash',
];

export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  base: { service: 'careersaathi-api' },
});

import rateLimit from 'express-rate-limit';
import { isTest } from '../config/environment';
import { sendError } from '../utils/apiResponse';

const skipInTests = () => isTest && !process.env.TEST_RATE_LIMITS;

/** Per-IP limit on sign-in attempts (accounts are also locked after 5 failures). */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many sign-in attempts. Please wait a few minutes.'),
});

/** Per-student limit on starting calls (each call costs provider minutes). */
export const callLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  keyGenerator: (req) => `user:${req.auth?.userId ?? 'anonymous'}`,
  handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many call requests. Please wait a few minutes.'),
});

/** Generous cap for provider webhooks so a misbehaving sender cannot flood the database. */
export const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many requests.'),
});

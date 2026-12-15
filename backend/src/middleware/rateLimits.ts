import rateLimit from 'express-rate-limit';
import { env, isTest } from '../config/environment';
import { sendError } from '../utils/apiResponse';

const skipInTests = () => isTest && !process.env.TEST_RATE_LIMITS;

/**
 * Per-address limit on sign-in attempts. Generous, because a whole class signs in from one school
 * address; each account is also locked after 5 wrong passwords.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.LOGIN_RATE_LIMIT,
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

/** Per-IP limits on staff sign-in codes (accounts also lock after 10 wrong codes). */
export const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many code requests. Please wait a few minutes.'),
});

export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Please wait a few minutes.'),
});

/** Invite links: slows down token guessing. */
export const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many requests. Please wait a few minutes.'),
});

import type { Request, Response } from 'express';
import { env } from '../config/environment';
import { requireAuth } from '../middleware/authenticate';
import * as authService from '../services/authService';
import * as staffAuth from '../services/staffAuthService';
import { sendSuccess } from '../utils/apiResponse';

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
  } as const;
}

export async function login(req: Request, res: Response) {
  const { identifier, password } = req.body as { identifier: string; password: string };
  const { user, token } = await authService.login(identifier, password);
  res.cookie(env.COOKIE_NAME, token, { ...cookieOptions(), maxAge: authService.tokenMaxAgeMs() });
  const serialized = await authService.serializeUser(authService.toAuthContext(user));
  return sendSuccess(res, { user: serialized, token }, 'Signed in successfully');
}

export async function logout(req: Request, res: Response) {
  if (req.auth) await authService.logout(req.auth.userId);
  res.clearCookie(env.COOKIE_NAME, cookieOptions());
  return sendSuccess(res, null, 'Signed out');
}

export async function me(req: Request, res: Response) {
  return sendSuccess(res, await authService.serializeUser(requireAuth(req)), 'Current user');
}

function signIn(res: Response, result: { user: unknown; token: string }, message: string) {
  res.cookie(env.COOKIE_NAME, result.token, { ...cookieOptions(), maxAge: authService.tokenMaxAgeMs() });
  return sendSuccess(res, { user: result.user, token: result.token }, message);
}

/** POST /api/auth/otp/request → always 200. */
export async function requestOtp(req: Request, res: Response) {
  return sendSuccess(res, await staffAuth.requestOtp(req.body.email), 'If this email belongs to a staff account, a code is on its way.');
}

/** POST /api/auth/otp/verify → { user, token } or { twoFactorRequired, challengeId }. */
export async function verifyOtp(req: Request, res: Response) {
  const result = await staffAuth.verifyOtp(req.body.challengeId, req.body.code);
  if ('twoFactorRequired' in result) return sendSuccess(res, result, 'Enter the second code we emailed you.');
  return signIn(res, result, 'Signed in successfully');
}

/** POST /api/auth/2fa/verify → { user, token }. */
export async function verifySecondFactor(req: Request, res: Response) {
  return signIn(res, await staffAuth.verifySecondFactor(req.body.challengeId, req.body.code), 'Signed in successfully');
}

/** GET /api/invites/:token */
export async function getInvite(req: Request, res: Response) {
  return sendSuccess(res, await staffAuth.getInvite(String(req.params.token)), 'Invite');
}

/** POST /api/invites/:token/accept { name, password?, agree } → signs the new staff member in. */
export async function acceptInvite(req: Request, res: Response) {
  const result = await staffAuth.acceptInvite(String(req.params.token), req.body);
  res.cookie(env.COOKIE_NAME, result.token, { ...cookieOptions(), maxAge: authService.tokenMaxAgeMs() });
  return sendSuccess(res, { user: result.user }, 'Welcome to Raahi');
}

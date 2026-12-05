import type { Request, Response } from 'express';
import { env } from '../config/environment';
import { requireAuth } from '../middleware/authenticate';
import * as authService from '../services/authService';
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

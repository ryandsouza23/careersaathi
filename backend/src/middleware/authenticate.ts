import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/environment';
import { resolveToken, type AuthContext } from '../services/authService';
import { AppError, Errors } from '../utils/apiResponse';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function extractToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim() || undefined;
  const cookie = (req.cookies as Record<string, string> | undefined)?.[env.COOKIE_NAME];
  return cookie || undefined;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  if (req.auth) return next();
  const token = extractToken(req);
  if (!token) return next(Errors.unauthorized());
  try {
    req.auth = await resolveToken(token);
    // Raahi support sessions are read-only. Signing out and the read-only "preview" routes still work.
    if (req.auth.support && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const path = req.originalUrl.split('?')[0] ?? '';
      if (!path.startsWith('/api/auth/') && !path.endsWith('/preview')) {
        return next(new AppError(403, 'SUPPORT_READ_ONLY', 'Raahi support is viewing this school read-only, so changes are turned off.'));
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

/** For handlers behind `authenticate`. */
export function requireAuth(req: Request): AuthContext {
  if (!req.auth) throw Errors.unauthorized();
  return req.auth;
}

import type { Response } from 'express';

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
  error: { code: string; details?: unknown } | null;
}

export function sendSuccess<T>(res: Response, data: T, message = 'OK', status = 200) {
  const body: ApiEnvelope<T> = { success: true, message, data, error: null };
  return res.status(status).json(body);
}

export function sendError(res: Response, status: number, code: string, message: string, details?: unknown) {
  const body: ApiEnvelope<null> = {
    success: false,
    message,
    data: null,
    error: details === undefined ? { code } : { code, details },
  };
  return res.status(status).json(body);
}

/** Error with an HTTP status and a stable machine-readable code. `message` is shown to users. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  unauthorized: (message = 'Please sign in to continue.') => new AppError(401, 'UNAUTHORIZED', message),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'The ID or password is incorrect.'),
  accountLocked: () =>
    new AppError(429, 'ACCOUNT_LOCKED', 'Too many failed sign-in attempts. Please try again in 15 minutes.'),
  forbidden: (message = 'You do not have permission to do that.') => new AppError(403, 'FORBIDDEN', message),
  studentNotFound: () => new AppError(404, 'STUDENT_NOT_FOUND', 'Student not found.'),
  sessionNotFound: () => new AppError(404, 'SESSION_NOT_FOUND', 'Session not found.'),
  recordNotFound: () => new AppError(404, 'RECORD_NOT_FOUND', 'Academic record not found.'),
  summaryNotReady: () => new AppError(404, 'SUMMARY_NOT_READY', 'The summary for this session is not ready yet.'),
  summaryNotShared: () =>
    new AppError(403, 'SUMMARY_NOT_SHARED', 'The student has not shared this session summary.'),
  transcriptPrivate: () =>
    new AppError(403, 'TRANSCRIPT_PRIVATE', 'Session transcripts are private to the student.'),
  validation: (details: unknown) =>
    new AppError(400, 'VALIDATION_ERROR', 'Some of the information provided is not valid.', details),
  conflict: (code: string, message: string) => new AppError(409, code, message),
};

import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { AppError, sendError } from '../utils/apiResponse';
import { recordServerError } from '../utils/errorStats';
import { logger } from '../utils/logger';

export function notFoundHandler(req: Request, res: Response) {
  sendError(res, 404, 'NOT_FOUND', `No route for ${req.method} ${req.path}.`);
}

// Express recognises error handlers by their four parameters.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    if (err.status >= 500) {
      recordServerError();
      logger.error({ err, path: req.path }, err.message);
    }
    return sendError(res, err.status, err.code, err.message, err.details);
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_JSON', 'The request body is not valid JSON.');
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type: string }).type === 'entity.too.large') {
    return sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'The request is too large.');
  }
  if (err instanceof mongoose.Error.CastError) {
    return sendError(res, 400, 'VALIDATION_ERROR', 'One of the IDs is not valid.');
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return sendError(
      res,
      400,
      'VALIDATION_ERROR',
      'Some of the information provided is not valid.',
      Object.values(err.errors).map((e) => ({ path: e.path, message: e.message })),
    );
  }
  recordServerError();
  logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  return sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong on our side. Please try again.');
}

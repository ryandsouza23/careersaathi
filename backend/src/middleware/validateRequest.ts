import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { Errors } from '../utils/apiResponse';

interface Schemas {
  body?: ZodTypeAny;
  params?: ZodTypeAny;
  query?: ZodTypeAny;
}

/** Validates and replaces req.body / req.params with the parsed (stripped, coerced) values. */
export function validateRequest(schemas: Schemas) {
  return (req: Request, _res: Response, next: NextFunction) => {
    for (const key of ['params', 'query', 'body'] as const) {
      const schema = schemas[key];
      if (!schema) continue;
      const result = schema.safeParse(req[key] ?? {});
      if (!result.success) {
        return next(
          Errors.validation(result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))),
        );
      }
      if (key === 'query') {
        // Express 5 exposes req.query as a getter; keep the parsed copy separately.
        (req as Request & { validatedQuery?: unknown }).validatedQuery = result.data;
      } else {
        (req as unknown as Record<string, unknown>)[key] = result.data;
      }
    }
    next();
  };
}

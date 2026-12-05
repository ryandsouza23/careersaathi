import { Router } from 'express';
import * as academic from '../controllers/academicController';
import { authenticate } from '../middleware/authenticate';
import { requireRole, STAFF_ROLES } from '../middleware/authorize';
import { validateRequest } from '../middleware/validateRequest';
import { createRecordBody, recordIdParam, studentIdParam, updateRecordBody } from '../validators/schemas';

/** Mounted at /api. */
export const academicRoutes = Router();
academicRoutes.get(
  '/students/:studentId/academic-records',
  authenticate,
  validateRequest({ params: studentIdParam }),
  academic.list,
);
academicRoutes.post(
  '/students/:studentId/academic-records',
  authenticate,
  requireRole(...STAFF_ROLES),
  validateRequest({ params: studentIdParam, body: createRecordBody }),
  academic.create,
);
academicRoutes.put(
  '/academic-records/:recordId',
  authenticate,
  requireRole(...STAFF_ROLES),
  validateRequest({ params: recordIdParam, body: updateRecordBody }),
  academic.update,
);
academicRoutes.delete(
  '/academic-records/:recordId',
  authenticate,
  requireRole(...STAFF_ROLES),
  validateRequest({ params: recordIdParam }),
  academic.remove,
);

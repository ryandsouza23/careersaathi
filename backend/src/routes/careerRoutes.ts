import { Router } from 'express';
import * as career from '../controllers/careerController';
import { authenticate } from '../middleware/authenticate';
import { validateRequest } from '../middleware/validateRequest';
import { sessionIdParam, studentIdParam } from '../validators/schemas';

/** Mounted at /api. */
export const careerRoutes = Router();
careerRoutes.get(
  '/students/:studentId/recommendations',
  authenticate,
  validateRequest({ params: studentIdParam }),
  career.studentRecommendations,
);
careerRoutes.get(
  '/sessions/:sessionId/recommendations',
  authenticate,
  validateRequest({ params: sessionIdParam }),
  career.sessionRecommendations,
);

import { Router } from 'express';
import * as institution from '../controllers/institutionController';
import * as sharing from '../controllers/shareController';
import { authenticate } from '../middleware/authenticate';
import { requireRole, STAFF_ROLES } from '../middleware/authorize';
import { validateRequest } from '../middleware/validateRequest';
import { sessionListQuery, studentIdParam, studentListQuery } from '../validators/schemas';

export const institutionRoutes = Router();
institutionRoutes.use(authenticate, requireRole(...STAFF_ROLES));
institutionRoutes.get('/dashboard', institution.dashboard);
institutionRoutes.get('/students', validateRequest({ query: studentListQuery }), institution.students);
institutionRoutes.get('/sessions', validateRequest({ query: sessionListQuery }), institution.sessions);
institutionRoutes.get('/students/:studentId', validateRequest({ params: studentIdParam }), institution.studentDetail);
institutionRoutes.get('/record-shares', sharing.teacherShares);

import { Router } from 'express';
import * as students from '../controllers/studentController';
import * as sharing from '../controllers/shareController';
import * as followUps from '../controllers/followUpController';
import { authenticate } from '../middleware/authenticate';
import { requireRole, STAFF_ROLES } from '../middleware/authorize';
import { validateRequest } from '../middleware/validateRequest';
import {
  createStudentBody,
  interestsBody,
  memoryCorrectionBody,
  memoryItemParams,
  memoryQuery,
  studentIdParam,
  studentListQuery,
  updateStudentBody,
} from '../validators/schemas';

export const studentRoutes = Router();
studentRoutes.use(authenticate);

studentRoutes.get('/', requireRole(...STAFF_ROLES), validateRequest({ query: studentListQuery }), students.listStudents);
studentRoutes.post('/', requireRole('institution_admin', 'super_admin'), validateRequest({ body: createStudentBody }), students.createStudent);

const byId = validateRequest({ params: studentIdParam });
studentRoutes.get('/:studentId', byId, students.getStudent);
studentRoutes.put('/:studentId', validateRequest({ params: studentIdParam, body: updateStudentBody }), students.updateStudent);
studentRoutes.get('/:studentId/interests', byId, students.getInterests);
studentRoutes.put('/:studentId/interests', validateRequest({ params: studentIdParam, body: interestsBody }), students.saveInterests);
studentRoutes.get('/:studentId/sessions', byId, students.listStudentSessions);
studentRoutes.get('/:studentId/memory', validateRequest({ params: studentIdParam, query: memoryQuery }), students.getMemory);
studentRoutes.patch(
  '/:studentId/memory/:itemId',
  validateRequest({ params: memoryItemParams, body: memoryCorrectionBody }),
  students.correctMemory,
);
studentRoutes.get('/:studentId/teachers', byId, sharing.classTeachersForStudent);
studentRoutes.get('/:studentId/follow-ups', byId, followUps.list);
studentRoutes.get('/:studentId/access-requests', byId, sharing.pendingRequests);

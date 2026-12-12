/**
 * /api/admin/* (contract §7). Every route needs a signed-in staff member; capability guards mirror
 * frontend/src/lib/permissions.ts. Queries are always scoped to the caller's school.
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import * as c from '../controllers/adminController';
import { authenticate } from '../middleware/authenticate';
import { isTeacher, requireCap, requireRole, STAFF_ROLES } from '../middleware/authorize';
import { validateRequest } from '../middleware/validateRequest';
import { AppError, Errors } from '../utils/apiResponse';
import { requireFeature } from '../services/planService';

/** Raahi support sessions never see counselling-note text. */
const noSupport = (req: Request, _res: Response, next: NextFunction) =>
  req.auth?.support ? next(new AppError(403, 'SUPPORT_READ_ONLY', 'Counselling notes are private to the school.')) : next();

const notTeacher = (req: Request, _res: Response, next: NextFunction) =>
  req.auth && isTeacher(req.auth) ? next(Errors.forbidden("Teachers can't view this.")) : next();

const id = z.object({ id: z.string().min(1).max(80) });
const studentId = z.object({ id: z.string().regex(/^\d{1,20}$/, 'Invalid student ID') });
const sheetId = z.object({ sheetId: z.string().min(3).max(160) });
const str = (max = 200) => z.string().trim().max(max);
const assignment = z.object({ classId: str(20), subjectId: str(40) });
const grades = z.array(str(4)).max(20);
const channel = z.enum(['sms', 'email', 'whatsapp']);
const components = z.record(z.string(), z.number().nullable());
const file = z.object({ name: str(200).min(1), sizeKb: z.number().min(0).max(1_000_000), mime: str(80), uploadId: str(40).optional() });

export const adminRoutes = Router();
adminRoutes.use(authenticate, requireRole(...STAFF_ROLES));

// ---- Structure, dashboard, notifications
adminRoutes.get('/structure', c.getStructure);
adminRoutes.get('/dashboard', c.getDashboard);
adminRoutes.get('/badges', c.getBadges);
adminRoutes.get('/notifications', c.getNotifications);
adminRoutes.post('/notifications/read', c.readNotifications);
adminRoutes.get('/banners', c.getBanners);

// ---- Onboarding and settings
adminRoutes.get('/onboarding', requireCap('settings.manage'), c.getOnboarding);
adminRoutes.put('/onboarding', requireCap('settings.manage'), validateRequest({ body: z.object({}).passthrough() }), c.saveOnboarding);
adminRoutes.put(
  '/school',
  requireCap('settings.manage'),
  validateRequest({
    body: z
      .object({
        name: str(160).min(2).optional(),
        board: z.enum(['CBSE', 'ICSE', 'State']).optional(),
        address: str(300).optional(),
        city: str(100).optional(),
        state: str(100).optional(),
        principalName: str(120).optional(),
        phone: str(30).optional(),
        academicYear: z.string().regex(/^\d{4}-\d{2}$/).optional(),
        grades: grades.optional(),
        brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        reportCard: z.object({ showRank: z.boolean(), showAttendance: z.boolean(), showRemarks: z.boolean(), signatureName: str(120) }).partial().optional(),
      })
      .passthrough(),
  }),
  c.saveSchool,
);
adminRoutes.post('/classes', requireCap('settings.manage'), validateRequest({ body: z.object({ grade: z.string().regex(/^\d{1,2}$/), section: z.string().regex(/^[A-Za-z]{1,2}$/) }) }), c.addClass);
adminRoutes.delete('/classes/:id', requireCap('settings.manage'), validateRequest({ params: id }), c.removeClass);
adminRoutes.post('/subjects', requireCap('settings.manage'), validateRequest({ body: z.object({ name: str(80).min(2), grades: grades.optional(), streams: z.array(z.enum(['Science', 'Commerce', 'Humanities'])).optional() }) }), c.addSubject);
adminRoutes.put('/subjects/:id', requireCap('settings.manage'), validateRequest({ params: id, body: z.object({ name: str(80).min(2).optional(), grades: grades.optional(), streams: z.array(z.enum(['Science', 'Commerce', 'Humanities'])).optional() }).passthrough() }), c.updateSubject);
adminRoutes.post(
  '/staff/invite',
  requireCap('settings.manage'),
  validateRequest({ body: z.object({ name: str(120).min(2), email: z.string().trim().toLowerCase().email().max(254), role: str(40), assignments: z.array(assignment).max(200).optional() }) }),
  c.inviteStaff,
);
adminRoutes.put(
  '/staff/:id',
  requireCap('settings.manage'),
  validateRequest({ params: id, body: z.object({ name: str(120).optional(), role: str(40).optional(), status: z.enum(['active', 'disabled']).optional(), assignments: z.array(assignment).max(200).optional() }).passthrough() }),
  c.updateStaff,
);
adminRoutes.get('/invoices', requireCap('settings.manage'), c.getInvoices);
adminRoutes.post('/data-requests', requireCap('settings.manage'), validateRequest({ body: z.object({ type: z.enum(['export', 'deletion']) }) }), c.dataRequest);
adminRoutes.get('/mappings/:type', validateRequest({ params: z.object({ type: str(40) }) }), c.getMapping);
adminRoutes.put('/mappings/:type', validateRequest({ params: z.object({ type: str(40) }), body: z.record(z.string().max(80), z.string().max(80)) }), c.saveMapping);

// ---- Signed uploads (documents, report cards, board marksheets)
adminRoutes.post(
  '/uploads',
  requireCap('documents.manage'),
  validateRequest({ body: z.object({ purpose: z.enum(['document', 'report_card', 'board_result', 'logo', 'sync_drop']), files: z.array(file.omit({ uploadId: true })).min(1).max(100) }) }),
  c.createUpload,
);

// ---- Students
const studentBody = z.object({
  name: str(120).min(2),
  studentCode: z.string().trim().regex(/^\d{1,6}$/, 'Admission number should be digits only.'),
  class: z.string().regex(/^\d{1,2}$/),
  section: z.string().regex(/^[A-Za-z]{1,2}$/),
  stream: z.enum(['Science', 'Commerce', 'Humanities']).optional(),
  dob: z.string().max(10).optional(),
  gender: z.enum(['female', 'male', 'other', '']).optional(),
  preferredLanguage: str(40).optional(),
  guardianName: str(120).optional(),
  guardianMobile: str(20).optional(),
  guardianEmail: z.union([z.string().trim().email().max(254), z.literal('')]).optional(),
  registeredMobile: str(20).optional(),
});
adminRoutes.post('/students', requireCap('students.manage'), validateRequest({ body: studentBody }), c.createStudent);
adminRoutes.put('/students/:id', requireCap('students.manage'), validateRequest({ params: studentId, body: studentBody.omit({ studentCode: true }).partial().passthrough() }), c.updateStudent);
adminRoutes.post(
  '/students/bulk',
  requireCap('students.manage'),
  validateRequest({ body: z.object({ action: z.enum(['assign_assessment', 'send_consent', 'promote', 'archive']), studentIds: z.array(str(20)).min(1).max(5000), channel: channel.optional() }) }),
  c.bulkStudents,
);
adminRoutes.post(
  '/students/import',
  requireCap('upload.students'),
  validateRequest({ body: z.object({ rows: z.array(z.record(z.string().max(60), z.string().max(300))).max(5000), fileName: str(200).optional(), skipped: z.number().int().min(0).optional(), failed: z.number().int().min(0).optional() }) }),
  c.importStudents,
);
adminRoutes.get('/students/:id/results', requireCap('marks.view'), validateRequest({ params: studentId }), c.studentResults);
adminRoutes.get('/students/:id/documents', requireCap('documents.view'), validateRequest({ params: studentId }), c.studentDocuments);
adminRoutes.get('/students/:id/board-results', requireCap('marks.view'), validateRequest({ params: studentId }), c.studentBoardResults);
adminRoutes.get('/students/:id/notes', requireCap('counselling.notes'), noSupport, validateRequest({ params: studentId }), c.studentNotes);
adminRoutes.post('/students/:id/notes', requireCap('counselling.notes'), validateRequest({ params: studentId, body: z.object({ text: str(4000), followUpDue: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) }), c.addNote);
adminRoutes.put('/notes/:id', requireCap('counselling.notes'), validateRequest({ params: id, body: z.object({ done: z.boolean().optional(), text: str(4000).optional() }) }), c.updateNote);
adminRoutes.get('/students/:id/matches', requireCap('students.view'), validateRequest({ params: studentId }), c.studentMatches);
adminRoutes.get('/students/:id/activity', requireCap('students.view'), validateRequest({ params: studentId }), c.studentActivity);
adminRoutes.get('/students/:id/assessments', requireCap('assessments.view'), validateRequest({ params: studentId }), c.studentAssessments);

// ---- Documents and consent
adminRoutes.get('/documents', requireCap('documents.view'), c.listDocuments);
adminRoutes.post(
  '/documents/upload',
  requireCap('documents.manage'),
  validateRequest({ body: z.object({ files: z.array(file).min(1).max(200), type: z.enum(['report_card', 'marksheet', 'id_proof', 'certificate', 'medical', 'other']).optional(), year: str(9).optional() }) }),
  c.uploadDocuments,
);
adminRoutes.put('/documents/:id', requireCap('documents.manage'), validateRequest({ params: id, body: z.object({ studentId: str(20).optional(), type: z.enum(['report_card', 'marksheet', 'id_proof', 'certificate', 'medical', 'other']).optional(), year: str(9).optional() }) }), c.updateDocument);
adminRoutes.delete('/documents/:id', requireCap('documents.manage'), validateRequest({ params: id }), c.deleteDocument);
adminRoutes.get('/documents/:id/download', requireCap('documents.view'), validateRequest({ params: id }), c.downloadDocument);
adminRoutes.get('/consent', requireCap('consent.view'), c.listConsent);
adminRoutes.post('/consent/send', requireCap('consent.manage'), validateRequest({ body: z.object({ studentIds: z.array(str(20)).min(1).max(5000), channel }) }), c.sendConsent);

// ---- Exams, grading, marks
const examBody = z.object({
  name: str(80).min(2),
  kind: z.enum(['unit_test', 'half_yearly', 'pre_board', 'final']),
  academicYear: z.string().regex(/^\d{4}-\d{2}$/),
  grades: grades.min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  maxMarks: z.number().positive().max(1000),
  passMarks: z.number().min(0).max(1000),
  components: z.array(z.object({ id: z.string().regex(/^[a-z0-9_]{1,12}$/), label: str(40).min(1), max: z.number().positive().max(1000) })).min(1).max(10),
});
adminRoutes.post('/exams', requireCap('marks.setup'), validateRequest({ body: examBody }), c.createExam);
adminRoutes.put('/exams/:id', requireCap('marks.setup'), validateRequest({ params: id, body: examBody.partial().passthrough() }), c.updateExam);
adminRoutes.delete('/exams/:id', requireCap('marks.setup'), validateRequest({ params: id }), c.deleteExam);
adminRoutes.get('/grading', requireCap('marks.view'), c.getGrading);
adminRoutes.put(
  '/grading',
  requireCap('marks.setup'),
  validateRequest({
    body: z.object({
      id: str(40),
      name: str(80).min(1),
      preset: z.enum(['CBSE', 'ICSE', 'State', 'Custom']),
      bands: z.array(z.object({ grade: str(20).min(1), min: z.number().int().min(0).max(100), max: z.number().int().min(0).max(100), point: z.number().optional(), remark: str(120).optional() })).min(1).max(20),
    }),
  }),
  c.saveGrading,
);
adminRoutes.get('/marks/sheets', requireCap('marks.view'), validateRequest({ query: z.object({ examId: str(80).optional() }) }), c.listSheets);
adminRoutes.get('/marks/sheets/:sheetId', requireCap('marks.view'), validateRequest({ params: sheetId }), c.getSheet);
adminRoutes.put(
  '/marks/sheets/:sheetId',
  requireCap('marks.enter'),
  validateRequest({ params: sheetId, body: z.object({ entries: z.array(z.object({ studentId: str(20), components: components.optional(), code: z.enum(['AB', 'EX', 'ML']).nullable().optional() })).max(500), reason: str(500).optional() }) }),
  c.saveSheet,
);
adminRoutes.post(
  '/marks/sheets/:sheetId/:action',
  requireCap('marks.enter'),
  validateRequest({ params: sheetId.extend({ action: z.enum(['submit', 'approve', 'lock', 'return']) }), body: z.object({ reason: str(500).optional() }).passthrough() }),
  c.sheetAction,
);
adminRoutes.post('/marks/bulk', requireCap('marks.review'), validateRequest({ body: z.object({ sheetIds: z.array(str(160)).min(1).max(2000), action: z.enum(['approve', 'lock']) }) }), c.bulkSheets);
adminRoutes.post(
  '/marks/import',
  requireCap('marks.enter'),
  validateRequest({ body: z.object({ examId: str(80), fileName: str(200).optional(), failed: z.number().int().min(0).optional(), rows: z.array(z.object({ studentId: str(20), subjectId: str(40), components, code: z.string().max(4).nullable().optional() })).max(20000) }) }),
  c.importMarks,
);
adminRoutes.get('/report-card-imports', requireCap('marks.review'), requireFeature('report_card_reading'), c.listReportCardImports);
adminRoutes.post('/report-card-imports', requireCap('marks.review'), requireFeature('report_card_reading'), validateRequest({ body: z.object({ examId: str(80), files: z.array(z.object({ name: str(200).min(1), uploadId: str(40).optional(), sizeKb: z.number().optional(), mime: str(80).optional() })).min(1).max(200) }) }), c.uploadReportCards);
adminRoutes.put(
  '/report-card-imports/:id',
  requireCap('marks.review'),
  requireFeature('report_card_reading'),
  validateRequest({ params: id, body: z.object({ studentId: str(20).optional(), fields: z.array(z.object({ subject: str(80), marks: z.number().nullable(), max: z.number().positive(), confidence: z.number().optional() })).max(30).optional(), approve: z.boolean().optional() }) }),
  c.updateReportCardImport,
);
adminRoutes.get('/board-results', requireCap('marks.view'), notTeacher, c.listBoardResults);
adminRoutes.post(
  '/board-results',
  requireCap('marks.review'),
  validateRequest({ body: z.object({ studentId: str(20), board: str(40).min(2), year: z.string().regex(/^\d{4}$/), rollNo: str(40).min(1), percentage: z.number(), fileName: str(200).optional(), uploadId: str(40).optional() }) }),
  c.addBoardResult,
);
adminRoutes.get('/report-card/:studentId', requireCap('marks.view'), notTeacher, validateRequest({ params: z.object({ studentId: z.string().regex(/^\d{1,20}$/) }), query: z.object({ examId: str(80).optional() }) }), c.reportCard);
adminRoutes.get('/publish', requireCap('marks.review'), validateRequest({ query: z.object({ classId: str(20).optional() }) }), c.publishStatus);
adminRoutes.post('/publish', requireCap('marks.review'), validateRequest({ body: z.object({ studentIds: z.array(str(20)).min(1).max(5000), channel: z.enum(['link', 'sms', 'whatsapp', 'email']), examName: str(80).optional() }) }), c.publish);
adminRoutes.get('/analytics', requireCap('marks.view'), requireFeature('analytics'), validateRequest({ query: z.object({ classId: str(20).optional(), examId: str(80).optional() }) }), c.analytics);

// ---- Integrations (school admins only)
const integ = [requireCap('integrations.manage'), requireFeature('integrations')];
const entity = z.enum(['students', 'classes', 'teachers', 'subjects', 'exams', 'marks', 'attendance', 'report_cards']);
adminRoutes.get('/integrations', integ, c.getIntegrations);
adminRoutes.post('/integrations/test', integ, validateRequest({ body: z.object({ providerId: str(40), apiUrl: str(500).optional(), apiKey: str(500).optional() }).passthrough() }), c.testIntegration);
adminRoutes.post('/integrations/preview', integ, validateRequest({ body: z.object({ providerId: str(40).optional(), classMap: z.record(z.string().max(40), z.string().max(20)), entities: z.array(entity) }) }), c.previewIntegration);
adminRoutes.post(
  '/integrations/connect',
  integ,
  validateRequest({ body: z.object({ providerId: str(40), displayName: str(120).optional(), entities: z.array(entity).min(1), frequency: z.enum(['realtime', 'hourly', 'daily', 'manual']), classMap: z.record(z.string().max(40), z.string().max(20)).optional(), fieldMap: z.record(z.string().max(80), z.string().max(80)).optional() }) }),
  c.connectIntegration,
);
adminRoutes.put(
  '/integrations/settings',
  integ,
  validateRequest({ body: z.object({ frequency: z.enum(['realtime', 'hourly', 'daily', 'manual']).optional(), entities: z.array(entity).optional(), handlesPromotion: z.boolean().optional(), classMap: z.record(z.string().max(40), z.string().max(20)).optional(), fieldMap: z.record(z.string().max(80), z.string().max(80)).optional(), displayName: str(120).optional() }).passthrough() }),
  c.saveIntegrationSettings,
);
adminRoutes.post('/integrations/sync', integ, c.syncNow);
adminRoutes.delete('/integrations', integ, c.disconnectIntegration);
adminRoutes.get('/integrations/runs', integ, c.syncRuns);
adminRoutes.get('/integrations/conflicts', integ, c.listConflicts);
adminRoutes.post(
  '/integrations/conflicts/resolve',
  integ,
  validateRequest({ body: z.object({ ids: z.array(str(40)).min(1).max(1000), choice: z.enum(['raahi', 'school', 'custom']), value: str(300).optional(), note: str(500).optional() }) }),
  c.resolveConflicts,
);

// ---- Assessments, counselling, reports, communication, activity, promotion
adminRoutes.get('/assessments', requireCap('assessments.view'), requireFeature('assessments'), c.listAssessments);
adminRoutes.post(
  '/assessments/:id/assign',
  requireCap('assessments.manage'),
  requireFeature('assessments'),
  validateRequest({ params: id, body: z.object({ grades: grades.optional(), sections: z.array(str(2)).max(26).optional(), studentIds: z.array(str(20)).max(5000).optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) }),
  c.assignAssessment,
);
adminRoutes.post('/assessments/:id/remind', requireCap('assessments.manage'), requireFeature('assessments'), validateRequest({ params: id }), c.remindAssessment);
adminRoutes.get('/assessments/:id/results', requireCap('assessments.view'), requireFeature('assessments'), validateRequest({ params: id }), c.assessmentResults);
adminRoutes.get('/bookings', requireCap('counselling.notes'), c.listBookings);
adminRoutes.post('/bookings', requireCap('counselling.notes'), validateRequest({ body: z.object({ studentId: str(20), at: str(40), mode: z.enum(['in_person', 'phone', 'voice_ai']), purpose: str(300).optional() }) }), c.book);
adminRoutes.put('/bookings/:id', requireCap('counselling.notes'), validateRequest({ params: id, body: z.object({ at: str(40).optional(), status: z.enum(['scheduled', 'done', 'cancelled']).optional(), purpose: str(300).optional(), mode: z.enum(['in_person', 'phone', 'voice_ai']).optional() }).passthrough() }), c.updateBooking);
adminRoutes.get('/followups', requireCap('counselling.notes'), noSupport, c.followUps);
adminRoutes.post(
  '/reports/preview',
  requireCap('reports.view'),
  validateRequest({ body: z.object({ type: z.enum(['class_marks', 'consent', 'assessment', 'career_interest', 'student_list']), filters: z.record(z.string().max(40), z.string().max(80)).optional() }) }),
  c.reportPreview,
);
adminRoutes.get('/announcements', c.listAnnouncements);
adminRoutes.post(
  '/announcements',
  requireCap('communication.send'),
  validateRequest({ body: z.object({ title: str(160), body: str(2000), audience: z.object({ grades, sections: z.array(str(2)).max(26) }), channels: z.array(z.enum(['portal', 'sms', 'email', 'whatsapp'])).min(1) }) }),
  c.sendAnnouncement,
);
adminRoutes.get('/templates', c.listTemplates);
adminRoutes.post('/templates', requireCap('communication.send'), validateRequest({ body: z.object({ name: str(80).min(1), channel, body: str(1000).min(1) }).passthrough() }), c.createTemplate);
adminRoutes.put('/templates/:id', requireCap('communication.send'), validateRequest({ params: id, body: z.object({ name: str(80).optional(), channel: channel.optional(), body: str(1000).optional() }).passthrough() }), c.updateTemplate);
adminRoutes.get('/activity', requireCap('activity.view'), c.activity);
adminRoutes.get('/promotion/preview', requireCap('promotion.run'), c.promotionPreview);
adminRoutes.post('/promotion/confirm', requireCap('promotion.run'), validateRequest({ body: z.object({ holdIds: z.array(str(20)).max(5000).optional(), confirmText: z.string().max(20) }) }), c.promote);

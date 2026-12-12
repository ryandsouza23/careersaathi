/**
 * Thin handlers for /api/admin/* (Raahi School Admin Portal). Each wraps a service call in the
 * standard envelope; permissions are enforced by the route guards (routes/adminRoutes.ts) and again
 * inside the services where a rule depends on the record (teacher scope, sheet ownership).
 */
import type { Request, Response } from 'express';
import { can } from '../config/permissions';
import { requireAuth } from '../middleware/authenticate';
import type { AuthContext } from '../services/authService';
import * as engagement from '../services/admin/engagementService';
import * as integrations from '../services/admin/integrations/integrationService';
import * as marks from '../services/admin/marksService';
import * as structure from '../services/admin/structureService';
import * as students from '../services/admin/studentsService';
import { createUploads } from '../services/storageService';
import { listNotifications, markAllRead } from '../services/notificationService';
import { Errors, sendSuccess } from '../utils/apiResponse';
import { assertFeature } from '../services/planService';
import { schoolBanners } from '../services/platform/announcements';

type Fn = (req: Request, auth: AuthContext) => Promise<unknown>;
const h =
  (fn: Fn, message = 'OK', status = 200) =>
  async (req: Request, res: Response) =>
    sendSuccess(res, await fn(req, requireAuth(req)), message, status);

const p = (req: Request, k: string) => String(req.params[k]);
const q = (req: Request) => ((req as Request & { validatedQuery?: Record<string, string> }).validatedQuery ?? (req.query as Record<string, string>)) ?? {};

// Structure, dashboard, notifications
export const getStructure = h((_r, a) => structure.structure(a), 'School structure');
export const getDashboard = h((_r, a) => structure.dashboard(a), 'Dashboard');
export const getBadges = h((_r, a) => structure.badges(a), 'Badges');
export const getNotifications = h((_r, a) => listNotifications(a), 'Notifications');
export const readNotifications = h(async (_r, a) => (await markAllRead(a), null), 'Marked as read');
export const getBanners = h((_r, a) => schoolBanners(a.institutionId), 'Banners');

// Onboarding and settings
export const getOnboarding = h((_r, a) => structure.getOnboarding(a), 'Onboarding');
export const saveOnboarding = h((r, a) => structure.saveOnboarding(a, r.body), 'Saved');
export const saveSchool = h((r, a) => structure.updateSchool(a, r.body), 'School updated');
export const addClass = h((r, a) => structure.addClass(a, r.body.grade, r.body.section), 'Class added', 201);
export const removeClass = h((r, a) => structure.removeClass(a, p(r, 'id')), 'Class removed');
export const addSubject = h((r, a) => structure.addSubject(a, r.body), 'Subject added', 201);
export const updateSubject = h((r, a) => structure.updateSubject(a, p(r, 'id'), r.body), 'Subject updated');
export const inviteStaff = h((r, a) => structure.inviteStaff(a, r.body), 'Invite sent', 201);
export const updateStaff = h((r, a) => structure.updateStaff(a, p(r, 'id'), r.body), 'Staff updated');
export const getInvoices = h((_r, a) => structure.invoices(a), 'Invoices');
export const dataRequest = h((r, a) => structure.dataRequest(a, r.body.type), 'Request received', 201);
export const getMapping = h((r, a) => structure.getMapping(a, p(r, 'type')), 'Mapping');
export const saveMapping = h((r, a) => structure.saveMapping(a, p(r, 'type'), r.body), 'Mapping saved');

// Uploads (signed URLs)
export const createUpload = h((r, a) => createUploads(a, r.body.purpose, r.body.files), 'Upload links ready', 201);

// Students
export const createStudent = h((r, a) => students.createStudent(a, r.body), 'Student added', 201);
export const updateStudent = h((r, a) => students.updateStudent(a, p(r, 'id'), r.body), 'Student updated');
export const bulkStudents = h(async (r, a) => {
  if (r.body.action === 'send_consent' && !can(a.role, 'consent.manage')) throw Errors.forbidden();
  if (r.body.action === 'assign_assessment') await assertFeature(a.institutionId, 'assessments');
  return students.bulk(a, r.body);
}, 'Done');
export const importStudents = h((r, a) => students.importStudents(a, r.body), 'Import finished');
export const studentResults = h((r, a) => marks.studentResults(a, p(r, 'id')), 'Results');
export const studentDocuments = h((r, a) => students.studentDocuments(a, p(r, 'id')), 'Documents');
export const studentBoardResults = h(async (r, a) => {
  await students.studentDocuments(a, p(r, 'id')); // visibility check
  return marks.listBoardResults(a, p(r, 'id'));
}, 'Board results');
export const studentNotes = h((r, a) => students.studentNotes(a, p(r, 'id')), 'Notes');
export const addNote = h((r, a) => students.addNote(a, p(r, 'id'), r.body), 'Note added', 201);
export const updateNote = h((r, a) => students.updateNote(a, p(r, 'id'), r.body), 'Note updated');
export const studentMatches = h((r, a) => students.matches(a, p(r, 'id')), 'Career matches');
export const studentActivity = h((r, a) => students.studentActivity(a, p(r, 'id')), 'Activity');
export const studentAssessments = h((r, a) => students.studentAssessments(a, p(r, 'id')), 'Assessments');

// Documents and consent
export const listDocuments = h((_r, a) => students.listDocuments(a), 'Documents');
export const uploadDocuments = h((r, a) => students.uploadDocuments(a, r.body), 'Uploaded', 201);
export const updateDocument = h((r, a) => students.updateDocument(a, p(r, 'id'), r.body), 'Document updated');
export const deleteDocument = h((r, a) => students.deleteDocument(a, p(r, 'id')), 'Document deleted');
export const downloadDocument = h((r, a) => students.documentDownload(a, p(r, 'id')), 'Download link');
export const listConsent = h((_r, a) => students.listConsent(a), 'Consent');
export const sendConsent = h((r, a) => students.sendConsent(a, r.body.studentIds, r.body.channel), 'Consent requests sent');

// Exams, grading, marks
export const createExam = h((r, a) => marks.createExam(a, r.body), 'Exam created', 201);
export const updateExam = h((r, a) => marks.updateExam(a, p(r, 'id'), r.body), 'Exam updated');
export const deleteExam = h((r, a) => marks.deleteExam(a, p(r, 'id')), 'Exam deleted');
export const getGrading = h((_r, a) => marks.grading(a), 'Grading');
export const saveGrading = h((r, a) => marks.saveGrading(a, r.body), 'Grading saved');
export const listSheets = h((r, a) => marks.listSheets(a, { examId: q(r).examId }), 'Marks sheets');
export const getSheet = h((r, a) => marks.sheetDetail(a, p(r, 'sheetId')), 'Marks sheet');
export const saveSheet = h((r, a) => marks.saveSheet(a, p(r, 'sheetId'), r.body), 'Saved');
export const sheetAction = h((r, a) => {
  const action = p(r, 'action');
  if (action !== 'submit' && !can(a.role, 'marks.review')) throw Errors.forbidden('Only school admins can review marks.');
  return marks.sheetAction(a, p(r, 'sheetId'), action, r.body?.reason);
}, 'Done');
export const bulkSheets = h((r, a) => marks.bulkSheets(a, r.body.sheetIds, r.body.action), 'Done');
export const importMarks = h((r, a) => marks.importMarks(a, r.body), 'Import finished');
export const listReportCardImports = h((_r, a) => marks.listReportCardImports(a), 'Report cards');
export const uploadReportCards = h((r, a) => marks.uploadReportCards(a, r.body), 'Report cards uploaded', 201);
export const updateReportCardImport = h((r, a) => marks.updateReportCardImport(a, p(r, 'id'), r.body), 'Report card updated');
export const listBoardResults = h((_r, a) => marks.listBoardResults(a), 'Board results');
export const addBoardResult = h((r, a) => marks.addBoardResult(a, r.body), 'Board result added', 201);
export const reportCard = h((r, a) => marks.reportCard(a, p(r, 'studentId'), q(r).examId), 'Report card');
export const publishStatus = h((r, a) => marks.publishStatus(a, { classId: q(r).classId }), 'Publish status');
export const publish = h((r, a) => marks.publish(a, r.body), 'Published');
export const analytics = h((r, a) => marks.analytics(a, q(r)), 'Analytics');

// Integrations
export const getIntegrations = h((_r, a) => integrations.overview(a), 'Integrations');
export const testIntegration = h((r, a) => integrations.testConnection(a, r.body), 'Connection tested');
export const previewIntegration = h((r, a) => integrations.previewSync(a, r.body), 'Preview');
export const connectIntegration = h((r, a) => integrations.connect(a, r.body), 'Connected', 201);
export const saveIntegrationSettings = h((r, a) => integrations.saveSettings(a, r.body), 'Settings saved');
export const syncNow = h((_r, a) => integrations.syncNow(a), 'Sync finished');
export const disconnectIntegration = h((_r, a) => integrations.disconnect(a), 'Disconnected');
export const syncRuns = h((_r, a) => integrations.runs(a), 'Sync runs');
export const listConflicts = h((_r, a) => integrations.conflicts(a), 'Conflicts');
export const resolveConflicts = h((r, a) => integrations.resolveConflicts(a, r.body), 'Conflicts resolved');

// Assessments, counselling, reports, communication, activity, promotion
export const listAssessments = h((_r, a) => engagement.listAssessments(a), 'Assessments');
export const assignAssessment = h((r, a) => engagement.assignAssessment(a, p(r, 'id'), r.body), 'Assigned');
export const remindAssessment = h((r, a) => engagement.remindAssessment(a, p(r, 'id')), 'Reminders sent');
export const assessmentResults = h((r, a) => engagement.assessmentResults(a, p(r, 'id')), 'Results');
export const listBookings = h((_r, a) => engagement.listBookings(a), 'Bookings');
export const book = h((r, a) => engagement.book(a, r.body), 'Booked', 201);
export const updateBooking = h((r, a) => engagement.updateBooking(a, p(r, 'id'), r.body), 'Booking updated');
export const followUps = h((_r, a) => students.followUps(a), 'Follow-ups');
export const reportPreview = h((r, a) => engagement.reportPreview(a, r.body), 'Report preview');
export const listAnnouncements = h((_r, a) => engagement.listAnnouncements(a), 'Announcements');
export const sendAnnouncement = h((r, a) => engagement.sendAnnouncement(a, r.body), 'Announcement sent', 201);
export const listTemplates = h((_r, a) => engagement.listTemplates(a), 'Templates');
export const createTemplate = h((r, a) => engagement.createTemplate(a, r.body), 'Template saved', 201);
export const updateTemplate = h((r, a) => engagement.updateTemplate(a, p(r, 'id'), r.body), 'Template saved');
export const activity = h((_r, a) => engagement.activity(a), 'Activity');
export const promotionPreview = h((_r, a) => engagement.promotionPreview(a), 'Promotion preview');
export const promote = h((r, a) => engagement.promote(a, r.body), 'Promotion done');

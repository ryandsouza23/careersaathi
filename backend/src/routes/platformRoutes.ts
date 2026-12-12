/**
 * /api/platform: Raahi Ops, the company admin panel (docs/COMPANY_ADMIN_API.md).
 * Hidden: mounted only when PLATFORM_ENABLED=true; optional IP allowlist; CORS only for the panel's
 * own origin; every route except sign-in answers 404 (never 401) without a session; X-Robots-Tag.
 */
import cors from 'cors';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env, isProduction, isTest } from '../config/environment';
import { canPlatform, type PlatformCapability } from '../config/platformPermissions';
import { COMPANY_ROLES, FEATURE_KEYS } from '../models';
import { validateRequest } from '../middleware/validateRequest';
import * as billing from '../services/platform/billing';
import * as ops from '../services/platform/ops';
import * as auth from '../services/platform/platformAuth';
import { schoolDetail } from '../services/platform/common';
import * as schools from '../services/platform/schools';
import { AppError, sendError, sendSuccess } from '../utils/apiResponse';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      platform?: auth.PlatformAuth | null;
    }
  }
}

const hidden = () => new AppError(404, 'NOT_FOUND', 'Not found.');
const allowedIps = (env.PLATFORM_ALLOWED_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function cookieOptions() {
  return { httpOnly: true, secure: isProduction || env.COOKIE_SECURE, sameSite: 'strict' as const, path: '/api/platform' };
}

function setSession(res: Response, token: string) {
  res.cookie(auth.PLATFORM_COOKIE, token, { ...cookieOptions(), maxAge: env.PLATFORM_SESSION_HOURS * 3_600_000 });
}

const limiter = (limit: number) =>
  rateLimit({
    windowMs: 15 * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => isTest && !process.env.TEST_RATE_LIMITS,
    handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many attempts. Please wait a few minutes.'),
  });

type Handler = (req: Request, a: auth.PlatformAuth) => Promise<unknown>;
/** Signed-in route with a capability. Without a session: 404, so the panel stays hidden. */
const route =
  (cap: PlatformCapability | null, fn: Handler, message = 'OK', status = 200) =>
  async (req: Request, res: Response) => {
    const a = req.platform;
    if (!a) throw hidden();
    if (cap && !canPlatform(a.role, cap)) throw new AppError(403, 'FORBIDDEN', "Your role can't do this.");
    return sendSuccess(res, await fn(req, a), message, status);
  };

const q = (req: Request) => req.query as Record<string, string>;
const p = (req: Request, k: string) => String(req.params[k]);
const reason = z.object({ reason: z.string().trim().max(500).optional() }).passthrough();
const id = z.object({ id: z.string().min(1).max(40) });
const money = z.number().int().min(0).max(1_000_000_000_00);

export function platformRouter() {
  const r = Router();

  // ---- Hiding layer
  r.use((req, res, next) => {
    if (allowedIps.length && !allowedIps.includes(String(req.ip).replace(/^::ffff:/, ''))) {
      sendError(res, 404, 'NOT_FOUND', 'Not found.');
      return;
    }
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  r.use(cors({ origin: (origin, cb) => cb(null, !origin || origin.replace(/\/$/, '') === env.PLATFORM_FRONTEND_URL.replace(/\/$/, '')), credentials: true }));
  r.use(express.json({ limit: '256kb' }));
  r.use(async (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.platform = await auth.resolvePlatformToken(req.cookies?.[auth.PLATFORM_COOKIE], req.ip);
      next();
    } catch (err) {
      next(err);
    }
  });

  // ---- Sign-in (open)
  const challenge = z.object({ challengeId: z.string().min(4).max(80) });
  r.post('/auth/login', limiter(20), validateRequest({ body: z.object({ email: z.string().trim().max(254), password: z.string().max(200) }) }), async (req, res) =>
    sendSuccess(res, await auth.login(req.body.email, req.body.password, req.ip), 'Enter your authenticator code'),
  );
  r.post('/auth/mfa/setup', limiter(30), validateRequest({ body: challenge }), async (req, res) => sendSuccess(res, await auth.mfaSetup(req.body.challengeId), 'Scan the QR code'));
  r.post('/auth/mfa/verify', limiter(30), validateRequest({ body: challenge.extend({ code: z.string().max(20) }) }), async (req, res) => {
    const { token, ...out } = await auth.mfaVerify(req.body.challengeId, req.body.code, req.ip);
    setSession(res, token);
    return sendSuccess(res, out, 'Signed in');
  });
  r.post('/auth/recovery', limiter(20), validateRequest({ body: challenge.extend({ code: z.string().max(40) }) }), async (req, res) => {
    const { token, ...out } = await auth.recovery(req.body.challengeId, req.body.code, req.ip);
    setSession(res, token);
    return sendSuccess(res, out, 'Signed in');
  });
  r.post('/auth/logout', validateRequest({ body: z.object({ everywhere: z.boolean().optional() }).passthrough() }), async (req, res) => {
    await auth.logout(req.platform ?? null, !!req.body.everywhere);
    res.clearCookie(auth.PLATFORM_COOKIE, cookieOptions());
    return sendSuccess(res, null, 'Signed out');
  });
  r.get('/invites/:token', limiter(30), async (req, res) => sendSuccess(res, await auth.getInvite(p(req, 'token')), 'Invite'));
  r.post('/invites/:token/accept', limiter(20), validateRequest({ body: z.object({ name: z.string().trim().max(120), password: z.string().max(200) }) }), async (req, res) =>
    sendSuccess(res, await auth.acceptInvite(p(req, 'token'), req.body.name, req.body.password, req.ip), 'Set up your authenticator app'),
  );

  // ---- Everything below needs a session: without one the route does not exist (404).
  r.use((req: Request, _res: Response, next: NextFunction) => (req.platform ? next() : next(hidden())));

  // ---- Account
  r.get('/auth/me', route(null, async (_r, a) => ({ user: { id: a.userId, name: a.name, email: a.email, role: a.role } })));
  r.post('/auth/password', validateRequest({ body: z.object({ currentPassword: z.string().max(200), newPassword: z.string().max(200) }) }), route(null, async (req, a) => (await auth.changePassword(a, req.body.currentPassword, req.body.newPassword), null), 'Password changed'));

  // ---- Dashboard
  r.get('/dashboard', route('dashboard.view', () => ops.dashboard()));

  // ---- Schools
  const schoolBody = z.object({
    name: z.string().trim().min(2).max(160),
    code: z.string().trim().max(6),
    board: z.enum(['CBSE', 'ICSE', 'State', 'IB', 'IGCSE', 'Other']),
    address: z.string().trim().max(300).default(''),
    city: z.string().trim().max(100).default(''),
    state: z.string().trim().max(100).default(''),
    academicYear: z.string().regex(/^\d{4}-\d{2}$/),
    grades: z.array(z.number().int().min(1).max(12)).max(12),
    contactName: z.string().trim().max(120).default(''),
    contactEmail: z.union([z.string().trim().email().max(254), z.literal('')]).default(''),
    contactPhone: z.string().trim().max(30).default(''),
    planId: z.string().min(1).max(40),
    seats: z.number().int().min(0).max(100_000),
    startDate: z.string().max(40).optional(),
    trialDays: z.number().int().min(0).max(365).optional(),
    priceOverride: money.optional(),
    priceOverrideReason: z.string().trim().max(300).optional(),
    admin: z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(254) }),
  });
  r.get('/schools/next-code', route('schools.manage', () => schools.nextCode()));
  r.get('/schools', route('schools.view', (req) => schools.listSchools(q(req))));
  r.post('/schools', validateRequest({ body: schoolBody }), route('schools.manage', (req, a) => schools.createSchool(a, req.body), 'School created', 201));
  r.get('/schools/:id', route('schools.view', (req) => schoolDetail(p(req, 'id'))));
  r.patch('/schools/:id', validateRequest({ params: id, body: schoolBody.omit({ planId: true, seats: true, admin: true }).partial().passthrough() }), route('schools.manage', (req, a) => schools.updateSchool(a, p(req, 'id'), req.body), 'School updated'));
  for (const action of ['activate', 'suspend', 'reactivate', 'offboard', 'cancel-offboard']) {
    r.post(
      `/schools/:id/${action}`,
      validateRequest({ params: id, body: reason.extend({ confirmName: z.string().max(200).optional(), exportFirst: z.boolean().optional() }) }),
      route(action.includes('offboard') ? 'schools.offboard' : 'schools.manage', (req, a) => schools.schoolAction(a, p(req, 'id'), action, req.body), 'Done'),
    );
  }
  r.get('/schools/:id/staff', route('schools.view', (req) => schools.schoolStaff(p(req, 'id'))));
  r.post('/schools/:id/staff/invite', validateRequest({ params: id, body: z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(254) }) }), route('schools.staff', (req, a) => schools.inviteSchoolAdmin(a, p(req, 'id'), req.body), 'Invite sent', 201));
  for (const action of ['resend-invite', 'disable', 'enable']) {
    r.post(`/schools/:id/staff/:userId/${action}`, route('schools.staff', (req, a) => schools.staffAction(a, p(req, 'id'), p(req, 'userId'), action), 'Done'));
  }
  r.get('/schools/:id/usage', route('schools.view', (req) => schools.schoolUsage(p(req, 'id'))));
  r.get('/schools/:id/activity', route('schools.view', (req) => schools.schoolActivity(p(req, 'id'), q(req))));
  r.get('/schools/:id/notes', route('schools.view', (req) => schools.notes(p(req, 'id'))));
  r.post('/schools/:id/notes', validateRequest({ params: id, body: z.object({ text: z.string().max(4000) }) }), route('schools.notes', (req, a) => schools.addNote(a, p(req, 'id'), req.body.text), 'Note added', 201));

  // ---- Support sessions
  r.get('/support-sessions', route('schools.view', () => schools.activeSupportSessions()));
  r.post('/schools/:id/support-sessions', validateRequest({ params: id, body: z.object({ reason: z.string().max(500), minutes: z.number() }) }), route('support.sessions', (req, a) => schools.startSupportSession(a, p(req, 'id'), req.body), 'Support session started', 201));
  r.delete('/support-sessions/:id', route('support.sessions', (req, a) => schools.endSupportSession(a, p(req, 'id')), 'Support session ended'));

  // ---- Plans
  const planBody = z.object({
    name: z.string().trim().min(2).max(80),
    code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),
    description: z.string().max(500).default(''),
    price: money,
    period: z.enum(['yearly', 'monthly']),
    pricingModel: z.enum(['per_student', 'flat']),
    includedSeats: z.number().int().min(0).max(100_000).default(0),
    limits: z.object({ voiceMinutes: z.number().int().min(0), staffAccounts: z.number().int().min(0), storageGb: z.number().min(0) }),
    features: z.array(z.enum(FEATURE_KEYS)).max(FEATURE_KEYS.length),
    isTrial: z.boolean().default(false),
  });
  r.get('/plans', route('plans.view', () => billing.listPlans()));
  r.post('/plans', validateRequest({ body: planBody }), route('plans.manage', (req, a) => billing.createPlan(a, req.body), 'Plan created', 201));
  r.patch('/plans/:id', validateRequest({ params: id, body: planBody.partial().passthrough() }), route('plans.manage', (req, a) => billing.updatePlan(a, p(req, 'id'), req.body), 'Plan updated'));
  r.post('/plans/:id/activate', route('plans.manage', (req, a) => billing.setPlanStatus(a, p(req, 'id'), 'activate'), 'Plan activated'));
  r.post('/plans/:id/deactivate', route('plans.manage', (req, a) => billing.setPlanStatus(a, p(req, 'id'), 'deactivate'), 'Plan deactivated'));

  // ---- Subscriptions and features
  r.get('/schools/:id/subscription', route('schools.view', (req) => billing.getSubscription(p(req, 'id'))));
  r.patch(
    '/schools/:id/subscription',
    validateRequest({ params: id, body: z.object({ planId: z.string().min(1).max(40), seats: z.number().int().min(0).max(100_000), effective: z.enum(['now', 'renewal']), priceOverride: money.optional(), reason: z.string().trim().max(500).optional() }) }),
    route('subscriptions.manage', (req, a) => billing.changeSubscription(a, p(req, 'id'), req.body), 'Subscription updated'),
  );
  for (const action of ['extend-trial', 'cancel', 'reactivate']) {
    r.post(
      `/schools/:id/subscription/${action}`,
      validateRequest({ params: id, body: reason.extend({ days: z.number().optional(), when: z.enum(['period_end', 'now']).optional() }) }),
      route('subscriptions.manage', (req, a) => billing.subscriptionAction(a, p(req, 'id'), action, req.body), 'Subscription updated'),
    );
  }
  r.get('/schools/:id/features', route('schools.view', (req) => billing.getFeatures(p(req, 'id'))));
  r.put(
    '/schools/:id/features',
    validateRequest({ params: id, body: z.object({ overrides: z.array(z.object({ key: z.enum(FEATURE_KEYS), enabled: z.boolean().nullable(), reason: z.string().max(500).optional(), expiresAt: z.string().max(40).optional() })).max(20) }) }),
    route('features.manage', (req, a) => billing.setFeatures(a, p(req, 'id'), req.body.overrides), 'Features updated'),
  );

  // ---- Billing
  r.get('/invoices', route('billing.view', (req) => billing.listInvoices(q(req))));
  r.post('/invoices', validateRequest({ body: z.object({ schoolId: z.string().min(1).max(40), fromSubscription: z.boolean().optional() }) }), route('billing.manage', (req, a) => billing.createInvoice(a, req.body), 'Draft invoice created', 201));
  r.get('/invoices/:id/pdf', async (req, res) => {
    const a = req.platform;
    if (!a) throw hidden();
    if (!canPlatform(a.role, 'billing.view')) throw new AppError(403, 'FORBIDDEN', "Your role can't do this.");
    const { pdf, fileName } = await billing.invoicePdf(p(req, 'id'));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    return res.send(pdf);
  });
  r.get('/invoices/:id', route('billing.view', (req) => billing.getInvoice(p(req, 'id'))));
  r.patch(
    '/invoices/:id',
    validateRequest({ params: id, body: z.object({ lines: z.array(z.object({ description: z.string().trim().min(1).max(200), quantity: z.number().min(0).max(1_000_000), unitPrice: money })).max(50).optional(), notes: z.string().max(1000).optional(), dueDate: z.string().max(40).nullable().optional() }) }),
    route('billing.manage', (req, a) => billing.updateInvoice(a, p(req, 'id'), req.body), 'Invoice updated'),
  );
  for (const action of ['issue', 'send', 'void', 'payments']) {
    r.post(
      `/invoices/:id/${action}`,
      validateRequest({ params: id, body: z.object({ reason: z.string().max(500).optional(), amount: z.number().optional(), date: z.string().max(40).optional(), method: z.enum(['bank_transfer', 'upi', 'cheque', 'card', 'other']).optional(), reference: z.string().max(100).optional() }).passthrough() }),
      route('billing.manage', (req, a) => billing.invoiceAction(a, p(req, 'id'), action, req.body), 'Done'),
    );
  }
  r.get('/billing/summary', route('billing.view', () => billing.billingSummary()));

  // ---- Data requests
  r.get('/data-requests', route('data.view', (req) => ops.listDataRequests(q(req))));
  r.get('/data-requests/:id/download', async (req, res) => {
    const a = req.platform;
    if (!a) throw hidden();
    if (!canPlatform(a.role, 'data.view')) throw new AppError(403, 'FORBIDDEN', "Your role can't do this.");
    const f = await ops.exportFile(p(req, 'id'));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    return res.send(f.data);
  });
  for (const action of ['start', 'complete', 'reject']) {
    r.post(
      `/data-requests/:id/${action}`,
      validateRequest({ params: id, body: reason.extend({ confirmUnpaid: z.boolean().optional() }) }),
      route('data.view', (req, a) => ops.dataRequestAction(a, p(req, 'id'), action, req.body, (cap) => canPlatform(a.role, cap)), 'Done'),
    );
  }

  // ---- Announcements, health
  const announcementBody = z.object({
    title: z.string().trim().min(2).max(160),
    message: z.string().trim().min(1).max(2000),
    audience: z.object({ type: z.enum(['all', 'schools', 'plans']), ids: z.array(z.string().max(40)).max(1000) }),
    channels: z.array(z.enum(['notification', 'banner'])).min(1),
    level: z.enum(['info', 'warning', 'maintenance']),
    startsAt: z.string().max(40),
    endsAt: z.string().max(40),
  });
  r.get('/announcements', route('announcements.view', () => ops.listAnnouncements()));
  r.post('/announcements', validateRequest({ body: announcementBody }), route('announcements.manage', (req, a) => ops.createAnnouncement(a, req.body), 'Announcement created', 201));
  r.patch('/announcements/:id', validateRequest({ params: id, body: announcementBody.partial().extend({ end: z.boolean().optional() }) }), route('announcements.manage', (req, a) => ops.updateAnnouncement(a, p(req, 'id'), req.body), 'Announcement updated'));
  r.get('/health', route('health.view', () => ops.health()));

  // ---- Team, settings, audit
  r.get('/team', route('team.manage', () => ops.team()));
  r.post('/team', validateRequest({ body: z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(254), role: z.enum(COMPANY_ROLES) }) }), route('team.manage', (req, a) => ops.inviteMember(a, req.body), 'Invite sent', 201));
  r.patch('/team/:id', validateRequest({ params: id, body: z.object({ role: z.enum(COMPANY_ROLES) }) }), route('team.manage', (req, a) => ops.changeRole(a, p(req, 'id'), req.body.role), 'Role changed'));
  for (const action of ['disable', 'enable', 'reset-mfa']) r.post(`/team/:id/${action}`, route('team.manage', (req, a) => ops.memberAction(a, p(req, 'id'), action), 'Done'));
  r.get('/settings', route('settings.manage', () => ops.getSettings()));
  r.put(
    '/settings',
    validateRequest({ body: z.object({ legalName: z.string().max(200), address: z.string().max(500), gstin: z.string().max(20), state: z.string().max(100), sacCode: z.string().max(10), invoicePrefix: z.string().max(10).regex(/^[A-Za-z0-9-]*$/), paymentTermsDays: z.number().int().min(0).max(120), defaultTrialDays: z.number().int().min(0).max(365), supportEmail: z.string().max(254), supportPhone: z.string().max(30) }).partial().passthrough() }),
    route('settings.manage', (req, a) => ops.saveSettings(a, req.body), 'Settings saved'),
  );
  r.get('/audit.csv', async (req, res) => {
    const a = req.platform;
    if (!a) throw hidden();
    if (!canPlatform(a.role, 'audit.view')) throw new AppError(403, 'FORBIDDEN', "Your role can't do this.");
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="raahi-ops-audit.csv"');
    return res.send(await ops.auditCsv(q(req)));
  });
  r.get('/audit', route('audit.view', (req) => ops.auditList(q(req))));

  // Anything else (signed in or not) is simply not there.
  r.use((_req, res) => sendError(res, 404, 'NOT_FOUND', 'Not found.'));
  return r;
}

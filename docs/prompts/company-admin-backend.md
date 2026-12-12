# MASTER PROMPT — Raahi Company Admin Panel: BACKEND

## ROLE
You are a senior backend engineer at Raahi (formerly CareerSaathi), a career-guidance platform for Indian schools. Build the backend for the **Raahi Company Admin Panel**: the internal tool the Raahi company uses to create and manage schools, plans, subscriptions, invoices, its own team and platform health. Do not write code until I say "build". First read the repo, confirm the brief, then list your questions and assumptions.

## REPO, BRANCH, RULES
- Repo: github.com/ryandsouza23/careersaathi (private). Work on the existing branch **`claude/quirky-hopper-g4dhtm`**. Do not create new branches; pull it before starting and often while working (the frontend developer pushes to the same branch).
- Extend the existing backend in `backend/` (Node 20, Express 5, TypeScript, MongoDB Atlas Mumbai via Mongoose 8, Zod `validateRequest`, JWT, pino, helmet, express-rate-limit, Vitest with in-memory MongoDB). Keep the routes → controllers → services → models pattern and the `{ success, message, data, error }` envelope (`utils/apiResponse`).
- Do not break the school portal (`/api/admin/*`, `/api/institution/*`), the student portal or voice calls (CareerSaathi). All existing tests must keep passing.
- Do not edit `frontend/` or `company-admin/` (the frontend developer owns them). Contract changes go in `docs/COMPANY_ADMIN_API.md` and a note in your summary.
- Never commit secrets: only `.env.example` with placeholders. No personal data in logs, URLs or error messages. Error messages are short, human-readable, under 200 characters, never stack traces.

## READ FIRST
- `docs/API_CONTRACT.md` (§1–7) and `backend/docs/API.md`: the existing school portal and how it is built.
- `backend/src/models/Institution.ts` (status, plan, hasDemoData), `models/admin.ts` (Invoice, DataRequest, ActivityEntry, Notification), `services/staffAuthService.ts` (school staff sign-in), `services/activityService.ts`, `services/messagingService.ts` (email/SMS adapter, log-only until a provider is chosen), `services/jobs.ts` (in-process job queue).
- The Raahi-team (`super_admin`) role and `/api/admin/schools` were **removed** from the school portal on purpose: company staff are NOT school users.

## WHAT TO BUILD

### 1. Company staff accounts and sign-in (completely separate from schools)
- New model `PlatformUser` (separate collection, never a school `User`): name, email, role, status (`invited` / `active` / `disabled`), passwordHash, TOTP secret (encrypted), recovery codes (hashed), failed attempts, lockUntil, lastActiveAt, invitedBy.
- Roles and what they can do:

| Role | Can |
|---|---|
| `owner` | Everything, including the team, settings and deleting school data |
| `admin` | Schools, plans, subscriptions, feature flags, data requests, announcements, support sessions |
| `finance` | Plans (read), subscriptions, invoices, payments, billing reports; schools read-only |
| `support` | Schools read-only, school staff (resend invite, disable/enable), support sessions, notes, health |
| `viewer` | Read-only everywhere except settings and team |

- Sign-in: email + password, then a **mandatory authenticator-app (TOTP) code**. First sign-in forces TOTP enrolment (QR code + 10 one-time recovery codes shown once). Password: 12+ characters. 5 wrong passwords or codes → 15-minute lock. Session JWT in an httpOnly cookie `rh_ops` (`SameSite=Strict`, `Path=/api/platform`, `Secure` in production), 8 h maximum, 30-minute idle timeout, revoked on logout, disable or role change (tokenVersion).
- Invites: an owner invites company staff by email (7-day single-use link, SHA-256 of the token stored). Accepting sets name + password, then TOTP enrolment.
- First owner: a CLI script `npm run platform:create-owner -- --email … --name …` that prints a one-time setup link. No default passwords. In development only, `npm run seed` may create `ops@raahi.example` with a printed password.

### 2. The panel must be hidden (security)
- All routes under **`/api/platform/*`**, mounted only when `PLATFORM_ENABLED=true`.
- Unauthenticated requests to any `/api/platform` route except the sign-in routes answer **404** (not 401), so the panel is not discoverable.
- Optional IP allowlist `PLATFORM_ALLOWED_IPS` (comma-separated; empty = off) applied before anything else (404 when not allowed).
- CORS for `/api/platform` allows only `PLATFORM_FRONTEND_URL` (the panel's own unlisted domain), never the school site's origin. `X-Robots-Tag: noindex, nofollow` on every platform response.
- Strict rate limits on sign-in routes; every sign-in, failure and lockout goes to the platform audit log.

### 3. Schools
- List with search (name, code, city), filters (status, plan, board, city, trial ending, overdue) and paging; each row: name, code, city, board, status, plan, seats used/total, renewal date, last activity, students, has demo data.
- **Create a school**: name, institution code (unique, digits; suggest the next free one), board, address, city, state, academic year, grades, contact email/phone, plan + seats + start date (or trial days), and the **first school admin** (name + email). Creates the Institution, the subscription and an invited `institution_admin`, and emails the school admin their invite (reuse `staffAuthService.createInvite`). The school then completes the existing onboarding wizard.
- Edit school details. Code changes are not allowed after creation (student IDs depend on it).
- Status actions, each with a required reason, logged, and the school's admins notified:
  - `pending_approval` → **activate**
  - `active` → **suspend** (staff cannot sign in; existing school sessions get `403 SCHOOL_SUSPENDED` on their next request; students cannot start calls)
  - `suspended` → **reactivate**
  - **offboard**: type the school name to confirm; optionally export data first; data is deleted after a 30-day grace period (a job), then the school record is anonymised. Offboarding is cancellable during the grace period.
- School staff (read): list the school's staff and roles; resend an invite; disable/enable a staff member; add another school admin (invite).
- Internal notes per school (company staff only; never shown to the school).
- The school's activity log (read-only view of `ActivityEntry`).

### 4. Support access ("open the school as support")
- `admin`/`support` can start a **read-only support session** for one school: reason required, 15–60 minutes, then it expires. It returns a one-time link that signs the company staff member into that school's portal as a special `support` session: read-only (every write answers `403 SUPPORT_READ_ONLY`), never sees counselling transcripts or summaries the student has not shared.
- The school portal shows a banner "Raahi support is viewing this school until 14:30" (add `supportSession` to `GET /api/auth/me`), and the school's own activity log records the start and end with the staff member's name and reason.
- End a session early from the panel. All support sessions are in the platform audit log.

### 5. Plans (catalogue)
- Plan: name, code, description, price (store money in **paise**, INR), billing period (`yearly` / `monthly`), pricing model (`per_student` / `flat`), included seats (students), limits (voice-call minutes per month, staff accounts, storage GB), features (`voice_calls`, `phone_calls`, `integrations`, `report_card_reading`, `whatsapp`, `sms`, `assessments`, `analytics`), status `active` / `inactive`, `isTrial`.
- **Activate / deactivate plans**: an inactive plan cannot be given to new subscriptions; existing subscriptions keep it until renewal (show how many schools use it). Plans in use cannot be deleted, only deactivated.

### 6. Subscriptions (one current per school, with history)
- Fields: school, plan, seats, price (snapshot of the plan's price, overridable with a discount and a reason), start, current period end, trial end, status (`trial`, `active`, `past_due`, `suspended`, `cancelled`, `expired`), auto-renew, history of changes.
- Actions: assign plan, **change plan or seats** (effective now or at renewal; no pro-rating in v1: a change "now" creates an adjustment invoice line for the remaining period, computed per day), extend trial, cancel (at period end or now, with a reason), reactivate.
- A daily job: trials ending in 7 days → notify the school admin and the company; trial or period ended without payment → `past_due` with a 7-day grace period → then the school is **suspended automatically** (reason "Payment overdue"); payment marks it active again.
- Keep `Institution.plan` (name, seats, renewsOn) in step, because the school portal reads it.

### 7. Feature flags and limits (enforced in the school portal)
- Effective features = the plan's features plus per-school overrides (on/off, with a reason and an optional expiry).
- Enforce in the existing school backend:
  - **Seats**: creating, importing or syncing students beyond the seat limit → `409 SEAT_LIMIT` ("Your plan allows 250 students. Ask Raahi to add seats."); a sync records the extra students as failed records.
  - **Features**: integrations, report-card reading, WhatsApp/SMS channels, assessments, analytics and voice/phone calls answer `403 FEATURE_NOT_IN_PLAN` when off.
  - **Voice minutes**: when the month's minutes are used up, new calls answer `429 VOICE_LIMIT_REACHED`; warn the school admin at 80% and 100%.
- Add `features` and `limits` (and `trialEndsAt`, `subscriptionStatus`) to `GET /api/admin/structure → profile`, so the school portal can hide what is off.

### 8. Invoices and payments
- Indian GST invoices: company GSTIN and address from settings, school billing name, address and GSTIN (optional), place of supply, SAC code, GST 18% (CGST+SGST within the company's state, IGST otherwise), sequential numbering per financial year (April–March): `RH/2026-27/0001`.
- Status `draft` → `issued` → `paid` / `void` / `overdue` (a job marks overdue after the due date). Generate from a subscription (period lines + adjustments) or create manual line items. Edit only while draft.
- **Record payment** (manual for v1): amount, date, method (`bank_transfer`, `upi`, `cheque`, `card`, `other`), reference; partial payments allowed. A `PaymentProvider` adapter seam for Razorpay later (webhook route stubbed, disabled).
- Invoice PDF (server-generated, A4) and email it to the school's billing contact (messaging adapter). Schools keep seeing their invoices at the existing `GET /api/admin/invoices`.
- Billing reports: MRR / ARR, revenue by month, outstanding and overdue amounts, renewals in the next 30/60/90 days.

### 9. Usage
- Monthly per school: active students, staff accounts, voice-call minutes and calls (from `CounsellingSession` durations), phone calls, messages sent, documents stored (GB), syncs run and failed. A nightly job stores a monthly snapshot; the current month is computed live.
- Shown against the plan's limits.

### 10. Data requests (DPDP Act 2023)
- Schools already create export or deletion requests (`DataRequest`). Company queue: list, assign, start, complete, reject (reason).
- **Export**: a job builds a ZIP (JSON + CSV per collection: students, marks, documents list, consent records, activity log; files included), stored privately, with a 7-day signed download link, emailed to the school admin.
- **Deletion**: requires an `owner`; 30-day grace period; then deletes the school's personal data (students, marks, documents and files, sessions, transcripts, summaries, consent, notes), keeps invoices (legal requirement) and the platform audit entry. Never deletes a school with an unpaid invoice without owner confirmation.

### 11. Announcements to schools
- Send to all schools, selected schools or by plan: an in-app notification for school admins and/or a banner on the school portal (info / warning / maintenance) with start and end times. Add `GET /api/admin/banners` for the school portal.

### 12. Platform health (read-only)
- Hey Koala and AWS Bedrock reachability and recent error rate, sync failures in the last 24 h by school, job queue length and failures, recent server errors (counts only, no personal data), storage used.

### 13. Company team, settings, audit
- Team: invite, change role, disable, reset a member's TOTP (owner only; they re-enrol at next sign-in). Owners cannot remove the last owner.
- Settings (owner): company legal name, address, GSTIN, state, SAC code, invoice prefix, payment terms (days), default trial days, support email/phone, consent text versions available to schools.
- **Platform audit log**: every write and every support session (actor, role, action, target school, before/after where useful, reason, IP, time). Append-only; filter by actor, school, action and date; CSV export.

### 14. Dashboard
- Schools by status, students, staff, calls and voice minutes this month, MRR/ARR, overdue amount, trials ending in 7 days, renewals in 30 days, open data requests, sync failures in 24 h, recent platform activity.

## API (all under `/api/platform`; write the full contract in `docs/COMPANY_ADMIN_API.md`)
- Auth: `POST /auth/login`, `POST /auth/mfa/setup`, `POST /auth/mfa/verify`, `POST /auth/recovery`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`, `GET /invites/:token`, `POST /invites/:token/accept`.
- `GET /dashboard`.
- Schools: `GET /schools`, `POST /schools`, `GET /schools/:id`, `PATCH /schools/:id`, `POST /schools/:id/{activate,suspend,reactivate,offboard,cancel-offboard}`, `GET /schools/:id/staff`, `POST /schools/:id/staff/invite`, `POST /schools/:id/staff/:userId/{resend-invite,disable,enable}`, `GET /schools/:id/usage`, `GET /schools/:id/activity`, `GET|POST /schools/:id/notes`, `POST /schools/:id/support-sessions`, `DELETE /support-sessions/:id`.
- Plans: `GET /plans`, `POST /plans`, `PATCH /plans/:id`, `POST /plans/:id/{activate,deactivate}`.
- Subscriptions: `GET /schools/:id/subscription`, `POST /schools/:id/subscription`, `PATCH /schools/:id/subscription`, `POST /schools/:id/subscription/{extend-trial,cancel,reactivate}`, `GET|PUT /schools/:id/features`.
- Billing: `GET /invoices`, `POST /invoices`, `GET /invoices/:id`, `PATCH /invoices/:id`, `POST /invoices/:id/{issue,void,send,payments}`, `GET /invoices/:id/pdf`, `GET /billing/summary`.
- `GET /data-requests`, `POST /data-requests/:id/{start,complete,reject}`, `GET /data-requests/:id/download`.
- `GET|POST /announcements`, `PATCH /announcements/:id`.
- `GET /health`, `GET|POST /team`, `PATCH /team/:id`, `POST /team/:id/{disable,enable,reset-mfa}`, `GET|PUT /settings`, `GET /audit`, `GET /audit.csv`.
- List endpoints return `{ items, total, page, pageSize }`.
- Error codes to use: `INVALID_CREDENTIALS`, `MFA_REQUIRED`, `INVALID_CODE`, `ACCOUNT_LOCKED`, `FORBIDDEN`, `NOT_FOUND`, `DUPLICATE_CODE`, `DUPLICATE_EMAIL`, `PLAN_INACTIVE`, `PLAN_IN_USE`, `INVOICE_NOT_DRAFT`, `LAST_OWNER`, `CONFIRMATION_MISMATCH`, `SEAT_LIMIT`, `FEATURE_NOT_IN_PLAN`, `VOICE_LIMIT_REACHED`, `SCHOOL_SUSPENDED`, `SUPPORT_READ_ONLY`.

## SECURITY AND PRIVACY
- Company staff never see counselling transcripts, unshared summaries or counselling-note text (same rules as the school portal); student data in the panel is limited to counts unless in a support session.
- TOTP secrets and any provider keys encrypted at rest (`DATA_ENCRYPTION_KEY`, as for integration credentials). Recovery codes and invite tokens hashed.
- Every write is audited; destructive actions need a typed confirmation and a reason.

## ENVIRONMENT (add to `.env.example`, placeholders only)
`PLATFORM_ENABLED`, `PLATFORM_FRONTEND_URL`, `PLATFORM_ALLOWED_IPS`, `PLATFORM_SESSION_HOURS`, `PLATFORM_IDLE_MINUTES`, `COMPANY_STATE` (for CGST/SGST vs IGST), `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` (unused in v1).

## TESTS
Role permissions for every company role; 404 for unauthenticated platform routes and blocked IPs; TOTP enrolment and lockout; create school + first admin invite; suspend blocks school sign-in and existing sessions; plan deactivation; subscription change and the overdue → suspended job; seat limit on create/import/sync; feature flags; invoice numbering, GST split and payments; support session read-only and logged on both sides; offboarding grace and deletion; audit entries for every write. Then run the company-admin frontend against it and click through every screen as each role.

## DELIVERABLES WHEN I SAY "BUILD"
1. A short plan (models to create or extend, routes by module, anything you'd change in this brief and why).
2. Build in this order: company auth and hiding → schools and school staff → plans and subscriptions → feature flags and limits in the school portal → invoices and payments → support sessions → usage, data requests, announcements, health → team, settings, audit, dashboard.
3. After each module: tests passing, `docs/COMPANY_ADMIN_API.md` and `backend/docs/API.md` updated, notes for the frontend developer.
4. A list of every assumption made.

# Raahi Ops (company admin) API: what the frontend expects

The frontend developer wrote this file from `docs/prompts/company-admin-backend.md` and the code in `company-admin/`. The backend developer owns the contract. Change anything here that the backend does differently, and tell the frontend developer. Section 10 lists every place the frontend asks for something the brief does not spell out.

The TypeScript types in `company-admin/src/types/index.ts` are the exact shapes the panel reads. `company-admin/src/services/mock/server.ts` is a working mock of every route below, including the role checks and GST maths. When this file is unclear, read the mock.

## 1. Conventions

- **Base path:** everything is under `/api/platform`. In development the panel runs on port 5174 and proxies only `/api/platform` to the backend.
- **Envelope:** every response uses the school portal's envelope:

  ```
  { success, message, data, error: { code, details? } | null }
  ```

  On a 4xx, `message` is shown to the user as written, so keep it plain English.
- **Session:** an httpOnly cookie, sent with `credentials: 'include'`.
  - Use a different cookie name from the school portal (the mock assumes `rh_ops`), with `SameSite=Strict` and `Secure`.
  - The panel stores nothing in localStorage.
- **Hidden routes:** when there is no session, an IP is blocked, or `PLATFORM_ENABLED` is off, **every route answers 404**. It never answers 401.
  - The open routes are login, MFA, recovery and invites.
  - On any 404 the panel calls `GET /auth/me`. If that is also 404, the user is signed out.
- **Wrong role:** a signed-in user whose role lacks the capability gets **403 `FORBIDDEN`**. The panel hides what a role cannot use, so a 403 means a bug or stale data.
- **Money:** integer paise everywhere, in both requests and responses. Prices that are "per student" are paise per seat per period.
- **Dates:** ISO 8601 in UTC. The panel shows them in IST. A date-only field (such as `startDate`, `dueDate` or `date` on a payment) is sent as the ISO time of IST midnight. For example, 1 Apr 2026 is sent as `2026-03-31T18:30:00.000Z`.
- **Lists:** `{ items, total, page, pageSize }`. `page` starts at 1. The panel sends `page` and `pageSize`, default 25.
  - These endpoints return **plain arrays**, because they are small: `/plans`, `/team`, `/announcements`, `/support-sessions`, `/schools/:id/staff`, `/schools/:id/notes` and `/schools/:id/features`. If any of them is paged, tell the frontend developer.
- **Reasons:** every destructive action sends `reason`, a non-empty string. Store it in the audit log.

## 2. Roles and capabilities

The panel uses this map (`company-admin/src/lib/permissions.ts`). The backend must enforce the same map.

| Capability | owner | admin | finance | support | viewer |
|---|---|---|---|---|---|
| dashboard, schools.view, plans.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| schools.manage (create, edit, activate, suspend, reactivate) | ✓ | ✓ | | | |
| schools.offboard | ✓ | ✓ | | | |
| schools.staff (invite school admin, resend, disable/enable) | ✓ | ✓ | | ✓ | |
| schools.notes (add) | ✓ | ✓ | | ✓ | |
| support.sessions (start/end/list) | ✓ | ✓ | | ✓ | |
| plans.manage | ✓ | ✓ | | | |
| subscriptions.manage (change plan, extend trial, cancel, reactivate) | ✓ | ✓ | ✓ | | |
| features.manage (overrides) | ✓ | ✓ | | | |
| billing.view | ✓ | ✓ | ✓ | | ✓ |
| billing.manage (draft, issue, send, void, payments) | ✓ | | ✓ | | |
| data.view / data.manage (start, complete or reject an export) | ✓ / ✓ | ✓ / ✓ | | | ✓ / |
| data.delete (start, complete or reject a deletion) | ✓ | | | | |
| announcements.view / .manage | ✓ / ✓ | ✓ / ✓ | | ✓ / | ✓ / |
| health.view | ✓ | ✓ | | ✓ | ✓ |
| audit.view | ✓ | ✓ | ✓ | | ✓ |
| team.manage, settings.manage | ✓ | | | | |

All roles can view a school's detail tabs. On those tabs the Billing tab and the invoice list need `billing.view`.

## 3. Auth

Sign-in has two steps. The password step returns a short-lived `challengeId`, which is not a session. Only a correct TOTP or recovery code sets the cookie.

| Route | Body | `data` on success |
|---|---|---|
| `POST /auth/login` | `{ email, password }` | `{ step: 'mfa' \| 'enrol', challengeId }` |
| `POST /auth/mfa/setup` | `{ challengeId }` (enrol step only) | `{ otpauthUrl, secret }`; the panel draws the QR code itself |
| `POST /auth/mfa/verify` | `{ challengeId, code }` | `{ user }`, plus `recoveryCodes: string[10]` the first time (enrolment). **Sets the cookie.** |
| `POST /auth/recovery` | `{ challengeId, code }` | `{ user }`. **Sets the cookie.** The recovery code is used up. |
| `GET /auth/me` | | `{ user: { id, name, email, role } }`, or 404 when signed out |
| `POST /auth/logout` | `{ everywhere: boolean }` | `null`. `everywhere: true` ends all of the user's sessions. |
| `POST /auth/password` | `{ currentPassword, newPassword }` | `null` |
| `GET /invites/:token` | | `{ email, role, invitedBy, expiresAt }`, or 404 when the token is unknown, used or expired |
| `POST /invites/:token/accept` | `{ name, password }` | `{ step: 'enrol', challengeId }`. The user then enrols TOTP as above. |

The panel expects these errors:
- `INVALID_CREDENTIALS` (401 or 400). Use the same message for an unknown email.
- `INVALID_CODE`.
- `ACCOUNT_LOCKED` (423). `message` should say when the account unlocks.
- An expired or unknown `challengeId` should return `INVALID_CODE` with a message telling the user to sign in again.

The panel enforces at least 12 characters for passwords. The idle timeout in the panel is 30 minutes, with a warning 2 minutes before. The server should also enforce `PLATFORM_IDLE_MINUTES` and `PLATFORM_SESSION_HOURS`.

## 4. Dashboard

`GET /dashboard` returns `Dashboard`:
- `schoolsByStatus`, `students`, `staff`, `callsThisMonth`, `voiceMinutesThisMonth`.
- `mrr`, `arr`, `overdueAmount`, `trialsEnding7d`, `renewals30d`, `openDataRequests`, `syncFailures24h`.
- `revenueByMonth`: the last 12 months, as `{ month: 'YYYY-MM', amount }`.
- `attention`: up to 8 items, as `{ kind: 'overdue'|'trial'|'sync'|'pending', schoolId, schoolName, detail }`.
- `recentActivity`: the last 10 audit entries.

Finance and viewer users see the money figures. Support users do not see the money tiles in the panel, but the backend can still send the figures.

## 5. Schools

| Route | Notes |
|---|---|
| `GET /schools?search&status&plan&board&city&trialEnding&overdue&page&pageSize` | `Paged<SchoolRow>`. `search` matches the name, code, city and contact email. `trialEnding=true` means the trial ends within 7 days; `overdue=true` means `overdueAmount > 0`. |
| `GET /schools/next-code` | **Not in the brief.** Returns `{ code }`, the next free school code, which the create form fills in for the user. |
| `POST /schools` | `CreateSchoolInput` → `SchoolDetail`. Creates the school, the subscription (or trial) and the first institution admin, then emails the admin's invite. Errors: `DUPLICATE_CODE`, `DUPLICATE_EMAIL` and `PLAN_INACTIVE`, each shown next to the matching field. |
| `GET /schools/:id` | `SchoolDetail`. It includes `features`, the list of effective features. |
| `PATCH /schools/:id` | Any of name, board, address, city, state, academicYear, grades, contactName, contactEmail, contactPhone, billingName and gstin. |
| `POST /schools/:id/{activate,suspend,reactivate,offboard,cancel-offboard}` | Body `{ reason, confirmName?, exportFirst? }` → `SchoolDetail`. `suspend` and `offboard` send `confirmName`, the school name as the user typed it; return `CONFIRMATION_MISMATCH` if it does not match exactly. `offboard` also sends `exportFirst`. The response's `offboarding` holds `{ requestedAt, deleteAfter, exportFirst, reason }`. |
| `GET /schools/:id/staff` | `SchoolStaff[]`. Names, emails, roles and status only. |
| `POST /schools/:id/staff/invite` | `{ name, email }` → `SchoolStaff`, as an institution admin. Errors: `DUPLICATE_EMAIL`, `SEAT_LIMIT`. |
| `POST /schools/:id/staff/:userId/{resend-invite,disable,enable}` | No body → `SchoolStaff`. |
| `GET /schools/:id/usage` | `{ months: UsageMonth[12], limits: { voiceMinutes, staffAccounts, storageGb, seats } }` |
| `GET /schools/:id/activity` | `Paged<ActivityEntry>`, the school's activity, newest first. This covers both school-side and Raahi-side events. |
| `GET /schools/:id/notes`, `POST /schools/:id/notes` | `SchoolNote[]`, newest first. `POST` takes `{ text }`. Notes are internal and never shown to the school. |

## 6. Plans, subscriptions and features

**Plans**

| Route | Notes |
|---|---|
| `GET /plans` | `Plan[]`, including inactive plans. `schoolCount` is the number of schools on the plan now. |
| `POST /plans` | `PlanInput` → `Plan`. |
| `PATCH /plans/:id` | Partial `PlanInput` → `Plan`. Existing subscriptions keep their price. |
| `POST /plans/:id/{activate,deactivate}` | No body. An inactive plan cannot be given to new schools (`PLAN_INACTIVE`). Deactivating does not move existing schools. Return `PLAN_IN_USE` only if you decide to block deactivation. The panel expects deactivation to be allowed. |

**Subscriptions**

| Route | Notes |
|---|---|
| `GET /schools/:id/subscription` | `Subscription \| null`. `history` is newest first. |
| `PATCH /schools/:id/subscription` | `SubscriptionChange { planId, seats, effective: 'now'\|'renewal', priceOverride?, reason? }`. `reason` is required when `priceOverride` is set. A change at renewal fills `pendingChange`. The brief's `POST /schools/:id/subscription` (create) is not used, because `POST /schools` creates the first subscription. |
| `POST /schools/:id/subscription/extend-trial` | `{ days, reason }` |
| `POST /schools/:id/subscription/cancel` | `{ when: 'period_end'\|'now', reason }`. `period_end` sets `cancelAt` and turns `autoRenew` off. |
| `POST /schools/:id/subscription/reactivate` | `{ reason }` |

**Features**

| Route | Notes |
|---|---|
| `GET /schools/:id/features` | `FeatureState[]`, one entry per key in `voice_calls, phone_calls, integrations, report_card_reading, whatsapp, sms, assessments, analytics`. Each entry is `{ key, inPlan, override?, effective }`. |
| `PUT /schools/:id/features` | `{ overrides: [{ key, enabled: true\|false\|null, reason?, expiresAt? }] }`. `null` removes the override. `reason` is required when `enabled` is not null. The response is the new `FeatureState[]`. |

## 7. Billing

| Route | Notes |
|---|---|
| `GET /invoices?status&schoolId&from&to&page&pageSize` | `Paged<InvoiceRow>` **plus `totals: { outstanding, overdue }`** across the whole filter, not only the current page. `from` and `to` filter on the issue date. |
| `POST /invoices` | `{ schoolId, fromSubscription?: boolean }` → a draft `Invoice`. With `fromSubscription`, the backend pre-fills one line from the current subscription. |
| `GET /invoices/:id` | `Invoice`. This **includes `seller`**: Raahi's `legalName`, `address`, `gstin` and `state`, copied from settings when the invoice is issued. |
| `PATCH /invoices/:id` | `{ lines?: [{ description, quantity, unitPrice }], notes?, dueDate? }`. Drafts only, otherwise `INVOICE_NOT_DRAFT`. The server works out `amount`, `subtotal` and tax. |
| `POST /invoices/:id/issue` | Gives the next number, such as `RH/2026-27/0001` (the prefix comes from settings and the financial year runs April to March). Sets `issueDate` and sets `dueDate` from the payment terms when it is empty. |
| `POST /invoices/:id/send` | Emails the PDF to the school's billing contact and sets `sentAt`. |
| `POST /invoices/:id/void` | `{ reason }`. Issued or overdue invoices only, and never one that is paid. The number is kept. |
| `POST /invoices/:id/payments` | `{ amount, date, method: 'bank_transfer'\|'upi'\|'cheque'\|'card'\|'other', reference? }`. Part payments are allowed. When `balance` reaches 0, the status becomes `paid`. |
| `GET /invoices/:id/pdf` | `application/pdf`. The panel opens it in a new tab. |
| `GET /billing/summary` | `BillingSummary`. `renewals` holds rows for 30, 60 and 90 days; `upcomingRenewals` lists renewals in the next 90 days. |

**GST:** tax is 18% of the subtotal.
- If the school's state equals `COMPANY_STATE`, split it into CGST 9% and SGST 9%, and set `intraState: true`. Otherwise charge IGST 18%.
- Round each tax line to whole paise.
- `placeOfSupply` is the school's state. `sacCode` comes from settings (999293 in the mock).

The overdue job sets `status: 'overdue'` once the `dueDate` has passed and `balance` is above 0.

## 8. Support sessions

| Route | Notes |
|---|---|
| `GET /support-sessions` | **Not in the brief.** Lists the active sessions, as `SupportSession[]`, for the Support sessions page and the school header. |
| `POST /schools/:id/support-sessions` | `{ reason, minutes }`. `minutes` is one of 15, 30, 60 or 120. The response includes **`link`**: a one-time URL into the school portal that signs the staff member in as a read-only institution admin. The panel opens it in a new tab and never shows it again. |
| `DELETE /support-sessions/:id` | Ends the session at once. The school-portal session cookie must stop working. |

## 9. Data requests, announcements, health, team, settings, audit

**Data requests**

| Route | Notes |
|---|---|
| `GET /data-requests?status` | `Paged<DataRequest>` |
| `POST /data-requests/:id/start` | No body. |
| `POST /data-requests/:id/complete` | `{ confirmUnpaid?: boolean }` |
| `POST /data-requests/:id/reject` | `{ reason }` |
| `GET /data-requests/:id/download` | The export file. |

- **Not in the brief:** when a deletion is completed for a school with unpaid invoices, return `409 UNPAID_INVOICE` (or set `hasUnpaidInvoice` on the list row). The panel then asks again and resends with `confirmUnpaid: true`.
- Completing a deletion sets `status: 'scheduled'` and `deleteAfter` 30 days ahead.
- Completing an export sets `downloadExpiresAt`.

**Announcements**

| Route | Notes |
|---|---|
| `GET /announcements` | `Announcement[]`, newest first. `status` is worked out from the times. `reach` is the number of schools reached. |
| `POST /announcements` | `AnnouncementInput` |
| `PATCH /announcements/:id` | A partial `AnnouncementInput`, or `{ end: true }`, which sets `endsAt` to now. |

**Health**
- `GET /health` returns `PlatformHealth`. `services` holds one row each for Hey Koala, AWS Bedrock, the database, email and the job queue (keys are free text). The response contains counts only and no personal data.

**Team**

| Route | Notes |
|---|---|
| `GET /team` | `TeamMember[]` |
| `POST /team` | `{ name, email, role }`. Emails an invite to `PLATFORM_FRONTEND_URL/invite/:token`. |
| `PATCH /team/:id` | `{ role }` |
| `POST /team/:id/{disable,enable,reset-mfa}` | `LAST_OWNER` when the change would leave no active owner. Users cannot disable themselves or change their own role. |

**Settings and audit**

| Route | Notes |
|---|---|
| `GET /settings`, `PUT /settings` | `CompanySettings`. `consentVersions` is read-only from the panel. |
| `GET /audit?actor&schoolId&action&from&to&page&pageSize` | `Paged<AuditEntry>`, newest first. `action` is a substring match. |
| `GET /audit.csv` | The same filters, with no paging. The panel links to it directly. |

## 10. Additions to the brief

### Platform routes

1. `GET /schools/next-code` (section 5).
2. `GET /support-sessions` (section 8).
3. `challengeId` in the two-step sign-in (section 3), and `everywhere` on `POST /auth/logout`.
4. `totals` on `GET /invoices`, and `seller` on `Invoice` (section 7).
5. The `UNPAID_INVOICE` code and `confirmUnpaid` (section 9).
6. `confirmName` on suspend and offboard, checked on the server, which returns `CONFIRMATION_MISMATCH`.
7. `PATCH /schools/:id/subscription` is used for every plan change. `POST /schools/:id/subscription` is not used.

### School portal (`/api/...`, for the existing `frontend/`)

8. `GET /api/auth/me`: during a support session, the user has `supportSession: { staffName, endsAt, reason? }`. The portal shows a navy banner and turns off its write buttons.
9. While a support session is active, every non-GET request must fail with **403 `SUPPORT_READ_ONLY`**. The exceptions are `/api/auth/*` and the read-only `POST .../preview` routes. The portal also blocks these requests on the client, but the server must enforce the rule.
10. The school profile (`profile` in `GET /api/admin/structure`) gains `features: PlanFeature[]` (the effective features), `limits: { seats, staffAccounts, voiceMinutes }`, `subscriptionStatus` and `trialEndsAt`.
    - When `features` is missing, the portal treats everything as allowed, so older backends keep working.
    - Turning a feature off hides Assessments (`assessments`), Integrations (`integrations`), Marks analytics (`analytics`) and scanned report cards (`report_card_reading`). It also removes the WhatsApp and SMS channel options (`whatsapp`, `sms`).
11. `GET /api/admin/banners` returns `{ id, level: 'info'|'warning'|'maintenance', title, message, endsAt }[]`: the live banner announcements for this school.
12. The portal shows friendly messages for these error codes:
    - `SEAT_LIMIT`, `FEATURE_NOT_IN_PLAN`, `VOICE_LIMIT_REACHED`, `SUPPORT_READ_ONLY`.
    - `SCHOOL_SUSPENDED`. The portal also shows a full-width "school suspended" banner when it gets this code.
13. Two error codes the brief does not list, which the panel's mock uses:
    - `INVALID_STATE` (409): the action does not fit the current status, for example suspending a school that is not active, or voiding a paid invoice.
    - `VALIDATION_ERROR` (400): bad input. Put field errors in `error.details`.
    The panel shows `message` for both.

## 11. Backend implementation notes (raahi Ops backend)

The backend implements every route above (`backend/src/routes/platformRoutes.ts`, services in `backend/src/services/platform/`). Where it differs from, or adds to, the sections above:

| Topic | What the backend does |
|---|---|
| Enabling | `/api/platform` exists only when `PLATFORM_ENABLED=true`. Optional `PLATFORM_ALLOWED_IPS`. CORS allows only `PLATFORM_FRONTEND_URL`. Every response has `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`. |
| 404 when signed out | Everything except `/auth/login`, `/auth/mfa/*`, `/auth/recovery`, `/auth/logout` and `/invites/*` answers 404 without a session, **before** body validation, so a bad body never reveals a route. |
| Cookie | `rh_ops`, httpOnly, `SameSite=Strict`, `Path=/api/platform`, `Secure` in production. Server-side sessions: `PLATFORM_SESSION_HOURS` maximum, `PLATFORM_IDLE_MINUTES` idle. Changing your password signs out your other browsers; a role change, disable or 2FA reset signs that person out everywhere. |
| TOTP | Real RFC 6238 codes (30 s, ±1 step for clock drift, no replay). `mfa/setup` returns the secret grouped in fours. Recovery codes look like `a1b2-c3d4`. **Development only:** `RAAHI_DEMO_OTP` (e.g. `123456`) is also accepted as an authenticator code. Never in production. |
| Lockout | 5 wrong passwords or codes → `423 ACCOUNT_LOCKED` for 15 minutes; `error.details.unlocksAt`. |
| Support link | `link` is `{FRONTEND_URL}/api/support/{token}` on the **school** site. Opening it once sets the school-portal cookie for the session's length and redirects to `/institution`. A second use answers 410. Ending the session signs that browser out on its next request (401). `minutes` may be 15 to 120. |
| Support read-only | Every non-GET school-portal request answers `403 SUPPORT_READ_ONLY`, except `/api/auth/*` and `POST …/preview`. Counselling notes (`GET …/notes`, `/followups`) are refused too. `GET /api/auth/me` includes `supportSession`. |
| School status | `pending_approval` schools can sign in (to finish onboarding). `suspended` and `offboarded` schools answer `403 SCHOOL_SUSPENDED` on every request, for staff and students. `offboarding` schools keep access during the 30-day grace period. |
| Plans | Deactivating is always allowed (`PLAN_IN_USE` is not used). Prices in paise. |
| Subscriptions | A change "now" to a higher price drafts an adjustment invoice (price difference × days left ÷ period days). "At renewal" fills `pendingChange`, applied by the renewal job. |
| Billing jobs (hourly) | Issued invoices past `dueDate` → `overdue`. Any overdue invoice → subscription `past_due`; 7 days later the subscription and school are **suspended** ("Payment overdue"). Paying every overdue invoice lifts both automatically. At trial end the plan starts and the first invoice is issued automatically (if the price is above 0); renewals issue their invoice automatically. Trial reminder to the school admins 7 days before the end. |
| Invoices | `void` works on drafts too, never on paid invoices or invoices with payments. `totals` covers the school and date filters (not the status filter). The PDF is generated by the backend (A4, text only). `send` emails the school's contact email (no provider yet: logged). |
| Data requests | Every action needs `data.manage`; any action on a deletion request also needs `data.delete`. An export is a ZIP (JSON per area, `students.csv`, uploaded files). Counselling transcripts and summaries are student-private and not included. The school admins get a 7-day signed link by email. A deletion runs 30 days after Complete: personal data and files are deleted, invoices, the subscription record and the audit log are kept, and the school is renamed "Deleted school {code}". |
| Usage | Computed live from calls, syncs, files and a message counter (messages are counted from now on). No nightly snapshot yet. |
| Health | Hey Koala and Bedrock status come from the last 24 hours of calls and summaries (no live ping), so they have `errorRate` but no `latencyMs`. Frontend: the card shows a stray "· " before the error rate when `latencyMs` is missing. Email shows "degraded" until a provider is chosen. `syncFailures[].lastError` has student admission numbers removed. |
| Authenticator setup | `POST /auth/mfa/setup` returns the same secret for repeat calls on one challenge (the page calls it twice in React development mode). |
| First owner | `npm run platform:create-owner -- --email … --name …` prints a one-time invite link. No default passwords. |
| Demo logins (development seed) | `ops@raahi.example` (owner), `ops-admin@`, `ops-finance@`, `ops-support@`, `ops-viewer@raahi.example`, password `SEED_DEMO_PASSWORD`; each enrols the authenticator app on first sign-in (or use `RAAHI_DEMO_OTP`). |

# MASTER PROMPT — Raahi Company Admin Panel: FRONTEND

## ROLE
You are a senior frontend engineer at Raahi (formerly CareerSaathi), a career-guidance platform for Indian schools. Build the **Raahi Company Admin Panel**: the internal web app the Raahi company uses to create and manage schools, plans, subscriptions, invoices, its own team and platform health. It is **not** for schools. Do not write code until I say "build". First read the repo, confirm the brief, then list your questions and assumptions.

## REPO, BRANCH, RULES
- Repo: github.com/ryandsouza23/careersaathi (private). Work on the existing branch **`claude/quirky-hopper-g4dhtm`**. **Do not create new branches.** Pull it before starting and often (the backend developer pushes to the same branch).
- Build the panel as a **new, separate app in `company-admin/`** (its own `package.json`, Vite, React, TypeScript), not inside `frontend/`. Reuse the look of the school portal (Tailwind, the same colours, fonts, components and tone) by copying what you need. Don't import from `frontend/`.
- Only touch `frontend/` for the small school-portal changes in step 1 and "Changes to the school portal" below.
- Do not edit `backend/`. If the API needs to change, write it in `docs/COMPANY_ADMIN_API.md` and tell the backend developer.
- Never commit secrets: only `.env.example` files with placeholders.
- Same stack as the school portal: React, TypeScript, Vite, React Router, TanStack Query, react-hook-form + zod, Tailwind, Recharts, lucide icons. The same API envelope `{ success, message, data, error }`.

## READ FIRST
- `docs/prompts/company-admin-backend.md`: the backend brief. Every route, role and rule below comes from it. `docs/COMPANY_ADMIN_API.md` once the backend developer writes it.
- `frontend/`: the existing school portal (components, layout, `services/api.ts`, mock mode in `services/mock/`, `lib/permissions.ts`), to match its design and patterns.

## STEP 1: Remove the Raahi-team features from the school portal (`frontend/`)
The backend no longer has a `super_admin` role or `/api/admin/schools`. In `frontend/`:
- Remove the **Schools** page and route (`/institution/schools`), the **school switcher** in the top bar, `useSchools`, `schools.manage`, and `super_admin` from `lib/permissions.ts`, `types/api.ts` (Role), the nav and the mock data (`team@raahi.example`, Green Valley and Sunrise schools).
- Remove `team@raahi.example` from `frontend/README.md`.
- Check the school portal still builds and works in mock mode.

## STEP 2: Keep the panel hidden
The company login must **not** be visible from the school or student site.
- **Separate app, separate address:** `company-admin/` is built and deployed on its own domain (for example `ops.<company-domain>`, decided later), never under the school site's domain or paths.
- **No links anywhere:** nothing in `frontend/` (login page, footer, menus, help, sitemap, 404 page) mentions or links to the company panel. The school site's JavaScript bundle must contain none of its code or URLs: search the built `frontend/dist` for "platform" and "company-admin" before you finish.
- **Not indexed:** `<meta name="robots" content="noindex, nofollow">` on every page, a `robots.txt` with `Disallow: /`, no sitemap, a neutral page title ("Raahi Ops") and no favicon branding that hints at an admin area.
- **The login page shows nothing extra:** no "forgot which email" hints, no sign-up, and no different messages for unknown emails. The backend answers 404 for every platform route until you are signed in, so treat 404 on `GET /api/platform/auth/me` as "signed out".
- Dev server on its own port (5174) with its own proxy to `/api/platform`.

## WHO USES IT (company roles)
| Role | Can |
|---|---|
| `owner` | Everything, including the team, settings and deleting school data |
| `admin` | Schools, plans, subscriptions, feature flags, data requests, announcements, support sessions |
| `finance` | Plans (read), subscriptions, invoices, payments, billing reports; schools read-only |
| `support` | Schools read-only, school staff (resend invite, disable/enable), support sessions, notes, health |
| `viewer` | Read-only everywhere except settings and team |

Hide what a role can't use (a `can(role, capability)` map like `frontend/src/lib/permissions.ts`); the backend enforces it too.

## SCREENS

### Sign-in and account
1. **Sign in:** email + password, then a 6-digit authenticator-app code. On first sign-in, an **enrolment screen**: QR code (from `otpauthUrl`), a manual key, confirm with a code, then show **10 recovery codes once** (copy / download, and "I've saved them" before continuing). A "Use a recovery code" link.
2. **Accept invite** (`/invite/:token`): name, password (12+ characters, with a strength hint), then enrolment.
3. **My account:** change password, sign out everywhere.
- Lockout, expired code and other errors: show the backend's `message`. Idle for 30 minutes → a warning, then sign out.

### Dashboard
Cards for schools by status, students, staff, calls and voice minutes this month, **MRR / ARR**, overdue amount, trials ending in 7 days, renewals in 30 days, open data requests, sync failures in 24 h. A revenue-by-month chart, and lists of "Needs attention" (overdue, trials ending, failed syncs, pending approval) and recent platform activity.

### Schools
- **List:** search (name, code, city); filters (status, plan, board, city, trial ending, overdue); paging; columns name, code, city, board, status badge, plan, seats used/total (bar), renewal date, last activity.
- **Create school** (a 3-step form):
  1. school details (name, code with a suggested next free number, board, address, city, state, academic year, grades, contact);
  2. plan, seats, start date or trial days, price override with a reason;
  3. first school admin (name + email).
  The review step says the school admin will get an invite email.
- **School detail**, with a status badge and action buttons in the header. Tabs:
  - **Overview:** details, contacts, plan, seats, usage summary, flags.
  - **Plan & billing:** current subscription, change plan/seats (now or at renewal), extend trial, cancel / reactivate, subscription history, this school's invoices.
  - **Features:** each feature showing on/off from the plan, per-school overrides with a reason and an optional expiry.
  - **Usage:** monthly charts against the limits (students, voice minutes, calls, messages, storage, syncs).
  - **Staff:** school staff and roles; resend invite, disable/enable, add another school admin.
  - **Activity:** the school's activity log, read-only.
  - **Notes:** internal notes, with a clear label that the school never sees them.
- **Status actions** (each needs a reason in a dialog): Activate (pending → active), Suspend (red dialog explaining that staff can't sign in and students can't call), Reactivate, **Offboard** (type the school name to confirm; option "export data first"; shows the 30-day grace period and a Cancel offboarding button during it).
- **Open as support:** a dialog asking for the reason and a duration (15–60 min). It opens the school portal in a new tab, read-only. A "Support sessions" panel shows active ones with an End button.

### Plans
- List of plans with status (active / inactive) and the number of schools on each.
- Create / edit a plan: name, code, description, price in **₹** (the API uses paise: convert carefully), yearly / monthly, per-student or flat pricing, included seats, limits (voice minutes per month, staff accounts, storage), feature checkboxes, trial plan toggle.
- **Activate / Deactivate** with a confirmation that explains existing schools keep the plan until renewal. A plan in use can't be deleted.

### Billing
- **Invoices list:** filter by status (draft, issued, paid, overdue, void), school and date; totals at the top (outstanding, overdue).
- **Invoice detail / editor:** draft line items (edit only while draft), GST shown as CGST + SGST or IGST, totals in ₹ with Indian number formatting (₹1,25,000), then Issue, Send by email, Download PDF, Void (with a reason).
- **Record payment:** amount, date, method (bank transfer, UPI, cheque, card, other), reference; partial payments add up.
- **Billing summary:** MRR, ARR, revenue by month, outstanding, overdue, renewals in 30/60/90 days.

### Data requests (DPDP Act 2023)
A queue of schools' export and deletion requests with status; Start, Complete, Reject (reason). Exports offer a download link. Deletions show the 30-day grace period and need the `owner` role.

### Announcements
Create: audience (all schools, selected schools, by plan), type (in-app notification, portal banner), level (info / warning / maintenance), start and end time, message preview. A list with Edit / End.

### Platform health
Status of Hey Koala, AWS Bedrock, the job queue and storage; sync failures in 24 h by school; recent error counts. Read-only, auto-refreshing every 60 seconds.

### Team (owner)
Company staff list with role, status, 2FA status and last active; invite, change role, disable / enable, reset 2FA. You can't remove the last owner.

### Settings (owner)
Company legal name, address, GSTIN, state, SAC code, invoice prefix, payment terms, default trial days, support email/phone, consent text versions.

### Audit log
Every action by company staff: filters (person, school, action, date), and a CSV export.

## CHANGES TO THE SCHOOL PORTAL (`frontend/`, small)
- **Support banner:** when `GET /api/auth/me` includes `supportSession`, show a fixed banner "Raahi support is viewing this school (read-only) until 14:30", and disable write buttons (the backend also answers `403 SUPPORT_READ_ONLY`).
- **Account banners** from `profile.subscriptionStatus` / `trialEndsAt` in `GET /api/admin/structure`: "Trial ends in 5 days", "Payment overdue: contact Raahi".
- **Announcement banners** from `GET /api/admin/banners` (info / warning / maintenance, dismissible per session).
- **Plan limits:** hide or disable features listed as off in `profile.features`. Show friendly messages for `SEAT_LIMIT`, `FEATURE_NOT_IN_PLAN`, `VOICE_LIMIT_REACHED` and `SCHOOL_SUSPENDED`.

## MOCK MODE AND QUALITY
- Like the school portal, `company-admin/` has `VITE_USE_MOCK=true` with fictional data (about 12 schools in different states and plans, 4 plans, invoices in every status, 5 company staff in different roles), so you can build every screen before the backend is ready. `VITE_USE_MOCK=false` must work against the real backend unchanged.
- Responsive down to a tablet (1024 px); keyboard accessible; clear empty, loading and error states; confirmation dialogs for every destructive action; money always in ₹ with Indian formatting; dates in IST.
- When done: build both apps, run `company-admin` against the backend (`VITE_USE_MOCK=false`), and click through every screen as each company role. Add screenshots to `screenshots/company-admin/`.

## DELIVERABLES WHEN I SAY "BUILD"
1. A short plan: screens, components, and anything you'd change in this brief and why.
2. Build in this order: step 1 (school-portal clean-up) → app shell, hidden-panel setup and sign-in with 2FA → dashboard → schools (list, create, detail tabs, status actions) → plans → subscriptions and features → billing → support sessions → data requests, announcements, health → team, settings, audit → school-portal changes.
3. After each part: it builds, mock mode works, and a short note on anything the backend needs to change.
4. A list of every assumption made.

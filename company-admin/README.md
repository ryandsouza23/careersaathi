# Raahi Ops: company admin panel

This is the internal panel Raahi staff use to run the platform:
- schools and their first admins;
- plans, subscriptions and feature overrides;
- GST invoices and payments;
- read-only support sessions;
- data requests, announcements and platform health;
- the company team, settings and audit log.

It is a **separate app** from the school portal in `../frontend` and shares no code with it at runtime. It talks only to `/api/platform/*`. The contract it expects is [../docs/COMPANY_ADMIN_API.md](../docs/COMPANY_ADMIN_API.md).

## Run it

**With demo data (no backend):**

```bash
cd company-admin
npm ci
VITE_USE_MOCK=true npm run dev
```

Open http://localhost:5174.

**Against the backend:** copy `.env.example` to `.env.local` and set `VITE_DEV_PROXY_TARGET` to the API (default `http://localhost:5000`). Then:

```bash
npm run dev
```

Vite proxies only `/api/platform` to the API.

| Script | What it does |
|---|---|
| `npm run dev` | Dev server on port 5174 (fixed, so it never collides with the school portal on 5173) |
| `npm run build` | Typecheck, then a production build into `dist/` |
| `npm run preview` | Serve `dist/` on port 5174 |
| `npm run typecheck` | Typecheck only |

## Demo sign-in (mock mode only)

- **Password:** any password of 12 or more characters.
- **Code:** any 6-digit code. `000000` shows the wrong-code error; five wrong tries lock the account.
- **Recovery code:** any code in the form `abcd-1234` works for "Use a recovery code".

| Email | Role | Notes |
|---|---|---|
| `owner@raahi.example` | Owner | Everything, including team and settings |
| `admin@raahi.example` | Admin | Schools, plans, features, data requests, announcements, support |
| `finance@raahi.example` | Finance | Subscriptions, invoices, payments, billing summary |
| `support@raahi.example` | Support | Schools read-only, school staff, notes, support sessions, health |
| `viewer@raahi.example` | Viewer | Read-only. Shows the two-step enrolment (QR code and recovery codes) on first sign-in |

Open `/invite/demo-invite` to see the accept-invite flow.

Demo data lives in memory: about 12 schools, 5 plans, invoices in every status and 6 team members. Reloading the page resets it; only the session survives a reload.

## Deploying

- Serve `dist/` from **its own hostname**, not under the school portal's domain. For example, use an unlisted subdomain behind a VPN or an IP allow-list.
- The backend should also restrict `/api/platform` with `PLATFORM_ALLOWED_IPS`.
- Set `VITE_API_BASE_URL` at build time if the API is on another origin.
  - The session cookie is httpOnly and is sent with `credentials: 'include'`.
  - The API's CORS settings must allow this panel's origin (`PLATFORM_FRONTEND_URL`) with credentials, and no other origin.
- It is a single-page app: send unknown paths to `index.html`.
- Never put secrets in `VITE_*` variables. They end up in the JavaScript bundle.

## Keeping it hidden: checklist

- [x] `index.html` has `<meta name="robots" content="noindex, nofollow, noarchive">`, `referrer: no-referrer` and the neutral title "Raahi Ops".
- [x] `public/robots.txt` disallows everything.
- [x] A signed-out user gets 404 from every `/api/platform` route except sign-in and invites. The panel treats a 404 from `/auth/me` as signed out and never says that a panel exists.
- [x] The school portal (`../frontend`) has no link to, route to or mention of this panel. Check after each build:

  ```bash
  grep -rlE "company-admin|/api/platform" ../frontend/dist
  ```

  It should print nothing. A match for the bare word "platform" inside a bundled library, such as `navigator.platform`, is fine.
- [ ] At deploy time: own hostname, IP allow-list, no DNS entry in public docs, and the hostname kept out of sitemaps and the school portal's CSP `connect-src`.

## Layout

```
src/
  app/          App, router (lazy pages, RequireCap), auth provider, idle sign-out
  components/   ui/ (copied from the school portal), layout/ (shell, nav), shared/ (status badges, tiles, charts)
  hooks/        TanStack Query hooks; every key starts with 'p'
  lib/          ₹ and IST formatting, role permissions, Indian states and boards
  pages/        one folder or file per screen
  services/     api.ts (fetch + envelope), platform.ts (every endpoint), mock/ (in-browser server)
  types/        every API shape
```

Money is in paise everywhere, shown with Indian grouping (₹1,25,000; ₹3.2 L; ₹1.1 Cr). Dates come from the API in UTC and are shown in IST.

# Raahi — School Admin Portal

Raahi (formerly CareerSaathi) is a voice-first career guidance platform for Indian schools. This repo holds the
**School Admin Portal**: the staff side where schools bring in students, marks and documents once, and counsellors
and teachers use them.

## What's in this branch

| Folder | What | Owner |
|---|---|---|
| `frontend/` | React app: student portal + Raahi school admin portal | Frontend |
| `company-admin/` | Raahi Ops: the hidden company admin panel (schools, plans, billing, support). Separate app and domain. See [company-admin/README.md](company-admin/README.md) | Frontend |
| `backend/` | Node + Express API: student portal, school admin portal and Raahi Ops endpoints | Backend |
| `shared/types/` | TypeScript types for every API response | both |
| `docs/` | API contract and demo seed data | both |

The contract between them is **[docs/API_CONTRACT.md](docs/API_CONTRACT.md)** (section 7 is the admin portal) and
**[shared/types/](shared/types)**. Seed data: **[docs/seed-data.json](docs/seed-data.json)**. Running both on a Mac: [SETUP.md](SETUP.md).

## Run the frontend with demo data

```bash
cd frontend
npm ci
VITE_USE_MOCK=true npm run dev
```

Everything runs in the browser against fictional data (Nexus International School, code `123`). Sign in as
**Institution staff** with one of these emails and any 6-digit code (admins are asked for a second code too):

| Email | Role |
|---|---|
| `admin@nexus.example` | School admin (Meera Nair) |
| `teacher@nexus.example` | Teacher, Maths 10-A to 10-D (Kavita Rao) |
| `counsellor@nexus.example` | Counsellor (Farah Khan) |
| `support-view@nexus.example` | What a school admin sees while Raahi support is viewing the school (read-only banner, write buttons off) |

Students sign in with their ID, e.g. `1230024` (Aisha Sharma) or `1230085` (Ryan D'Souza), and any password.
Open `/invite/demo-invite` to see the accept-invite screen.

## Hosting for testing

Backend on Render (`render.yaml`), website on Vercel. Step by step: [docs/HOSTING.md](docs/HOSTING.md).

## Company admin panel (Raahi Ops)

Raahi staff manage schools, plans, subscriptions, invoices and support sessions in a separate app, `company-admin/`,
served on its own domain. The school portal never links to it. Its API is `/api/platform`; the contract the panel expects
is **[docs/COMPANY_ADMIN_API.md](docs/COMPANY_ADMIN_API.md)**.

## Rules

- Data comes in by **sync first, then import, then manual entry**, and every record shows where it came from
  (Synced / Imported / Entered manually).
- Student ID = institution code + student code, as strings (`"1230024"`).
- Guardian and student mobile numbers are always masked.
- The backend owns the API, database, sessions and permissions. The UI hides what a role can't do; the backend must enforce it.
- Never commit credentials. Only `.env.example` files with placeholders.

## Known follow-ups

- SheetJS is installed from npm as `xlsx@0.18.5`, which has known security advisories (prototype pollution, ReDoS) and
  only parses files the user picks in their own browser. Switch to the SheetJS CDN build (`https://cdn.sheetjs.com`) before production.
- Staff one-time codes, report card reading (OCR) and sync providers are mocked; the backend needs to implement them.

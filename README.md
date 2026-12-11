# Raahi — School Admin Portal

Raahi (formerly CareerSaathi) is a voice-first career guidance platform for Indian schools. This repo holds the
**School Admin Portal**: the staff side where schools bring in students, marks and documents once, and counsellors
and teachers use them.

## What's in this branch

| Folder | What | Owner |
|---|---|---|
| `frontend/` | React app: student portal + Raahi school admin portal | Frontend |
| `backend/` | Node + Express API (unchanged; admin endpoints still to build) | Backend |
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
| `team@raahi.example` | Raahi team / super admin (Dev Kapoor) |

Students sign in with their ID, e.g. `1230024` (Aisha Sharma) or `1230085` (Ryan D'Souza), and any password.
Open `/invite/demo-invite` to see the accept-invite screen.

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

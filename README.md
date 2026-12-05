# CareerSaathi

A voice-first AI career guidance platform for schools (ForgeX 2026).

| Folder | Owner | Status |
|---|---|---|
| `backend/` | Builder 1 — Node + Express + TypeScript, MongoDB Atlas, AWS Bedrock, Hey Koala Web Call API | to build |
| `frontend/` | Builder 2 — React + Vite + TypeScript, LiveKit client SDK | built; UI code is pushed after the design is final |
| `shared/types/` | both | TypeScript types for every API response and realtime event |
| `docs/` | both | API contract and demo seed data |

## For the backend

1. Read **[docs/API_CONTRACT.md](docs/API_CONTRACT.md)**. It lists the endpoints, response envelope, field names, permission rules, error codes, the LiveKit/Hey Koala call flow and the realtime events.
2. Use **[shared/types/](shared/types)** for the exact shapes (`api.ts`, `student.ts`, `session.ts`, `voice.ts`).
3. Seed MongoDB from **[docs/seed-data.json](docs/seed-data.json)**. It is fictional data: Nexus International School (code `123`), main demo student Aisha Sharma (`1230024`), staff `admin@nexus.example`.
4. Run the API on port `5000`. The frontend dev server proxies `/api`, `/ws` and `/socket.io` there.

Envelope for every response:

```json
{ "success": true, "message": "…", "data": {}, "error": null }
```

## Rules

- The backend owns the API, database, session state and permissions. The frontend only consumes the contract.
- Never commit credentials. Only `.env.example` files with placeholders go in the repo.

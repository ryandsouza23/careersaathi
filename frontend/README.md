# CareerSaathi — Frontend

Institution dashboard, student portal and live AI counselling screen for **CareerSaathi**, an
institution-backed, voice-first career guidance companion (ForgeX 2026).

React 19 · Vite · TypeScript · Tailwind CSS v4 · React Router · TanStack Query · React Hook Form + Zod ·
Recharts · LiveKit client SDK · WebSocket / Socket.IO · Lucide icons.

> The backend owns the API, database, session state and permissions. This app only consumes the
> shared contract below. It never fabricates transcript text, call status, identity verification or
> memory updates.

---

## 1. Setup

```bash
cd frontend
npm install
cp .env.example .env        # then edit values
npm run dev                 # http://localhost:5173
```

Other scripts:

```bash
npm run build      # type-check + production build to dist/
npm run preview    # serve the production build locally
npm run typecheck
```

### Developing before the backend is ready

```bash
VITE_USE_MOCK=true npm run dev
```

Mock mode serves fictional data **in the browser** using the same paths and envelope as the
contract, and replays a scripted event stream on the live screen. A yellow **MOCK MODE** banner is
always visible. Sign in as student `1230024` or staff `admin@nexus.example` (any password).
**Mock mode must be off (`VITE_USE_MOCK=false`) for the real demo.**

---

## 2. Environment variables

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend origin, e.g. `https://careersaathi-api.example.com`. Leave empty in dev to use the Vite proxy. |
| `VITE_DEV_PROXY_TARGET` | Dev only: where `/api`, `/ws`, `/socket.io` are proxied (default `http://localhost:5000`). |
| `VITE_REALTIME_TRANSPORT` | `websocket` (default, route `/ws/sessions/:sessionId`) or `socketio`. |
| `VITE_REALTIME_URL` | Optional explicit realtime origin. Defaults to the API origin. |
| `VITE_LIVEKIT_URL` | LiveKit server URL (`wss://…`), used only if the request-call response doesn't include one. |
| `VITE_USE_LIVEKIT_TRANSCRIPTION` | `true` to also show transcription segments LiveKit publishes (`lk.transcription`). Keep `false` if the backend already forwards transcripts. |
| `VITE_USE_MOCK` | Development only. See above. |

No secrets go in the frontend. Hey Koala keys, Bedrock credentials and MongoDB URLs stay on the backend.

---

## 3. Routes

| Route | Role | Page |
|---|---|---|
| `/login` | public | Sign in (student ID or staff email) |
| `/institution` | staff | Overview: metrics, recent sessions, activity, sessions/month |
| `/institution/students` | staff | Directory: search, class + profile filters, add student |
| `/institution/students/:studentId` | staff | Profile: academic records, interests, AI insights (labelled), pathways, history |
| `/institution/academic-records` | staff | Records per student + add record |
| `/institution/sessions` | staff | All sessions (metadata + sharing state) |
| `/institution/sessions/:sessionId` | staff | Session metadata + **shared** summary only |
| `/institution/calendar` | staff | Monthly calendar across students |
| `/institution/settings` | staff | Account, privacy notice, sign out |
| `/student` | student | Dashboard: welcome, interests, Request a Call, last session, next step, profile panel |
| `/student/profile` | student | Basic details, academic records, answers, saved memory (source-labelled) |
| `/student/interests` | student | 6-step questionnaire (save & resume, optional questions, review) |
| `/student/request-call` | student | Microphone guidance, request → join web call |
| `/live/:sessionId` | student | **Live counselling screen** (full-screen, projector-first) |
| `/student/journey` | student | Pathways explored, subjects, skills, next steps, open questions |
| `/student/sessions` | student | Calendar + list of sessions |
| `/student/sessions/:sessionId` | student | Summary + own transcript |
| `/student/settings` | student | Account, privacy, sign out |

### Role permissions (UI side — the backend must enforce the same)

- Staff can't open `/student/*` or `/live/*`, and students can't open `/institution/*`. Users are redirected to their own home.
- Institution pages never request transcripts. Session summaries are shown only if the backend returns
  them; a `403` / `SUMMARY_NOT_SHARED` is displayed as "Summary not shared".
- Every piece of profile information carries a source label: **Institution**, **Student said** or
  **AI suggestion**.

---

## 4. API integration

Client: `src/services/api.ts`. All requests use `credentials: 'include'` (session cookie). If
`/api/auth/login` returns a `token`, it is sent as `Authorization: Bearer …` and kept in memory +
`sessionStorage` (never `localStorage`). Any `401` clears the session and returns to login with a
"session ended" notice. TanStack Query de-duplicates concurrent requests and does not retry
`400/401/403/404`.

Response envelope (unwrapped automatically):

```json
{ "success": true, "message": "…", "data": {}, "error": null }
{ "success": false, "message": "…", "data": null, "error": { "code": "STUDENT_NOT_FOUND" } }
```

| Method | Path | Used by |
|---|---|---|
| POST | `/api/auth/login` body `{ identifier, password }` → `{ user, token? }` | Login |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/auth/me` → `user` | Session restore |
| GET | `/api/institution/dashboard` | Institution overview |
| GET | `/api/institution/students` | Directory, records page |
| GET | `/api/institution/sessions` | Sessions, calendar |
| GET | `/api/institution/students/:studentId` → `{ student, interests?, aiInsights?, careerPathwaysExplored? }` | Student details |
| POST | `/api/students` | Add student |
| GET/PUT | `/api/students/:studentId` | Student record |
| GET/PUT | `/api/students/:studentId/interests` | Questionnaire |
| GET/POST | `/api/students/:studentId/academic-records` | Records |
| POST | `/api/students/:studentId/request-call` body `{ channel: "web" }` | Request a Call |
| GET | `/api/voice/sessions/:sessionId` | Live screen status polling (fallback) |
| GET | `/api/students/:studentId/sessions` | History, calendar, dashboard |
| GET | `/api/sessions/:sessionId` | Session detail |
| GET | `/api/sessions/:sessionId/summary` | Summary pages, live screen |
| GET | `/api/sessions/:sessionId/transcript` | Student transcript, live backfill |
| GET | `/api/students/:studentId/memory` | My Profile |
| GET | `/api/students/:studentId/recommendations` | Journey, dashboard |
| GET | `/api/sessions/:sessionId/recommendations` | (service available) |

Field names the UI reads are defined in `src/types/*.ts`. The ones to agree with the backend:

- `user`: `id, name, role ('student' | 'institution_admin' | 'instructor' | …), institutionName, institutionCode, studentId`
- `Student`: `studentId ("1230024"), institutionCode ("123"), studentCode ("0024" string), name, class, section, preferredLanguage, profileStatus, profileCompletion, interests[], registeredMobile (masked)`
- `StudentInterests`: `preferredLanguage, hobbies[], favoriteSubjects[], difficultSubjects[], enjoyLearningAbout, extracurriculars, projects, competitions, skills, practiceExamples, curiousCareers[], wantToExplore, isUncertain, careerValues[], status, lastCompletedStep, updatedAt`
- `SessionMeta`: `sessionId, studentId, studentName, status ('pending'|'in_progress'|'completed'|'failed'…), startedAt, endedAt, duration (seconds), topics[], summaryShared`
- `SessionSummary`: `sessionSummary, topicsDiscussed[], studentInsights[], careerPathsExplored[], nextSteps[], openQuestions[], changesToProfile[]`
- `SessionTranscript`: `{ kind: 'live' | 'post_call', messages: [{ speaker, text, timestamp, providerEventId?, source }] }`
- `MemoryItem`: `type, text, source ('student_stated' | 'exploratory_inference' | 'institution'), confidence ('confirmed' | 'tentative')`

Lists may be returned as a bare array or wrapped (`{ items }`, `{ students }`, `{ sessions }`).

---

## 5. LiveKit / Hey Koala web call

1. Student presses **Request a Call** → `POST /api/students/:studentId/request-call`. The backend
   creates the Hey Koala web call with its secret key and returns
   `{ sessionId, token, room_name, agent_name, livekit_url? }`.
2. Student presses **Join call**. Inside that click, `VoiceCallProvider.join()`:
   - requests microphone access (clear message if denied or no device),
   - dynamically loads `livekit-client`, connects with `token` to `livekit_url` (or `VITE_LIVEKIT_URL`),
   - publishes the microphone, attaches the agent's audio track, calls `startAudio()` (shows a
     "Turn on sound" button if autoplay is blocked).
3. The provider lives above the router so the call survives navigation to `/live/:sessionId`.
4. Agent state (`listening` / `thinking` / `speaking`) comes from the agent participant's
   `lk.agent.state` attribute. The audio activity bars use LiveKit-reported audio levels.
5. **End call** disconnects the room. Reconnecting and unexpected disconnects are shown as such;
   the mic is released on unload.

The browser never sees a provider API key. Phone/PSTN calling is out of scope here and should stay a
separate backend flow.

---

## 6. Realtime events

`useLiveSession(sessionId)` (`src/hooks/useLiveSession.ts`) connects to
`ws(s)://<api>/ws/sessions/:sessionId` (or Socket.IO: emits `join_session { sessionId }` and accepts
events on any channel). Auth: session cookie; if a bearer token exists it is sent as `?token=` /
Socket.IO `auth.token`. Close code `4401`/`4403`/`1008` → "not authorised".

Event shape:

```json
{ "type": "transcript", "sessionId": "…", "timestamp": "ISO-8601", "eventId": "optional",
  "payload": { "speaker": "student", "text": "…", "source": "provider", "providerEventId": "optional", "final": true } }
```

| type | payload the UI reads | UI effect |
|---|---|---|
| `call_status` | `status`, `reason?`, `topic?`, `progress? {stage,index,total}`, `language?` | Status pill, LIVE badge, timer start/stop, topic + progress |
| `transcript` | `speaker`, `text`, `providerEventId?`, `final?` | Student turn (`final:false` = interim, shown italic) |
| `ai_response` | `speaker:"assistant"`, `text` | CareerSaathi turn |
| `identity_verified` | — | "Verified" in session panel |
| `profile_updated` | `text`, `field?`, `source?` | Profile updates panel |
| `memory_saved` | `text`, `type?`, `source?`, `confidence?` | Memory panel |
| `summary_generated` | — | "Summary ready" + link to summary |
| `error` | `message` | Inline alert |

`call_status.status` accepts: `initializing, connecting, connected, listening, thinking, speaking,
reconnecting, ended, failed` (also `completed`, `in_progress`, `ringing`, `responding` are mapped).

Reliability: events are de-duplicated (`eventId` → `providerEventId` → type+timestamp+text);
stored turns are back-filled from `GET /transcript` on load and after reconnect; when the socket is
down, `GET /api/voice/sessions/:id` is polled every 5 s. If the stored transcript has
`kind: "post_call"`, the screen labels it **Post-call transcript** rather than live.

---

## 7. Test results

Checked in mock mode with a Playwright script (desktop 1440×900 + iPhone 13), 27/27 passing, no
console errors:

- auth redirect, invalid credentials, staff login, role isolation, sign out
- dashboard metrics, directory search + pill filters, student details, add academic record
- institution blocked from unshared summary; shared summary hides private insights
- student dashboard, questionnaire edit → save → persisted on profile
- request call → join → LIVE → transcript/AI turns, topic, profile + memory events → end call →
  summary ready → summary + own transcript
- student blocked from another student's session
- no horizontal overflow on mobile pages; mobile drawer + bottom nav

`npm run build` passes (type-check + Vite build; LiveKit is split into its own on-demand chunk).

---

## 8. Known limitations

- **Not yet tested against the real backend or a real Hey Koala/LiveKit room.** Field names follow
  the contract above; re-check them once the backend endpoints are live.
- The Hey Koala Web Call guide wasn't available while building. If its join response uses
  different field names for the server URL, add them in `voiceService.resolveLivekitUrl`.
- There's no endpoint for a student to correct a saved memory directly, so the UI points them to their next call or
  the questionnaire.
- Summary sharing is shown (`summaryShared`), but there's no endpoint for students to change it yet.
- The waveform needs a live LiveKit connection in the same tab. In mock mode it is shown as inactive.

---

## 9. Merging with the backend

1. Put this folder at `/frontend` in the shared `careersaathi` repo (backend in `/backend`).
2. Start the backend on port 5000 (or set `VITE_DEV_PROXY_TARGET`) and run `npm run dev` with
   `VITE_USE_MOCK=false`.
3. Confirm with Builder 1:
   - login body is `{ identifier, password }` and returns `{ user }` (+ `token` if not cookie-based);
   - `user.studentId` is set for student accounts;
   - realtime route + transport (`/ws/sessions/:sessionId` vs Socket.IO);
   - request-call returns `livekit_url` (or set `VITE_LIVEKIT_URL`);
   - summary endpoint returns `403` with code `SUMMARY_NOT_SHARED` for unshared institution access;
   - transcript endpoint returns `403` for institution users.
4. For cookie auth across domains in production, the backend needs CORS with
   `credentials: true`, the frontend origin allowed, and `SameSite=None; Secure` cookies, or
   serve both behind one domain.
5. Deploy to Vercel with `VITE_API_BASE_URL` set and add an SPA rewrite (`/* → /index.html`).
   `vercel.json` is included.

## 8. Raahi School Admin Portal

The institution portal is branded **Raahi** and extended into a full school admin portal. It reuses the same
`AppShell`, `institutionNav` (now grouped), UI components, API layer and mock mode.

- **Routes:** see `src/app/router.tsx`. New pages live in `src/pages/admin/` (marks in `marks/`, integrations in `integrations/`).
- **Permissions:** `src/lib/permissions.ts` maps each role to capabilities; routes use `<RequireCap>`, the sidebar uses `navForRole`.
- **Data:** `src/services/adminService.ts` + `src/hooks/useAdmin.ts` (every query key starts with `'admin'`).
  Mock: `src/services/mock/adminData.ts` (deterministic generator) and `adminRoutes.ts`.
- **Text:** all new UI text is in `src/strings/en.ts`.
- **Excel:** `src/lib/sheet.ts` loads SheetJS only when a file is read or written.
- **Demo logins and the SheetJS caveat:** see the repo `README.md`.
- `VITE_ROUTER=memory` uses an in-memory router (for sandboxed previews that can't change the URL).

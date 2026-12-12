# CareerSaathi backend

Node + Express 5 + TypeScript API for CareerSaathi: MongoDB (Mongoose), JWT auth, the Hey Koala web-call voice agent,
AWS Bedrock reasoning (direct or through OpenRouter's Bedrock route), and a WebSocket stream of live session events.

- API reference: [docs/API.md](docs/API.md)
- Contract shared with the frontend: [../docs/API_CONTRACT.md](../docs/API_CONTRACT.md), types in [../shared/types](../shared/types)

## Setup

Requires Node 20+ and a MongoDB database (Atlas or local).

```bash
cd backend
npm install
cp .env.example .env        # then fill in the values (see below)
npm run seed                # fictional demo institution, students, sessions
npm run dev                 # http://localhost:5000, WebSocket on /ws/sessions/:sessionId
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run build` / `npm start` | Compile to `dist/` and run it |
| `npm run typecheck` | Type-check everything (src, scripts, tests) |
| `npm test` | Vitest suite against an in-memory MongoDB (see [Tests](#tests)) |
| `npm run check:bedrock` | Sends one tiny prompt and prints which provider/model actually answered |

To test real calls locally, Hey Koala must reach the webhooks: expose port 5000 with a tunnel (e.g. `ngrok http 5000`)
and set `PUBLIC_BACKEND_URL` to the HTTPS tunnel URL.

## Environment variables

All names are in [.env.example](.env.example); only placeholders are committed.

| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes | ≥ 32 random characters |
| `PORT` | | default `5000` |
| `FRONTEND_URL` | | comma-separated allowed origins (CORS + WebSocket), default `http://localhost:5173` |
| `PUBLIC_BACKEND_URL` | for calls | public HTTPS origin used in the webhook URLs given to Hey Koala |
| `COOKIE_SAMESITE` / `COOKIE_SECURE` | | `lax` behind the Vite proxy; `none` + HTTPS when frontend and API are on different sites |
| `TRUST_PROXY` | | `true` behind a load balancer |
| `VOICE_PROVIDER` | | `heykoala` (default) or `mock` (local only, refused in production) |
| `HEYKOALA_API_KEY` | for calls | sent as `X-API-Key`; never leaves the server |
| `HEYKOALA_BASE_URL` | for calls | exact base URL from the Hey Koala guide/event credentials; the code calls `{base}/webCall` |
| `HEYKOALA_WEBHOOK_SECRET` | prod | random secret appended as `?key=` to both webhook URLs |
| `HEYKOALA_LIVEKIT_URL` | for calls | LiveKit server URL for the browser; the guide's webCall response does not document one |
| `HEYKOALA_LLM_PROVIDER` / `HEYKOALA_LLM_MODEL` / `HEYKOALA_LLM_TEMPERATURE` | see below | `llm_config` for the live agent |
| `HEYKOALA_NOISE_CANCELLATION[_PROVIDER/_LEVEL]` | | optional fields documented in the guide |
| `HEYKOALA_MAX_CALL_DURATION` / `HEYKOALA_MAX_SILENCE_SECONDS` | | default 480 / 60 |
| `SESSION_START_WINDOW_MINUTES` | | how long after request-call the agent may join (15) |
| `AI_PROVIDER` | | `openrouter` (default), `bedrock`, or `mock` (local only) |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | if openrouter | event key and a model OpenRouter serves via Bedrock |
| `OPENROUTER_PROVIDER` | | upstream to pin, default `amazon-bedrock` (fallbacks disabled) |
| `AWS_REGION` / `BEDROCK_MODEL_ID` (+ AWS credentials) | if bedrock | direct Bedrock Converse API |
| `DEMO_STUDENT_MOBILE` | seed | team-controlled number for Aisha; others get fictional placeholders |
| `SEED_DEMO_PASSWORD` | seed | password for all demo accounts (else generated and printed once) |

The server refuses to start in production with a mock provider, without `HEYKOALA_WEBHOOK_SECRET`, or without an
HTTPS `PUBLIC_BACKEND_URL`.

## Demo data

`npm run seed` loads [../docs/seed-data.json](../docs/seed-data.json) (fictional) and replaces any earlier data for
institution code `123`:

| Sign in with | Role |
|---|---|
| `admin@nexus.example` | school admin (Meera Nair); email code + second code |
| `teacher@nexus.example` | teacher, Maths 10-A to 10-D (Kavita Rao) |
| `counsellor@nexus.example` | counsellor (Farah Khan) |
| `instructor@nexus.example` | CareerSaathi-era instructor limited to classes 11–12 (Ravi Iyer) |
| `1230024` | student Aisha Sharma (class 10-A) |
| `1230031` | student Rahul Menon |
| `1230085` | student Ryan D'Souza (class 10-B) |

The seed also builds the Raahi demo school: about 150 students in grades 8–12, 14 subjects, 5 exams with
marks, consent, assessments, documents and a connected demo school system with 13 sync conflicts. Staff can sign in with a password or with email codes; in development
`RAAHI_DEMO_OTP` (e.g. `123456`) works as the code. The invite link `/invite/demo-invite` is pre-made.

Raahi Ops (the company admin panel, `../company-admin`): `ops@raahi.example` (owner), `ops-admin@raahi.example`,
`ops-finance@raahi.example`, `ops-support@raahi.example`, `ops-viewer@raahi.example`. Each sets up an
authenticator app on first sign-in; in development `RAAHI_DEMO_OTP` also works as the code. The first real owner
is created with `npm run platform:create-owner -- --email … --name …`.

All use `SEED_DEMO_PASSWORD`. Four past sessions exist (`CS-0001`…`CS-0004`); `CS-0002` is not shared with the school.
New sessions continue from `CS-0005`.

## Architecture

```
src/
  config/       environment (zod-validated), database, bedrock, heykoala
  models/       Institution, User, Student, AcademicRecord, StudentInterest, CounsellingSession,
                ConversationMessage, SessionSummary, StudentMemory, CareerRecommendation, ProviderEvent
  routes/ → controllers/ → services/      thin HTTP layer, business logic in services
  agents/       careerSaathiPrompt, safetyRules, careerKnowledge, studentContextBuilder,
                profileExtractor (post-call schema + prompt), counsellingEngine
  middleware/   authenticate, authorize (ownership + institution scoping), validateRequest, rateLimits, errorHandler
  sockets/      sessionSocket (WebSocket hub)
  validators/   zod request schemas
scripts/        seedDemoData, checkBedrock
tests/          vitest + supertest + mongodb-memory-server
```

### Call flow

1. `POST /api/students/:id/request-call` (student only): creates `CS-xxxx`, then calls
   `POST {HEYKOALA_BASE_URL}/webCall` with `X-API-Key`, `participant_name`, `participant_identity`,
   `webhook_url = {PUBLIC_BACKEND_URL}/api/voice/config?key=…` and `metadata: { studentId, sessionId }`. It stores
   `room_name`/`agent_name` and returns `{ sessionId, token, room_name, agent_name, livekit_url }`.
2. The browser joins the LiveKit room with `token`.
3. When the agent joins, Hey Koala calls `POST /api/voice/config`. The backend checks the key, session, student,
   room and start window, builds a **source-labelled** context (institution facts, student-stated answers, AI
   hypotheses, unverified items, previous summaries, explored pathways, open questions) and replies with
   `system_prompt`, `first_message`, `llm_config`, limits and `call_event_webhook`. Database reads only, no model
   call, so it answers well within 10 s. Emits `identity_verified` and `call_status: connected`.
4. Call events arrive on `POST /api/voice/events`: transcript turns are stored (de-duplicated) and broadcast; the
   end event stores duration/end time.
5. After the call (end event, or the student's `POST /api/sessions/:id/end`), the post-call pipeline sends the stored
   transcript to the reasoning engine. Output is validated with zod, cleaned of fee/salary/cut-off figures, and saved
   as the summary, memory updates (AI inferences stay `exploratory_inference`; changed minds supersede old items) and
   career recommendations. Emits `memory_saved`, `profile_updated`, `summary_generated`, `call_status: summary_ready`.
   With no transcript it records `skipped_no_transcript` and does **not** invent a summary.

### Which model does what

| Path | Model |
|---|---|
| Live voice replies | Hey Koala's `llm_config` (`inference` / `openai/gpt-5.4-mini` by default; the guide offers no Bedrock model). |
| Live career questions during the call | **AWS Bedrock**, through the agent's `career_insight` tool: Hey Koala calls `POST /api/voice/tools/:sessionId/career-insight`, which answers with the reasoning engine below in under 12 s. |
| Post-call summary, memory, recommendations | `AI_PROVIDER`: OpenRouter pinned to `amazon-bedrock` with `allow_fallbacks: false`, or Bedrock Converse directly. `npm run check:bedrock` prints the upstream that actually served the request. |

`GET /api/health` shows both (`liveVoiceModel`, `reasoningEngine`), and each summary records `generatedBy`.

### Security

- Passwords hashed with bcrypt (12 rounds); constant-time handling of unknown accounts; lockout after 5 failures;
  per-IP login and per-student call rate limits.
- JWT in an httpOnly cookie or Bearer header; logout revokes every token (`tokenVersion`).
- Every protected route checks role, ownership and institution on the server. Students only reach their own data;
  staff only their institution (instructors only their classes); transcripts are student-only; staff see summaries,
  recommendations and memory only from sessions the student shared, never AI hypotheses or private reflections.
- Webhooks need the shared secret (constant-time compare) **and** matching session/student/room metadata.
- Mobile numbers are only returned masked and never placed in prompts. Secrets are redacted from logs, including
  `?key=` and `?token=` in URLs. Helmet, strict CORS, 256 KB body limit.

## Known provider limitations

Read these before the demo:

1. **No signed webhooks documented.** The guide documents no signature, so authenticity rests on the `?key=`
   secret in the URLs we register, plus metadata checks. If Hey Koala offers signing, add it in
   `services/heykoalaService.ts → verifyWebhookKey`.
2. **Call-event payload not fully specified.** The guide mentions call completion and duration only. The handler
   accepts common field names and stores every raw delivery in the `providerevents` collection. Check one real
   delivery there and tighten `normaliseCallEvent` if the field names differ.
3. **Live transcripts may not be pushed to the backend.** The guide does not document per-turn transcript webhooks.
   If none arrive, the frontend can relay LiveKit transcription segments to `POST /api/sessions/:id/transcript-segments`
   (they still originate from the provider's agent; the browser only forwards them). With neither, the live screen
   shows status only and no summary is generated.
4. **Provider call ID, recording and LiveKit URL.** `webCall` documents only `token`, `room_name` and `agent_name`.
   The guide says `room_name` can be used to fetch the recording later, but that endpoint is not in the guide. The
   LiveKit server URL is not in the response either, so it must be configured (`HEYKOALA_LIVEKIT_URL`).
5. **LLM identifiers.** The provider/model names Hey Koala accepts for a Bedrock-backed route must come from the
   event setup. Until they are confirmed and set, the live agent is **not** on Bedrock (Bedrock still powers post-call
   analysis).
6. **Base URL** must come from the guide or credentials (`HEYKOALA_BASE_URL`); it is not hard-coded.
7. **Phone calls / DTMF** are not documented, so they are not implemented. Web calls only.
8. **Identity verification** means the call was requested by the signed-in student and the provider's metadata and
   room match. There is no voice or phone verification.
9. **`tools`** (agent function calls) are documented as a field, but not their format, so they are not used. The
   agent gets its context once, at join.

## Tests

```bash
npm test
```

Vitest + supertest against a real MongoDB started by `mongodb-memory-server`, which downloads a `mongod` binary on
first run. Where that download is blocked, point it at a local binary: `MONGOMS_SYSTEM_BINARY=/path/to/mongod npm test`.
Hey Koala is stubbed at `fetch` level and the reasoning engine runs in mock mode with canned output, so no
credentials are needed.

Coverage: login, logout, lockout and token revocation; every permission rule in the contract (cross-student,
cross-institution, instructor class scoping, staff summary/transcript privacy); student creation (leading zeros,
duplicates, one-time password); questionnaire persistence and aliases; academic record CRUD; dashboard; the exact
`webCall` request; agent-config webhook validation and context; transcript de-duplication; call end → summary, memory
and recommendations; no-transcript handling; post-call transcripts; provider failure; LiveKit segment relay; memory
corrections; WebSocket auth and close codes; event normalisation and output scrubbing.

## Hey Koala integration (organiser guide)

- `POST https://worker.heykoala.ai/webCall` with `X-API-Key`, `participant_name`, `participant_identity`,
  `webhook_url`, `metadata` and the three noise-cancellation fields (`true` / `krisp_viva` / `75`).
- The agent-config webhook returns `model_type: "standard"`, `system_prompt`, `first_message`,
  `uninterruptible_greeting`, `stt_config` (Sarvam `saaras:v3`, `en-IN`, or `unknown` for non-English students),
  `llm_config`, `tts_config` (Sarvam `bulbul:v3`), the guide's default `vad_config`, `tools` (`career_insight`)
  and `call_event_webhook` with `room_started`, `room_finished`, `participant_joined`, `participant_left`.
  Refusals are `{"allow": false}`.
- The browser joins with `@heykoalaai/client`, which needs only the token. Its `transcript` events are relayed to
  `POST /api/sessions/:id/transcript-segments`, because the call events carry no transcript.

### Phone calls
- **Inbound:** `npm run phone:inbound` registers the event number with `webhook_url` = our config webhook. A caller
  is matched to exactly one student by registered mobile; unknown numbers get `{"allow": false}`.
- **Dial-in from the website:** `POST /api/students/:id/request-call` with `{ "channel": "phone" }` shows the event
  number and a one-time code the caller says or types.
- **Outbound follow-up calls:** with `FOLLOWUP_AUTO_CALL=true` a scheduler (every minute) rings the student's
  registered mobile at their booked follow-up time via Hey Koala `POST /call` (`phone_numbers`, `from_number`,
  `sip_trunk_id`, `webhook_url`, noise-cancellation fields, `recording_disclosure`). `/call` has no `metadata`, so
  the session travels as `?session=CS-…` on the webhook URLs. The agent opens with "…calling for the follow-up chat
  you booked. Am I speaking with <name>?", then asks for the **last four digits of the student ID** (their login ID)
  and checks them with the `verify_student` tool (`POST /api/voice/tools/:sessionId/verify-student`, body
  `{ digits }`, `PHONE_CODE_MAX_TRIES` tries). The agent's prompt holds no student details until that succeeds; the
  details arrive in the tool result. If nobody verifies, nothing said on the call is kept and no summary is made
  (`endReason: identity_not_verified`). Unanswered calls
  are retried `FOLLOWUP_AUTO_CALL_RETRIES` times, `FOLLOWUP_AUTO_CALL_RETRY_MINUTES` apart, then marked `missed`.
  Placeholder or non-Indian numbers are never rung. `npm run call:now -- <studentId>` rings a student immediately
  (testing and demo).
- **Transcripts:** phone calls have no browser, so after `room_finished` the backend asks Hey Koala for the signed
  transcript/recording URLs (`HEYKOALA_ARTIFACTS_PATH`, retried up to 3 times while the file uploads), stores the
  transcript as `post_call`, then runs the summary. `GET /api/sessions/:id/recording` (student only) returns a fresh,
  short-lived recording link.

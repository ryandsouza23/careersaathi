# CareerSaathi API reference

Base path `/api`. JSON in and out. Every response uses the envelope:

```json
{ "success": true,  "message": "Student retrieved successfully", "data": { }, "error": null }
{ "success": false, "message": "Student not found.", "data": null, "error": { "code": "STUDENT_NOT_FOUND" } }
```

`message` is short, human-readable and safe to show. Validation errors carry `error.details: [{ path, message }]`.
The one exception is `POST /api/voice/config`, which returns the raw agent configuration Hey Koala reads.

**Auth.** `POST /api/auth/login` sets an httpOnly cookie (`cs_session`) **and** returns `token`. Send either the cookie
(`credentials: 'include'`) or `Authorization: Bearer <token>`. Tokens last `JWT_EXPIRES_IN_HOURS` (8 h) and are revoked by logout.

**Roles.** `student`, `institution_admin`, `instructor` (optionally limited to `assignedClasses`).

**IDs.** `studentId` = institution code + student code, always a string (`"1230024"`). `sessionId` = `"CS-0005"`.

Contents: [Auth](#auth) · [Institution](#institution) · [Students](#students) · [Questionnaire](#questionnaire) ·
[Academic records](#academic-records) · [Voice](#voice) · [Sessions](#sessions) · [Memory](#memory) ·
[Career](#career) · [Realtime](#realtime-websocket) · [Errors](#error-codes)

---

## Auth

### `POST /api/auth/login`
Rate limited (20 / 15 min per IP); an account locks for 15 min after 5 wrong passwords.

```json
// request
{ "identifier": "1230024", "password": "••••••••" }
// 200 data
{
  "user": { "id": "665f…", "name": "Aisha Sharma", "role": "student", "institutionId": "665e…",
            "institutionName": "Nexus International School", "institutionCode": "123", "studentId": "1230024" },
  "token": "eyJhbGciOi…"
}
```
Errors: `401 INVALID_CREDENTIALS`, `429 ACCOUNT_LOCKED`, `429 RATE_LIMITED`, `400 VALIDATION_ERROR`.

### `POST /api/auth/logout`
Revokes every token issued to the user and clears the cookie. `data: null`.

### `GET /api/auth/me`
`data` = the `user` object above. `401 UNAUTHORIZED` if the session is missing, expired or revoked.

---

## Institution
Staff only (`institution_admin`, `instructor`); students get `403 FORBIDDEN`. Everything is scoped to the caller's
institution (and an instructor's classes).

### `GET /api/institution/dashboard`
```json
{
  "totals": { "students": 6, "profilesCompleted": 3, "sessions": 4, "needsFollowUp": 2 },
  "recentActivity": [
    { "id": "session-CS-0002", "type": "session_completed", "studentId": "1230024", "studentName": "Aisha Sharma",
      "description": "Aisha Sharma completed a counselling session", "timestamp": "2026-11-28T10:47:05.000Z" }
  ],
  "recentSessions": [ /* SessionMeta, newest first, max 5 */ ],
  "sessionsByMonth": [ { "month": "2026-07", "count": 0 }, …, { "month": "2026-12", "count": 0 } ]
}
```
Activity types: `session_completed`, `student_created`, `profile_completed`, `record_added`.

### `GET /api/institution/students`
Query (optional): `search` (name or ID), `class`, `profileStatus`, `needsFollowUp=true|false`. `data` = `Student[]`.

### `GET /api/institution/sessions`
Query (optional): `status`, `studentId`, `from`, `to` (dates), `limit` (≤ 500, default 200). `data` = `SessionMeta[]`.

### `GET /api/institution/students/:studentId`
```json
{
  "student": { /* Student */ },
  "interests": { /* StudentInterests */ },
  "aiInsights": [ /* MemoryItem: only from sessions the student shared, never AI hypotheses */ ],
  "careerPathwaysExplored": [ "Medicine", "Scientific illustration" ]  // from shared summaries only
}
```

---

## Students

`Student` (as returned everywhere):
```json
{
  "_id": "665f…", "studentId": "1230024", "institutionId": "665e…", "institutionCode": "123", "studentCode": "0024",
  "institutionName": "Nexus International School", "name": "Aisha Sharma", "class": "10", "section": "A",
  "registeredMobile": "+91 ••••• ••024", "preferredLanguage": "English",
  "profileStatus": "completed", "profileCompletion": 100,
  "interests": ["Biology", "Music", "Painting", "Cricket"], "favoriteSubjects": ["Biology", "English"],
  "extracurriculars": ["School choir", "inter-house cricket team"],
  "needsFollowUp": false, "sessionCount": 2, "lastSessionAt": "2026-11-28T10:30:00.000Z", "createdAt": "…"
}
```
The mobile number is always masked.

| Method & path | Who | Notes |
|---|---|---|
| `GET /api/students` | staff | Same as `/api/institution/students` (same query params). |
| `POST /api/students` | admin | Creates the student **and** their login. |
| `GET /api/students/:studentId` | owner student, staff | |
| `PUT /api/students/:studentId` | admin: all fields · instructor: `needsFollowUp` · student: `preferredLanguage` | Other fields → `403`. |

`POST /api/students`
```json
// request
{ "name": "Kiran Rao", "class": "9", "section": "C", "studentCode": "0099",
  "registeredMobile": "+91 98765 43210", "preferredLanguage": "Kannada", "password": "optional, min 8" }
// 201 data
{ "student": { "studentId": "1230099", "studentCode": "0099", … }, "temporaryPassword": "h7Kq2mPw9xZa" }
```
`temporaryPassword` is only present when no `password` was sent, and only in this response.
Errors: `409 DUPLICATE_STUDENT`, `400 VALIDATION_ERROR` (`studentCode` must be digits).

`PUT /api/students/:studentId` body: any of `name, class, section, registeredMobile, preferredLanguage, needsFollowUp`.

---

## Questionnaire

### `GET /api/students/:studentId/interests`
Owner student, admin, instructor (unless the institution turned that off). Returns an empty questionnaire with
`status: "not_started"` if nothing has been saved.

### `PUT /api/students/:studentId/interests`
**Student only.** Partial update: only fields present change, so each step can save on its own.
```json
{
  "preferredLanguage": "English",
  "hobbies": ["Biology", "Music"], "interests": ["Biology"], "favoriteSubjects": ["Biology"], "difficultSubjects": ["Mathematics"],
  "enjoyLearningAbout": "…", "extracurriculars": "…", "projects": "…", "competitions": "…", "skills": "…", "practiceExamples": "…",
  "curiousCareers": ["Doctor"], "wantToExplore": "…", "isUncertain": true, "careerValues": ["Helping people"],
  "preferredLearningStyle": "…", "constraintsSharedByStudent": "…",
  "status": "in_progress | completed", "lastCompletedStep": 3
}
```
Aliases accepted: `dislikedSubjects`→`difficultSubjects`, `extracurricularActivities`→`extracurriculars`,
`strengths`→`skills`, `careerPreferences`→`curiousCareers`, `aspirations`→`wantToExplore`.
`status` defaults to `in_progress`; it also sets the student's `profileStatus`. Returns the saved questionnaire.

---

## Academic records

`AcademicRecord`: `{ id, _id, studentId, subject, assessmentName, marks, maxMarks, grade, date: "YYYY-MM-DD", source, uploadedBy, notes }`

| Method & path | Who |
|---|---|
| `GET /api/students/:studentId/academic-records` | owner student, staff |
| `POST /api/students/:studentId/academic-records` | staff |
| `PUT /api/academic-records/:recordId` | staff (partial update) |
| `DELETE /api/academic-records/:recordId` | staff |

```json
// POST request
{ "subject": "Biology", "assessmentName": "Mid-term 2026", "marks": 88, "maxMarks": 100,
  "date": "2026-09-20", "source": "Mid-term report card", "notes": "optional" }
```
Marks or a grade is required; marks cannot exceed `maxMarks`. Errors: `404 RECORD_NOT_FOUND`.

---

## Voice

### `POST /api/students/:studentId/request-call`
**The student only, for themselves.** Rate limited to 5 per 10 min. Body `{ "channel": "web" }`.
Creates the session and the Hey Koala web call.
```json
// 201 data
{ "sessionId": "CS-0005", "token": "<LiveKit participant token>", "room_name": "webcall-heykoala-…",
  "agent_name": "…", "livekit_url": "wss://…" }
```
In mock mode the data also has `"mock": true` and a `notice`; nobody joins that room.
Errors: `409 CALL_IN_PROGRESS` (`error.details.sessionId` = the active session), `502 VOICE_PROVIDER_ERROR`,
`503 VOICE_NOT_CONFIGURED`, `429 RATE_LIMITED`.

### `GET /api/voice/sessions/:sessionId`
Polling fallback for the live screen. `data` = `SessionMeta` plus
`{ callStatus, room_name, pipelineStatus, liveVoiceModel }`.
`pipelineStatus`: `not_started | running | completed | failed | skipped_no_transcript`.

### `POST /api/voice/config?key=<HEYKOALA_WEBHOOK_SECRET>` (Hey Koala → backend)
The agent-configuration webhook. Hey Koala sends:
```json
{ "room_name": "webcall-heykoala-example", "phone_number": "unknown",
  "metadata": { "studentId": "1230024", "sessionId": "CS-0005" } }
```
Checks: valid key; the session exists, belongs to `metadata.studentId`, matches `room_name`, is waiting for an agent and
was requested within `SESSION_START_WINDOW_MINUTES`. Responds (raw JSON, no envelope) in well under 10 s:
```json
{
  "system_prompt": "You are CareerSaathi… WHAT YOU KNOW ABOUT THIS STUDENT … [Institution] Biology: 88/100 …",
  "first_message": "Hello Aisha, welcome back to CareerSaathi! …",
  "llm_config": { "provider": "<HEYKOALA_LLM_PROVIDER>", "config": { "model": "<HEYKOALA_LLM_MODEL>", "temperature": 0.3 } },
  "thinking_sound": true, "background_sound": false,
  "max_call_duration": 480, "max_silence_seconds": 60,
  "call_event_webhook": { "webhook_url": "https://<PUBLIC_BACKEND_URL>/api/voice/events?key=…" },
  "metadata": { "sessionId": "CS-0005", "studentId": "1230024" }
}
```
`llm_config` is omitted when not configured; `stt_config`/`tts_config` are omitted so the provider defaults apply.
`inactivity_timeout`/`inactivity_message` are included when `HEYKOALA_INACTIVITY_TIMEOUT` is set below the max silence.

Refusals use the guide's documented reply, HTTP 200 `{ "allow": false, "reason": "<code>" }`, with `reason` one of
`INVALID_METADATA`, `METADATA_MISMATCH`, `SESSION_NOT_FOUND`, `SESSION_NOT_ACTIVE`, `SESSION_EXPIRED`, `STUDENT_NOT_FOUND`.
A wrong webhook key still gets `401 INVALID_WEBHOOK_KEY`.

### `POST /api/voice/events?key=<HEYKOALA_WEBHOOK_SECRET>` (Hey Koala → backend)
The call-event webhook. The guide only says it carries call updates such as completion and duration, so the handler
accepts common spellings and stores every raw delivery (`providerevents` collection, 30 days):

| Recognised | From |
|---|---|
| event type | `event`, `event_type`, `type`, `status`, `call_status` (top level or under `data`) |
| session | `metadata.sessionId`, else `room_name`, else `call_id` |
| duration (s) | `duration`, `duration_seconds`, `call_duration` |
| times | `started_at`/`start_time`, `ended_at`/`end_time` |
| recording | `recording_url` (stored only if present) |
| transcript | `transcript` / `messages` (array of `{ role|speaker, content|text, id?, timestamp? }` or `"User: …\nAgent: …"`), or a single turn `{ role, text, event_id, final }` |

Types containing *end/complete/hangup/disconnect* end the call; *fail/error* fail it; *transcript/message* add turns;
*start/connect/join* start it; *listening/thinking/speaking* update the agent state. A payload with only a duration
counts as the end. Unrecognised events are stored and acknowledged, nothing else.
`data`: `{ "sessionId": "CS-0005", "kind": "ended" }`.

---

## Sessions

`SessionMeta`:
```json
{ "_id": "…", "sessionId": "CS-0002", "studentId": "1230024", "studentName": "Aisha Sharma", "studentClass": "10",
  "institutionId": "…", "status": "completed", "channel": "web",
  "startedAt": "2026-11-28T10:30:00.000Z", "endedAt": "2026-11-28T10:47:05.000Z", "duration": 1025,
  "topics": ["Biotechnology", "Music"], "summaryAvailable": true, "summaryShared": false, "transcriptAvailable": true,
  "identityVerified": true, "createdAt": "…" }
```
`status`: `pending | initiated | in_progress | completed | failed | cancelled`.

| Method & path | Who | Notes |
|---|---|---|
| `GET /api/students/:studentId/sessions` | owner student, staff | Newest first. |
| `GET /api/sessions/:sessionId` | owner student, staff | |
| `GET /api/sessions/:sessionId/summary` | owner student; staff if shared, or a class teacher with an approved share | See below. |
| `GET /api/sessions/:sessionId/transcript` | owner student; a class teacher with an approved share covering the transcript | Other staff → `403 TRANSCRIPT_PRIVATE`. |
| `PUT /api/sessions/:sessionId/share` | owner student | **Addition.** `{ "shared": true }` shares the summary with the institution. |
| `POST /api/sessions/:sessionId/end` | owner student | **Addition.** Call when the student presses End call. Idempotent. |
| `POST /api/sessions/:sessionId/transcript-segments` | owner student | **Addition.** Relay LiveKit transcription segments (see below). |
| `POST /api/sessions/:sessionId/summary/regenerate` | owner student | **Addition.** Re-runs the post-call analysis (e.g. after an AI outage). |

Summary (`SessionSummary`):
```json
{ "sessionId": "CS-0002", "date": "…", "duration": 1025,
  "sessionSummary": "…", "topicsDiscussed": [], "studentInsights": [], "careerPathsExplored": [],
  "nextSteps": [], "openQuestions": [], "changesToProfile": [],
  "generatedAt": "…", "generatedBy": { "provider": "openrouter (Amazon Bedrock)", "model": "…" }, "visibility": "full" }
```
Staff get `visibility: "shared"` with `studentInsights: []` and `changesToProfile: []`, or `403 SUMMARY_NOT_SHARED`.
Not generated yet → `404 SUMMARY_NOT_READY`.

Transcript: `{ "sessionId", "kind": "live" | "post_call", "messages": [{ id, speaker, text, timestamp, providerEventId?, source }] }`.
`source` is `heykoala_webhook`, `livekit_transcription` or `seed`.

`POST …/transcript-segments`, while the call runs and up to 10 min after:
```json
{ "segments": [ { "id": "<LiveKit segment id>", "speaker": "student" | "assistant", "text": "…", "final": true,
                  "timestamp": "ISO-8601 (optional)" } ] }
```
Up to 50 per request. Only `final: true` segments are stored (de-duplicated by `id`); interim ones are just broadcast.
`data: { "stored": 1 }`.

---

## Record sharing with class teachers (addition)

A **class teacher** is an `instructor` whose `assignedClasses` explicitly includes the student's class
(an instructor with no assigned classes is not a class teacher). Admins cannot request records.
Nothing is visible to a teacher until the student approves a request or shares directly; the student can stop sharing at any time.
Shared summaries are returned with `visibility: "shared"` (private reflections removed). Notifications (SMS / email) are not sent yet.

`RecordShare`:
```json
{ "id": "…", "sessionId": "CS-0002", "studentId": "1230024", "studentName": "Aisha Sharma", "studentClass": "10",
  "teacherId": "…", "teacherName": "Kavita Rao", "summary": true, "transcript": false,
  "origin": "teacher_request" | "student_share", "reason": "optional, ≤300 chars",
  "status": "pending" | "approved" | "declined" | "revoked" | "cancelled",
  "createdAt": "…", "respondedAt": "…" }
```

| Method & path | Who | Notes |
|---|---|---|
| `GET /api/sessions/:sessionId/access` | owner student (all), class teacher (own) | Admins get `[]`. |
| `POST /api/sessions/:sessionId/access-requests` | class teacher | `{ "summary": bool, "transcript": bool, "reason"?: string }` → `201` pending. `409 REQUEST_PENDING`, `409 ALREADY_SHARED`, `409 SESSION_NOT_COMPLETED`. |
| `POST /api/sessions/:sessionId/shares` | owner student | `{ "teacherId", "summary", "transcript" }` → `201` approved. `teacherId` must be one of the class teachers. |
| `PUT /api/record-shares/:shareId/respond` | owner student | `{ "approve": bool }`. `409 REQUEST_NOT_PENDING`. |
| `DELETE /api/record-shares/:shareId` | owner student; requesting teacher | Student: approved → `revoked`, pending → `declined`. Teacher: own pending → `cancelled`. `409 SHARE_NOT_ACTIVE`. |
| `GET /api/students/:studentId/teachers` | owner student, staff | `[{ id, name }]` class teachers. |
| `GET /api/students/:studentId/access-requests` | owner student | Pending teacher requests, newest first. |
| `GET /api/institution/record-shares` | instructor | Everything the teacher has requested or been sent (admins get `[]`). |

---

## Memory

### `GET /api/students/:studentId/memory`
```json
{ "studentId": "1230024", "updatedAt": "…",
  "items": [ { "id": "m2", "type": "insight", "text": "May enjoy work that combines scientific and creative skills",
               "source": "exploratory_inference", "confidence": "tentative", "verifiedByStudent": false,
               "status": "active", "sessionId": "CS-0001", "createdAt": "…" } ] }
```
`type`: `interest | goal | open_question | insight | change | strength | preference`.
`source`: `student_stated | exploratory_inference | institution`. The student may add `?includeInactive=true` to see
superseded or rejected items. Staff only get student-stated items from shared sessions.

### `PATCH /api/students/:studentId/memory/:itemId` (addition, student only)
`{ "action": "confirm" }` · `{ "action": "reject" }` · `{ "action": "edit", "text": "…" }`.
Confirm makes it student-stated and confirmed; reject hides it; edit supersedes it with the corrected text.
Returns the resulting item. `404 MEMORY_ITEM_NOT_FOUND`.

---

## Career

### `GET /api/students/:studentId/recommendations`
Every pathway explored so far (latest discussion of a title wins), plus lists from the most recent session.
```json
{ "studentId": "1230024",
  "pathways": [ { "title": "Biotechnology", "description": "…", "rationale": "…", "relevantSubjects": [], "educationRoutes": [],
                  "requirements": [], "skills": [], "nextSteps": [], "sources": [{ "label": "…" }],
                  "needsVerification": true, "status": "exploring", "sessionId": "CS-0002" } ],
  "nextSteps": [], "skillsToDevelop": [], "openQuestions": [], "interestsExplored": [], "subjectsDiscussed": [],
  "generatedAt": "…" }
```
Staff only see pathways from shared sessions.

### `GET /api/sessions/:sessionId/recommendations`
The same shape for one session (plus `officialSources`). Staff need the summary to be shared.

---

## Realtime (WebSocket)

`ws(s)://<api>/ws/sessions/:sessionId`. Auth: the `cs_session` cookie, `?token=<jwt>`, or a Bearer header.
**Only the student who owns the session** may subscribe (events carry transcript text). Close codes: `4401`
not authenticated, `4403` not authorised; the upgrade is refused (HTTP 403) for origins not in `FRONTEND_URL`.
Send `"ping"` to get `"pong"`; the server also pings every 30 s.

```json
{ "type": "transcript", "sessionId": "CS-0005", "timestamp": "2026-12-05T12:30:00.000Z", "eventId": "msg-evt-1",
  "payload": { "speaker": "student", "text": "I enjoy biology.", "source": "heykoala_webhook", "providerEventId": "evt-1",
               "final": true, "kind": "live" } }
```

| type | payload | emitted when |
|---|---|---|
| `call_status` | `status`, `reason?`, `language?` | agent joins (`connected`), provider state (`listening/thinking/speaking`), end (`ended`/`failed`), summary done (`summary_ready`) |
| `identity_verified` | `method: "authenticated_web_session"` | the agent joined a session requested by the signed-in student with matching metadata and room |
| `transcript` | `speaker: "student"`, `text`, `source`, `providerEventId?`, `final`, `kind?` | provider or relayed LiveKit turn |
| `ai_response` | `speaker: "assistant"`, same fields | agent turn |
| `profile_updated` | `text`, `field: "memory"`, `source` | student changed their mind about something remembered |
| `memory_saved` | `text`, `type`, `source`, `confidence` | post-call memory items |
| `summary_generated` | `generatedBy`, `model`, `isMock?` | summary stored |
| `error` | `message` | post-call analysis failed |

Events are only sent for things that actually happened; nothing is simulated. `eventId` is stable for stored turns
(`msg-<providerEventId>`), so re-delivery can be de-duplicated. On reconnect, back-fill from `GET …/transcript`.

---

## Error codes

| HTTP | code | meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `INVALID_METADATA` | bad input (`error.details` lists fields) |
| 401 | `UNAUTHORIZED` | no, expired or revoked session |
| 401 | `INVALID_CREDENTIALS` | wrong ID or password |
| 401 | `INVALID_WEBHOOK_KEY` | webhook without the shared secret |
| 403 | `FORBIDDEN` | role or ownership rule |
| 403 | `SUMMARY_NOT_SHARED`, `TRANSCRIPT_PRIVATE` | staff privacy rules |
| 403 | `METADATA_MISMATCH` | webhook metadata does not match the session |
| 404 | `STUDENT_NOT_FOUND`, `SESSION_NOT_FOUND`, `RECORD_NOT_FOUND`, `MEMORY_ITEM_NOT_FOUND`, `SUMMARY_NOT_READY`, `SHARE_NOT_FOUND`, `NOT_FOUND` | |
| 409 | `DUPLICATE_STUDENT`, `CALL_IN_PROGRESS`, `SESSION_NOT_ACTIVE`, `SESSION_NOT_COMPLETED`, `REQUEST_PENDING`, `ALREADY_SHARED`, `REQUEST_NOT_PENDING`, `SHARE_NOT_ACTIVE` | |
| 410 | `SESSION_EXPIRED` | agent joined too late |
| 413 | `PAYLOAD_TOO_LARGE` | body over 256 KB |
| 429 | `RATE_LIMITED`, `ACCOUNT_LOCKED` | |
| 500 | `INTERNAL_ERROR` | logged server-side; no details returned |
| 502 | `VOICE_PROVIDER_ERROR` | Hey Koala rejected or failed the call |
| 503 | `VOICE_NOT_CONFIGURED`, `AI_UNAVAILABLE` | missing configuration / reasoning engine down |


---

## Phone calls with a one-time code

1. `POST /api/students/:studentId/request-call` with `{ "channel": "phone" }` (student only) →
   `{ sessionId, channel: "phone", dialNumber, code, expiresAt, expiresInSeconds }`. The code is 6 digits, valid
   `PHONE_CODE_TTL_SECONDS` (300), works once, and is stored only as an HMAC. `503 PHONE_NOT_CONFIGURED` when
   `HEYKOALA_PHONE_NUMBER` is not set.
2. `POST /api/sessions/:sessionId/phone-code` (student) → a fresh code while the session is still waiting.
3. When someone dials the number, Hey Koala calls `/api/voice/config` without our metadata. The backend replies with
   a gate configuration: the agent asks for the code and has a `verify_code` tool
   (`POST /api/voice/tools/PA-…/verify-code`, header `x-webhook-key`, body `{ "code": "482913" }`).
   - Wrong / expired: `{ verified: false, attempts_left, message }`; after `PHONE_CODE_MAX_TRIES` (3) the agent ends the call.
   - Right: `{ verified: true, student_first_name, returning_student, instructions, student_context }`. The call is linked
     to the session (`status: in_progress`, `identity_verified` event with `method: "phone_one_time_code"`), and the
     agent continues as that student's counsellor.
4. After `room_finished`, the transcript is fetched from Hey Koala (`HEYKOALA_ARTIFACTS_PATH`) and the summary runs.

## Profile changes from calls

`GET /api/students/:studentId/interests` (student) also returns:

```json
"profileEvolution": {
  "interests": [
    { "value": "Biology", "origin": "questionnaire", "status": "current" },
    { "value": "UX design", "origin": "conversation", "status": "current", "sessionId": "CS-0006", "changedAt": "…", "reason": "Loved designing posters" },
    { "value": "Cricket", "origin": "questionnaire", "status": "removed", "sessionId": "CS-0006", "reason": "Stopped playing" }
  ],
  "favoriteSubjects": [], "difficultSubjects": [], "curiousCareers": []
},
"focusAreas": [{ "area": "Sketching practice", "why": "Build a portfolio", "sessionId": "CS-0006", "at": "…" }]
```

The questionnaire fields themselves are never overwritten. `Student.interests` / `favoriteSubjects` show what applies now.
Staff responses leave out changes from calls (they come from the student's private conversations).

## Follow-ups booked during a call

Near the end of a call the agent asks whether the student wants a follow-up and, if so, calls its
`schedule_follow_up` tool (`POST /api/voice/tools/:sessionId/schedule-follow-up`, header `x-webhook-key`,
body `{ "date": "2026-12-09", "time": "17:00", "topics": "biotechnology, subject choices", "channel": "phone" }`).
The agent is told today's date and time in `FOLLOWUP_TIMEZONE`. The backend checks the slot (future,
`FOLLOWUP_START_HOUR`–`FOLLOWUP_END_HOUR`, `FOLLOWUP_DAYS`, within `FOLLOWUP_MAX_DAYS_AHEAD`) and replies
`{ scheduled: true, when: "Tuesday, 9 December at 5:00 pm", topics }` or
`{ scheduled: false, reason, message, nearest_available, nearest_available_date, nearest_available_time }`.
Booking again replaces the earlier booking. A `profile_updated` event (`field: "follow_up"`) goes to the live screen.

- `GET /api/students/:studentId/follow-ups` → `{ upcoming, items }` (`{ id, scheduledFor, whenText, topics, channel, status, reminder }`).
  Staff get the date and status only (no topics).
- `DELETE /api/follow-ups/:id` → student cancels.
- The next call that connects within 12 h of the booking marks it `completed`, and the agent is told the agreed topics.

With `FOLLOWUP_AUTO_CALL=true` CareerSaathi rings the student's registered mobile at the booked time through Hey
Koala `POST {HEYKOALA_BASE_URL}/call` (from `HEYKOALA_FROM_NUMBER` or `HEYKOALA_PHONE_NUMBER`, over
`HEYKOALA_OUTBOUND_SIP_TRUNK_ID` or `HEYKOALA_SIP_TRUNK_ID`). The config and events webhooks for these calls carry
`?session=CS-…` because `/call` has no metadata. Follow-ups booked with `channel: "web"` are not rung. Without
auto-call the reminder is the dashboard card.

## Guardrails and safety alerts

- The agent's instructions start with SAFETY AND SCOPE rules (off-topic redirects; refusals for weapons, drugs,
  self-harm, hacking/cheating, sexual content and hate; cursing → reminder, final warning, goodbye; jailbreak
  resistance; distress → support with Tele-MANAS 14416 and 112), with English and Hinglish examples.
- Tool `report_concern` (`POST /api/voice/tools/:sessionId/report-concern`, header `x-webhook-key`,
  body `{ category, severity?, note? }`) → `{ recorded, action: "support" | "redirect" | "final_warning" | "end_call", guidance }`.
  Misuse escalates per call: 1st redirect, 2nd final warning, 3rd end the call.
- Student turns get a word-and-phrase check (English, Hinglish, Devanagari); the post-call analysis adds a safety
  review, flags AI slips, and keeps harmful content out of memory and the profile.
- `GET /api/institution/safety-events?status=open|reviewed` (school admin only) → `{ open, openHigh, items }` with
  student, class, category, severity, source, short note and time. No transcript text.
  `PATCH /api/institution/safety-events/:id/review` marks one reviewed.
- `npm run eval:guardrails` runs 30 attack and legitimate-career cases against the agent's instructions on the
  reasoning engine and prints a pass rate.

## Raahi School Admin Portal (`/api/admin/*`)

The full route list, request bodies and response shapes are in `docs/API_CONTRACT.md` §7 and
`shared/types/admin.ts`; this section covers how the backend implements them.

### Roles and permissions
- Stored roles: `institution_admin`, `instructor`, `counsellor`, `student`
  (`src/config/permissions.ts`, a copy of `frontend/src/lib/permissions.ts`). The aliases `institution`,
  `admin` (→ institution_admin) and `staff` (→ instructor) are accepted when inviting and reading roles.
- Every `/api/admin` route needs a signed-in staff member plus the capability shown in
  `src/routes/adminRoutes.ts`; anything else is `403 FORBIDDEN`. Queries are scoped to the caller's
  school (never to an ID in the body). Nothing in the school portal crosses schools: the Raahi company
  works from its own admin panel (`docs/prompts/company-admin-backend.md`).
- Teachers are scoped by their `assignments` (`{ classId, subjectId }`): student lists, documents,
  results, marks sheets, analytics and reports are filtered to the classes they teach (a filtered list,
  not a 403). CareerSaathi-era instructors without assignments keep their grade-level `assignedClasses`.

### Staff sign-in
- `POST /api/auth/otp/request { email }` → always `200 { challengeId, maskedEmail, expiresInSeconds }`.
- `POST /api/auth/otp/verify { challengeId, code }` → `{ user, token }` (sets the `cs_session` cookie), or
  for school admins `{ twoFactorRequired: true, challengeId }`: a **second code is emailed**
  and checked by `POST /api/auth/2fa/verify` (agreed until an authenticator-app enrolment screen exists).
- Codes: 6 digits, HMAC-stored, 5 minutes, 5 tries per challenge (`429 TOO_MANY_ATTEMPTS`); 10 wrong codes
  lock the account for 15 minutes. `400 INVALID_CODE`, `400 CHALLENGE_EXPIRED`, `403 SCHOOL_SUSPENDED`.
- Development/tests: `RAAHI_DEMO_OTP` (e.g. `123456`) is also accepted. Refused in production.
- Password login (`/api/auth/login`) still works for students and as a staff fallback.

### Invites
- `POST /api/admin/staff/invite` creates the staff member as `invited` and emails a 7-day link
  `{FRONTEND_URL}/invite/{token}` (`409 DUPLICATE_EMAIL`). Only the token's SHA-256 is stored.
- `GET /api/invites/:token` (`404 INVITE_NOT_FOUND`, `410 INVITE_EXPIRED`).
- `POST /api/invites/:token/accept { name, password?, agree }` activates the account and **signs the
  person in** (cookie + `{ user }`). `password` (10+ characters) is optional; without it they sign in with
  email codes. The dev seed has a fixed invite `demo-invite` (Pooja Bhat).

### Files (signed upload and download, local disk for now)
1. `POST /api/admin/uploads { purpose, files: [{ name, sizeKb, mime }] }` → `[{ uploadId, uploadUrl, method: "PUT", expiresAt }]`.
   PDF, JPG, PNG only (CSV for `sync_drop`), max `UPLOAD_MAX_MB`.
2. The browser sends the raw bytes: `PUT {uploadUrl}` (15-minute link; content is sniffed: a renamed file
   is refused with `400 FILE_TYPE_NOT_ALLOWED`).
3. Attach by passing `uploadId` per file to `POST /api/admin/documents/upload` or
   `POST /api/admin/report-card-imports`. Without `uploadId` only the details are recorded (as the mock does).
- `GET /api/admin/documents/:id/download` → `{ url, expiresAt }`, a 5-minute `GET /api/files/:id?exp=&sig=` link.
  Files are never public; `404 FILE_NOT_STORED` when only the details were recorded.

### Marks
- Sheets are created for every exam × class × subject that teaches it (`ensureSheets`), id
  `examId~classId~subjectId`. `entered` counts students with every component filled or a code.
- Save: partial rows are merged; `400 MARKS_OUT_OF_RANGE` (first row's message, all rows in
  `error.details.rows`); teachers get `409 SHEET_SUBMITTED` after submitting and `409 SHEET_LOCKED`
  on locked sheets; admins editing locked marks must send `reason` (`400 REASON_REQUIRED`), and each
  change is logged with before/after and the reason.
- Workflow: teacher `submit` (`409 SHEET_INCOMPLETE`) → admin `approve` → `lock`, or `return` (reason
  required). **Locking copies the marks into `AcademicRecord`** (source "Raahi marks (locked)"), so the
  CareerSaathi AI counsellor sees the latest results.
- Report-card reading uses a pluggable reader (`services/admin/reportCardExtractor.ts`, MOCK today).
  Nothing becomes a mark until an admin approves; approval never overwrites a locked sheet.
- Publishing to parents is blocked for any student without accepted consent (checked against the
  consent records too) and returned as `blocked`.

### Consent (DPDP Act 2023)
- `POST /api/admin/consent/send` (and bulk `send_consent`) records the request and sends the guardian a
  30-day link `{FRONTEND_URL}/consent/{token}`. Students who already consented are skipped.
- **New:** `POST /api/consent/:token { decision: accepted | declined, guardianName? }` (no sign-in) records
  who answered, when, how (`link (sms)`) and the consent-text version (`Institution.consentTextVersion`).
- Assessments are only assigned to students with consent (`skippedNoConsent` in the response).

### Integrations (read-only sync)
- Adapters (`services/admin/integrations/adapters.ts`) only read: **demo** (`apiUrl` starting `mock://`),
  **REST** (`GET {apiUrl}/students|classes|teachers|subjects|exams|marks`, `Authorization: Bearer {apiKey}`,
  fields renamed with `fieldMap`), **file drop** (`STORAGE_DIR/drops/{schoolCode}/students.csv`, `marks.csv`).
  OAuth suite, OneRoster and email-inbox providers answer "coming soon".
- `/test` keeps working credentials encrypted (AES-256-GCM, `DATA_ENCRYPTION_KEY`) for 30 minutes;
  `/connect` uses them (`400 TEST_FIRST` otherwise) and runs the first sync. Keys are never returned.
- **Conflict rule:** the last value seen from the school is kept per field. If only the school changed a
  field it applies; if Raahi changed it too, a `SyncConflict` is raised and Raahi's value stays until an
  admin resolves it (`raahi`, `school` or `custom`, with a note). Locked marks are never overwritten.
- Scheduled syncs: every 5 minutes the scheduler queues due connections (`realtime` = 5 min, `hourly`,
  `daily` = 02:00 IST). Jobs run in an in-process queue (`services/jobs.ts`, swap for BullMQ later);
  one school's syncs never overlap.

### Activity log
Every write adds an `ActivityEntry` (actor, role, category, action, target, reason, before/after, and
`source` user or sync). Counselling note text is never written to the log.

### Environment (new)
`RAAHI_DEMO_OTP`, `STORAGE_DIR`, `UPLOAD_MAX_MB`, `DATA_ENCRYPTION_KEY` (required in production),
`SYNC_SCHEDULER_ENABLED`. See `.env.example`.

## Raahi Ops: the company admin panel (`/api/platform/*`)

The full contract the panel uses is `docs/COMPANY_ADMIN_API.md` (section 11 lists how the backend behaves).
Company staff are `PlatformUser`s, completely separate from school users: own sign-in (password + authenticator
app), own cookie (`rh_ops`, path `/api/platform`), own roles (`owner`, `admin`, `finance`, `support`, `viewer`,
`src/config/platformPermissions.ts`) and their own append-only audit log.

What it adds to the school portal:
- **Plan limits** (`src/services/planService.ts`): student seats (`409 SEAT_LIMIT` on create, import and sync),
  staff accounts (`409 SEAT_LIMIT` on invite), features (`403 FEATURE_NOT_IN_PLAN` for integrations, scanned
  report cards, assessments, analytics, WhatsApp/SMS channels, voice and phone calls) and monthly voice minutes
  (`429 VOICE_LIMIT_REACHED`, with warnings to school admins at 80% and 100%). A school without a subscription
  has no limits.
- `GET /api/admin/structure → profile` gains `features`, `limits`, `subscriptionStatus`, `trialEndsAt`.
- `GET /api/admin/banners`: live banner announcements for the school.
- `GET /api/admin/invoices` now lists Raahi's issued invoices for the school.
- Suspended and offboarded schools: every request answers `403 SCHOOL_SUSPENDED`.
- Support sessions: `GET /api/support/:token` (one-time link from Raahi Ops) signs the browser in read-only;
  writes answer `403 SUPPORT_READ_ONLY`; `GET /api/auth/me` includes `supportSession`.


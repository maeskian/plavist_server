# Plavist Server — Architecture (Teaching Guide)

This document is for a developer who did not write this backend and needs to own it. It explains what the code actually does, traced from the current source under `plavist_sever/`. Folder name is misspelled `plavist_sever` in the repo; package name is `plavist_server`.

---

# 1. SYSTEM OVERVIEW

## What this backend does (plain English)

Plavist Server is the API and live-interview engine for an AI hiring platform. Recruiters create companies and jobs, candidates build profiles and apply, applications get AI resume scoring in the background, recruiters schedule tokenized AI voice interviews, candidates join a WebSocket session where Gemini Live talks to them (and optionally shows buggy code to review), transcripts are saved to MongoDB, and after the interview ends BullMQ workers generate recruiter analysis, candidate mentor reports, pass/fail decisions, and emails. Money flows through Razorpay for recruiter subscriptions and candidate analysis unlocks. Files live on S3. Mail goes through AWS SES.

## Request lifecycle diagram (live interview — the hardest path)

```
Candidate opens /interview/:token in the browser
        │
        ▼
[1] HTTP GET /api/interview/:token   (JWT candidate)
        │  NewInterview.getInterviewDetailsByToken
        │  • Load Interview + Job + Company from Mongo
        │  • Ensure InterviewSession exists (stage=verbal)
        │  • Write Redis key interview:context:{token} (TTL 3h)
        │
        ▼
[2] Browser asks camera/mic, then opens WebSocket
        │  WS  /api/interview?token=...
        │  Server.js → handleInterviewSession
        │
        ▼
[3] handleInterviewSession
        │  • loadContext(token) from Redis  ← MUST exist or close
        │  • Reload Interview + InterviewSession from Mongo
        │  • If status pending → in_progress + startedAt
        │  • openGeminiLive() → Vertex Gemini Live (native audio)
        │  • Send [START] or [RESUME] control cue to the model
        │  • Start 15s timer for stage / wrap / prewarm
        │
        ▼
[4] During the call (state lives in three places)
        │
        │  MEMORY (this Node process, per connection)
        │    geminiSession, candidateBuffer, aiBuffer,
        │    prewarmedTasks, codeReviewBusy, stageEnterBusy,
        │    saveChain / messageChain promises
        │
        │  REDIS
        │    interview:context:{token}  (bootstrap only; not updated every turn)
        │    BullMQ job keys (separate queues)
        │
        │  MONGO
        │    InterviewSession.turns / stage / activeCodeTask / codeTasks
        │    Interview.status / startedAt / video / aiAnalysis (later)
        │
        │  Browser ↔ Server: only mic-chunk (PCM 16kHz base64)
        │  Server → Gemini Live: realtime audio + text control tags
        │  Gemini → Server → Browser: audio-chunk, transcript-*, task, stage, …
        │
        ▼
[5] Phase / stage transitions (server-owned clock, not the model)
        │  verbal ──(elapsed ≥ 60% of timeLimit)──► code   (coding interviews only)
        │  code   ──(minutesLeft ≤ 2)─────────────► wrap
        │  Model is told via [STAGE_CODE], [CODE_REVIEW_READY], [TIME], [KEEP_GOING]
        │
        ▼
[6] Candidate presses End (or rare prompt-end)
        │  Client: upload video, POST /api/interview/end/:token
        │  Server: mark completed, enqueue finalAnalysisQueue
        │  WS close: flush leftover STT buffers → Mongo, close Gemini
        │
        ▼
[7] Background workers
        │  processFinalAnalysis → Interview.aiAnalysis, status=analyzed
        │  → optional Application update + offer/reject emails
        │  → mentorAnalysisQueue → candidate coaching report
        │  → emailQueue → "analysis ready"
```

A "normal" HTTP request (login, apply, list jobs) is simpler: Express middleware → route → controller → Mongoose / service → `sendSuccessRes` / `sendErrorRes`. No WebSocket, no Gemini Live.

## External services

| Service | Responsibility in this app |
|--------|------------------------------|
| **MongoDB** (`MONGODB_URI`) | Source of truth for users, candidates, companies, jobs, applications, interviews, sessions, subscriptions, payments, AI settings, OTP/PreUser |
| **Redis** (`REDIS_URL` or host/port) | (1) Short-lived interview context cache for WS bootstrap (2) BullMQ broker for background jobs |
| **Google Vertex AI / Gemini** | Live native-audio interview (`gemini-live-2.5-flash-native-audio`), code-task generation, resume/job/mentor JSON analysis, TTS |
| **AWS S3** | Logos, resumes, interview videos; presigned download URLs |
| **AWS SES** | OTP, invites, pass/fail, welcome, analysis-ready emails (region hardcoded `eu-north-1` in mail.service) |
| **Razorpay** | Recruiter subscriptions, webhooks, candidate analysis-unlock checkout |
| **Colleges API** (`COLLEGES_API_BASE`) | Indian college name search for candidate education autocomplete |

Auth to Vertex uses Application Default Credentials (`GOOGLE_APPLICATION_CREDENTIALS` / GCP workload identity). Project/location come from `GCP_PROJECT_ID` / `GCP_LOCATION` (with Google Cloud aliases).

---

# 2. FILE-BY-FILE BREAKDOWN

Order follows how a real process touches files: boot → config → app shell → auth/middleware → live interview → REST modules → queues/AI → models → utils. For large controllers, handlers are grouped; every export that matters is named.

---

## 2.1 Boot and process entry

### `Server.js`

**Problem it solves:** Single process entry that wires env, DB, workers, HTTP, and the interview WebSocket.

**If deleted:** Nothing starts via `npm start` / `npm run dev`.

**Exports / flow:** No exports. Side-effect imports `loadEnv.js` and `worker.js`, then `start()`:
1. `assertRazorpayEnvironment()` — throws on prod+test keys
2. `ConnectDB()` — Mongo
3. `seedSuperAdmin()` — ensures one super-admin user
4. `createServer(app)` + `WebSocketServer({ path: "/api/interview" })`
5. `wss.on("connection", handleInterviewSession)`
6. `listen(PORT || 8001)`

**If `start()` throws:** Logged as `"Server startup failed"` — process does **not** `process.exit(1)`. The process can hang with no listener. Fragile compromise.

**State:** None itself; triggers Mongo connect + Redis clients inside workers.

### `api/index.js`

**Problem:** Vercel/serverless HTTP adapter (no WS, no BullMQ workers in this path).

**If deleted:** Serverless deploy entry breaks; EC2/`Server.js` path is unaffected.

**Export:** default `handler(req, res)` — `ensureDbConnected()` once, then `app(req, res)`. Errors → 500 JSON.

### `scripts/migrateProfileReady.js`

**Problem:** One-off migration of legacy candidate profile statuses to `PROFILE_READY` / percent gates.

**If deleted:** No runtime impact; only loses the migration tool.

---

## 2.2 Config layer

### `src/config/loadEnv.js`

**Problem:** Load `.env` before anything else reads `process.env`.

**If deleted:** Env vars missing unless something else calls dotenv (do not rely on that).

**Export:** none (side effect `dotenv.config()`).

### `src/config/ConnectDB.js`

**Problem:** Cached Mongoose connection (safe for serverless cold starts and repeated imports).

**If deleted:** No Mongo; entire API and interviews die.

**Export:** default `ConnectDB()`. Reads `MONGODB_URI`. Throws if missing. On failure clears cached promise so retry can happen. Logs success/error.

**State:** `global.__mongooseConn` cache `{ conn, promise }`.

### `src/config/Connection.js`

**Problem:** Shared ioredis client for BullMQ + interview context cache. Misleading filename — this is Redis, not Mongo.

**If deleted:** Queues and interview Redis context break.

**Export:** `redisConnection`. Uses `REDIS_URL` (TLS if `rediss://`) or `REDIS_HOST`/`REDIS_PORT`. `maxRetriesPerRequest: null` is required by BullMQ. Events: connect / error logs.

**State:** Persistent TCP connection to Redis.

### `src/config/razorpayEnv.js`

**Problem:** Refuse to boot production with Razorpay *test* keys (and warn on live keys in non-prod).

**Export:** `assertRazorpayEnvironment()`. Called only from `Server.js`. Throws → startup catch. Warn-only if key missing or unrecognized prefix.

### `src/config/vertexModels.config.js`

**Problem:** Central default model IDs for text/analysis/TTS/trust.

**Exports:** `VERTEX_FAST_MODEL`, `VERTEX_TEXT_MODEL`, `VERTEX_TEXT_MODEL_FALLBACK`, `VERTEX_ANALYSIS_MODEL`, `VERTEX_RESUME_TRUST_MODEL`, `VERTEX_TTS_MODEL`.

**If deleted:** Import failures across AI services. Live interview hardcodes its own Live model string separately.

### `src/config/resumeJsonSchemas.config.js`

**Problem:** JSON Schema objects passed to Vertex structured output for resume analysis / trust / profile parse.

**If deleted:** Structured resume/trust generation breaks.

### `src/config/s3.config.js`

**Problem:** Read S3 env under several naming variants; report config status without leaking secrets.

**Exports:** `getS3Config`, `isS3Configured`, `getS3ConfigStatus` (health + upload middleware).

### `src/config/subscriptionPlans.js`

**Problem:** Plan IDs, limits, candidate payment price metadata, Razorpay plan ID helpers, legacy plan ID normalization.

**If deleted:** Subscriptions and pricing endpoints break.

### `src/config/rateLimit.config.js`

**Problem:** Express rate limiter for auth routes (`max: 50` / 15 minutes).

**Export:** `strictLimiter`. Used by `Auth.routes.js`.

---

## 2.3 Express app shell

### `src/app.js`

**Problem:** Build the Express app: CORS, raw Razorpay webhook, JSON body, health checks, mount `/api`.

**Order matters:** Webhook is registered **before** `express.json()` so signature verification gets the raw body on `req.rawBody`.

**If deleted:** No HTTP API.

**Health routes:**
- `/api/health/storage` — S3 flags
- `/api/health/redis` — `PING`
- `/api/health/vertex` — tiny `geminiGenerateJson` ping

Failures on redis/vertex health → 503 JSON (does not crash the process).

### `src/routes/index.js`

**Problem:** Mount every domain router under `/api/...`.

**If deleted:** All REST routes 404 (health/webhook on `app.js` still work).

---

## 2.4 Cross-cutting middleware & response helpers

### `src/middlewares/verifyToken.middleware.js`

**Problem:** Require `Authorization: Bearer <jwt>`, verify with `JWT_SECRET`, set `req.user`.

**If throws / invalid:** 401 missing header, 403 invalid token. Callers: almost every protected route.

### `src/middlewares/verifyRole.middleware.js`

**Problem:** Factory `verifyRole(...roles)` — 401 if no user, 403 if role not allowed.

**Note:** Recruiter role in JWT/DB is `"admin"` (not `"recruiter"`).

### `src/middlewares/candidateGates.middleware.js`

**Problem:** `requireProfileReady` — candidates need `PROFILE_READY` or completion ≥ `PROFILE_READY_PERCENT` before job browse/apply.

**State read:** `Candidate.profileStatus`, `profileCompletionPercent`.

### `src/middlewares/subscription.middleware.js`

**Exports:** `requireActiveJobSlot`, `requireAiJobInterviews`, `trackApplicationView` — call into `subscription.service` asserts; attach `req.company`.

### `src/middlewares/upload.middleware.js`

**Exports:** default multer memory upload, `videoUpload`, `s3UploadMiddleware(folder)`. After multer, pushes buffer to S3 and sets `req.file.path`/`location`/`key`. If S3 not configured → 500 with status payload.

### `src/utils/sendResponse.utils.js`

**Exports:** `sendSuccessRes`, `sendErrorRes`, `sendValidationRes`, `sendPaginatedResponse` — uniform `{ success, message, data, error }` JSON.

---

## 2.5 Auth path (typical first API touch)

### `src/modules/auth/Auth.routes.js` → `Auth.controllers.js`

**Problem:** Register, verify email, login, OTP resend, forgot/reset password, logout.

**Key handlers:**
- **register** — hash password → `PreUser` (TTL ~2 min) + `Otp` → SES email → JWT for pre-user
- **verifyEmail** — OTP check → create `User` (+ `Candidate` shell if candidate) → delete PreUser/Otp
- **login** — bcrypt → `generateToken` → JWT 7d
- **logout** — success only; **no server-side token blacklist**

**State:** Mongo `PreUser`, `Otp`, `User`, `Candidate`. JWT is the only session mechanism.

**If auth controllers deleted:** Nobody can sign in; interviews still work only if token already issued.

Supporting utils: `generateOtp.utils.js`, `generateToken.utils.js`, `sanitizeUser.utils.js`, `seedSuperAdmin.utils.js`.

---

## 2.6 Live interview core (read this section carefully)

### `src/modules/NewInterview/NewInterview.controller.js`

**Problem it solves:** The entire live voice interview: HTTP context bootstrap + WebSocket bridge to Gemini Live + stage machine + transcript persistence.

**If deleted:** Live interviews are dead. REST scheduling/history may still exist via `Interview.controllers.js`.

**Exports:**
1. **`getInterviewDetailsByToken(req, res)`**  
   - **Called by:** `Interview.routes.js` `GET /:token` (candidate JWT)  
   - **Calls:** Interview/Session/AiSettings Mongo; `migrateLegacySession`; `stripControlTags`; Redis `SET`  
   - **Writes Redis:** `interview:context:{token}` JSON including settings + optional `startedAt`, TTL 3 hours  
   - **Creates** `InterviewSession` if missing (coding → `codeReviewsRemaining` from AiSettings)  
   - **On error:** 500 via `sendErrorRes`

2. **`handleInterviewSession(ws, req)`**  
   - **Called by:** `Server.js` WS `connection`  
   - **Requires:** Redis context already written (client must hit HTTP details first)  
   - **Internal closures (not exported):** `openGeminiLive`, `handleLiveMessage`, `enterCodeStage`, `beginCodeReviewHandoff`, `handleFinishCodeReview`, `maybePrewarmCodeTasks`, `maybeAdvanceStage`, `maybeOpenNextCodeReview`, `maybeSendWrapUp`, `maybeSendTimeStatus`, `sendKeepGoing`, `notifyCodeReviewReady`, `handleToolCalls`, `saveSessionFields`, `appendTurns`, `generateBuggyCodeTask`  
   - **Client→server events accepted:** only `mic-chunk`  
   - **On Gemini connect failure:** `event: "error"` + `ws.close()`  
   - **On WS close:** flush buffers → Mongo, close Gemini intentionally (stops reconnect loop)

**State map for this file:**

| Where | What |
|------|------|
| Redis `interview:context:{token}` | Bootstrap blob for WS; not rewritten every turn |
| Mongo `Interview` | status, startedAt, type, timeLimitMinutes |
| Mongo `InterviewSession` | turns[], stage, activeCodeTask, codeTasks[], codeReviewsRemaining, wrapUpSent |
| In-memory per WS | Gemini session handle, STT buffers, busy flags, prewarm queue, promise chains for ordered saves |

**Why Redis + Mongo:** Redis makes WS connect fast and keeps a frozen snapshot of job/skills/settings. Durable transcript and stage live in Mongo so refresh/reconnect can resume. Memory holds the Live socket and half-finished STT that has not been committed as a turn yet.

### `src/modules/interview/Interview.routes.js` + `Interview.controllers.js`

**Problem:** Recruiter/admin interview CRUD-ish APIs, schedule from shortlist, end interview, TTS, video upload, stats, transcript fetch. Also mounts NewInterview's HTTP details route.

**Critical exports:**
- **`scheduleInterview(applicationId, options)`** — creates Interview + token, emails invite (via queue/mail). Called from Application shortlist path and elsewhere.
- **`endInterview`** — candidate ends; uploads already done client-side; sets completed; **`finalAnalysisQueue.add(...)`**
- **`uploadInterviewVideo`**, **`generateTTSAudio`** (Vertex TTS via `convertTextToSpeech`), list/stats/detail/transcript handlers

**If deleted:** No scheduling/ending/analysis enqueue; live WS file alone is not enough for the product.

### Interview helpers

- **`src/utils/interviewControlTags.utils.js`** — strip `[KEEP_GOING]` etc. from stored/shown text; `isUsableSpokenText` drops tag-only noise. Used by NewInterview.
- **`src/utils/interviewSessionMessages.utils.js`** — `migrateLegacySession`, `sessionToConversationMessages`, `sessionCodeTasksSummary` for analysis pipelines.

---

## 2.7 Queues and background work

### `src/helpers/queues.js`

**Exports:** `resumeAnalysisQueue`, `finalAnalysisQueue`, `mentorAnalysisQueue`, `emailQueue` (BullMQ Queue instances on shared Redis).

**If deleted:** Controllers that `.add()` jobs throw; workers have nothing to consume.

### `src/helpers/worker.js`

**Problem:** Side-effect module that constructs Workers for those four queues when `Server.js` imports it.

**Concurrency:** analysis workers 5; email 10. Logs completed/failed.

**If deleted / not imported:** Jobs pile up in Redis forever; interviews end but never get analyzed.

### `src/helpers/jobProcessors.js`

**Exports:**
- **`deriveInterviewPassOutcome(interview)`** — pass thresholds by type (general / skill_based / job dual score). Used by mentor enqueue logic.
- **`ensureCandidateMentorAnalysis(interview)`** — may backfill final analysis or enqueue mentor job.
- **`processResumeAnalysis`** — PDF buffer → `aiResumeAnalysis` + `aiResumeTrustAnalysis` → Application + ApplicationAnalysis; subscription quota.
- **`processFinalAnalysis`** — session → `generateConversationAnalysis` → Interview.aiAnalysis; job apps → status + `handleJobInterviewDecision`; enqueue mentor.
- **`processCandidateMentorAnalysis`** — `generateCandidateMentorAnalysis` → mentor fields; email analysis-ready.

**Errors:** Logged; BullMQ retries (5 attempts, exponential backoff). Candidate sees delayed analysis, not an immediate HTTP error (HTTP already returned when job was enqueued).

### `src/helpers/mentorAnalysis.constants.js`

Pass score constants + `MENTOR_UNLOCK_PRICES_INR` (currently all `0` — free unlocks).

---

## 2.8 AI / Vertex services

### `src/services/vertexGemini.service.js`

**Problem:** Shared Vertex client for non-Live Gemini (JSON, structured JSON, TTS). Live interview uses a **separate** `GoogleGenAI` instance inside NewInterview.

**Key exports:** `getVertexAI`, `geminiGenerateContent`, `geminiGenerateJson` (with model fallback to `VERTEX_TEXT_MODEL_FALLBACK` / fast model), `geminiGenerateStructuredJson`, `convertTextToSpeech`, re-exported model constants, `JSON_ONLY_SYSTEM_INSTRUCTION`.

**Throws:** Propagate to callers; health check maps to 503; processors catch/log/retry via BullMQ.

**State:** In-memory `Map` of clients by location.

### `src/services/AiResumeAnalyser.js`

`aiResumeAnalysis`, `aiResumeTrustAnalysis` — job match + trust scores. Called from `processResumeAnalysis`.

### `src/services/AiResumeProfileParser.service.js`

`parseResumeToCandidateProfile` — onboarding. Heuristic skill/experience backfill from `heuristicResumeAnalysis.utils.js` if needed.

### `src/services/AiInterviewConversation.js`

`generateConversationAnalysis` — final recruiter report from transcript. Called from `processFinalAnalysis`.

### `src/services/AiCandidateMentorAnalysis.service.js`

`generateCandidateMentorAnalysis`, `getMentorAnalysisPolicy`, `isMentorReportIncomplete`, merge helpers. Normalizes via `mentorReportNormalize.utils.js`.

### `src/services/AiJobCreation.js`

`createAiJob` — drafts job fields for recruiter AI create.

### `src/services/jobInterviewDecision.service.js`

`handleJobInterviewDecision` — after analysis, update Application + send offer/fail emails based on dual thresholds.

### `src/utils/safeJsonParse.utils.js`

Repair/parse messy LLM JSON (`safeJsonParse`, `extractLooseJsonFields`, `logJsonParseFailure`). Critical for Vertex responses.

---

## 2.9 Jobs, applications, candidates (HTTP product surface)

### Jobs — `Jobs.routes.js` / `Jobs.controllers.js`

Create/update/list/publish jobs, AI generate, stats, public board. On publish, **`notifyMatchingCandidates(jobId)`** runs inline (not via the old unused talent-pool queue). Skills registered into `Skills` collection.

Subscription gates: middleware / service asserts for slots.

### Applications — `Application.routes.js` / `Application.controllers.js`

Apply (enqueue `resumeAnalysisQueue`), list/filter, shortlist → `scheduleInterview`, reports, retry analysis, stats.

**State:** `Application`, `ApplicationAnalysis`; S3 resume refs.

### Candidates — `Candidate.routes.js` / `Candidate.controllers.js` + `CandidateInterview.controllers.js`

Profile CRUD, resume parse/apply, colleges search, job preference, interview history + mentor report fetch.

Profile readiness: `profileCompletion.utils.js`, `candidateProfileStatus.utils.js`, `candidateProfileUtils.js` (plavist score).

### Company / AiSettings / Users / Dashboard / Feedback / Storage / Skills

Standard CRUD or thin list endpoints:
- **Company** — recruiter company profile + logo upload
- **AiSettings** — per-company interview/analyser knobs used when building live context
- **Users** — me + super-admin user admin
- **Dashboard** — super-admin aggregates
- **Feedback** — post-interview platform feedback
- **Storage** — presigned download URL
- **Skills** — autocomplete list

---

## 2.10 Money: subscriptions & payments

### `subscription.service.js` + `Subscription.controllers.js` + admin

Trial start, Razorpay subscription create/verify/cancel, usage counters, plan limit asserts (`assertCanPublishJob`, `assertCanScheduleInterview`, `assertCanViewApplication`, `assertCanRunResumeAnalysis`, increments).

**State:** `CompanySubscription` in Mongo; Razorpay remote subscription IDs.

### `subscriptionWebhook.handlers.js`

`handleSubscriptionEvent` — sync local subscription from Razorpay webhook events.

### `razorpay.service.js`

Client singleton, signatures, orders, subscription create/cancel/fetch, checkout branding.

### `Payments.controllers.js` (+ admin)

Mounted webhook (from `app.js`), analysis unlock pricing/order/verify, legacy skill/general retry handlers that currently return “retries are free” errors, webhook `payment.captured` unlocks mentor analysis when metadata says so.

**State:** `Payment` documents; Interview `candidateMentorAnalysis.isUnlocked`.

---

## 2.11 Mail, S3, misc services

### `mail.service.js`

SES senders for OTP, invites, pass/fail, welcome, analysis-ready, offer, etc. Worker switches on job name.

### `s3.service.js`

`uploadBufferToS3`, `buildS3Key`, presign, get object buffer.

### `notifyTalentPool.service.js`

`notifyMatchingCandidates(jobId)` — email matching candidates when a job publishes.

### `collegesIndia.service.js`

HTTP proxy to colleges search API.

---

## 2.12 Models (Mongo collections)

| File | Collection role |
|------|-----------------|
| `User.js` | Accounts + roles |
| `Pre-User.js` | Unverified signup (TTL) |
| `Otp.js` | Email OTPs (TTL) |
| `Candidate.js` | Profile, resume, interview history fields, completion |
| `Company.js` | Recruiter org |
| `CompanySubscription.js` | Plan + usage |
| `Jobs.js` | Job postings |
| `Application.js` | Applications + embedded AI score fields |
| `ApplicationAnalysis.js` | Detailed trust analysis |
| `Interview.js` | Scheduled interview + token + aiAnalysis + mentorAnalysis |
| `InterviewSession.js` | Live turns + stage + code tasks |
| `AiSettings.js` | Company AI defaults |
| `Payment.js` | Razorpay payment records |
| `PlatformFeedback.js` | Feedback |
| `Skills.js` | Skill catalog |
| `JobPreference.js` | Candidate prefs |
| `utils/Location.js` | Shared location sub-schema |

---

## 2.13 Remaining utils (supporting cast)

| File | Role |
|------|------|
| `fileStorage.utils.js` | Resolve upload refs to buffers (S3 or legacy disk) |
| `fileAccess.utils.js` | Attach presigned URLs onto API responses |
| `applicationFilter.utils.js` | Build Mongo filters for application lists |
| `asyncTimeout.utils.js` | `withTimeout` for long AI/file ops |
| `generateSlug.utils.js` | Job slug helper |
| `normalizeObject.js` | Coerce to array |
| `heuristicResumeAnalysis.utils.js` | Skill/experience extract fallback for parser |
| `mentorReportNormalize.utils.js` | Sanitize mentor JSON for Mongo |

---

# 3. THE BIG FUNCTIONS, EXPLAINED LIKE A TEACHER

These are the ones that will hurt you if you misunderstand them.

---

## 3.1 `getInterviewDetailsByToken` — “prime Redis before you dare open the socket”

**Whiteboard story:** Priya gets an email with `/interview/abc123`. Her browser first calls HTTP details. Only then does it open the WebSocket. That order is not accidental.

**Step by step:**
1. Find `Interview` by `token`, populate job title/skills/description and company name.
2. If missing → 404.
3. Load or create `InterviewSession`. Coding interviews get `codeReviewsRemaining` from company `AiSettings` (default 2). Non-coding get 0.
4. Migrate legacy session shape if needed.
5. Build a plain `context` object the client UI needs (history with control tags stripped, active code task, stage, time limit, settings).
6. If interview is not already finished **and** session exists → `SET interview:context:{token}` with EX 10800 seconds, including `startedAt` if present.
7. Return context JSON.

**Why Redis at all?** The WS handler wants a fast, complete snapshot without re-deriving skills/settings under latency. Also: WS auth is only the token query param — the HTTP route is JWT-gated, so priming Redis after an authenticated HTTP call is how you know a real candidate started the flow. (Compromise: anyone who learns the token can WS-connect if Redis still has the key. Token secrecy matters.)

**Edge cases:**
- Already `completed`/`analyzed` → still returns context (client shows ended UI) but **does not** refresh Redis for a new live session.
- No session yet and not done → creates session in verbal stage.
- Throws → 500; Redis may be partially unset; client shows details error.

---

## 3.2 `handleInterviewSession` — the long-lived connection brain

**Whiteboard story:** Same Priya. Mic streams PCM chunks. This function is the room: it holds Gemini, timers, and Mongo write queues until she disconnects.

**Step by step (connect):**
1. Parse `?token=` from WS URL. Missing → hard `ws.close()` (no message).
2. `loadContext(token)` from Redis. Missing → `error` event explaining they must call details first → close. **This is the #1 “WS dies immediately” bug when the frontend skips HTTP.**
3. Reload Interview by id. Missing → error + close.
4. If already completed/analyzed → `prompt-end` + close (client should end UI).
5. Load InterviewSession; migrate; default stage verbal.
6. Set up **in-memory** state and `queueWrite` / `appendTurns` so Mongo writes serialize (`saveChain`) and Live messages serialize (`messageChain`). Naive parallel `updateOne` calls were racing transcripts before — ordered promises are the fix.
7. If Interview `pending` → mark `in_progress` + `startedAt` (clock starts here for stage math).
8. Compute `verbalMinutes = max(5, round(timeLimit * 0.6))` and prewarm time `verbalMinutes - 3` (min 3).
9. Define stage helpers (below).
10. `await openGeminiLive({ resume: false })`. On failure → error event + close.
11. Re-send stage + active task to client (refresh mid-interview).
12. If session already has turns → push history into Gemini + `[RESUME]`; else `[START]` welcome.
13. Start **15s interval** ticking prewarm / advance / next CR / time status / wrap.
14. `ws.on("message")` — only forwards `mic-chunk` into `geminiSession.sendRealtimeInput`.
15. `ws.on("close")` — set intentional close flags, clear timer, await messageChain, flush leftover buffers into turns, await saveChain, `geminiSession.close()`.

**Why this shape?** Gemini Live is flaky. The server owns the wall clock and stage machine because the model will otherwise thank the candidate and “end” at minute 8. Control tags are the leash.

---

## 3.3 `openGeminiLive` — connect, reconnect, resume

**Step by step:**
1. Bail if WS already closed or intentional Gemini close.
2. Tell client `ready` or `reconnecting` + current stage.
3. `ai.live.connect` with model `gemini-live-2.5-flash-native-audio`, AUDIO modality, input/output transcription, voice Puck, system instruction for **current** stage, `tools: undefined` (tools config off — leftover tool-call handling still exists if the model emits them).
4. **onopen:** reset reconnect counter; send `ready` + `stage`.
5. **onmessage:** chain into `handleLiveMessage` (ordered).
6. **onerror:** log only.
7. **onclose:** null out session; if intentional or interview done → stop; else backoff reconnect up to `MAX_LIVE_RECONNECTS` (5), delays `min(2000*attempt, 8000)`; on exhaust → client `error` “refresh the page”.
8. If `resume: true`: replay last 12 turns, send `[RESUME]` cue, re-push active code task to client + `[CODE_REVIEW_READY]`.

**Edge cases:**
- Reconnect mid code review without re-sending the task → candidate sees empty panel; code explicitly re-sends `task` on resume.
- Reconnect counter resets on successful onopen — prolonged flapping can still burn attempts within one open period if closes keep happening before open.

**What the candidate sees:** Connection badge flip to reconnecting (client listens for `reconnecting` / `ready`). Audio may gap; transcript should continue after resume cue.

---

## 3.4 Stage machine: `maybeAdvanceStage` → `enterCodeStage` → code reviews → `maybeSendWrapUp`

**Concrete timing example:** `timeLimitMinutes = 30` → verbal = 18 minutes, code+wrap = 12. Prewarm starts at elapsed ≥ 15 minutes.

**`maybeAdvanceStage`:** only coding interviews; only if stage is verbal and `minutesElapsed() >= verbalMinutes` → `enterCodeStage`.

**`enterCodeStage`:**
1. Guard busy / already code|wrap.
2. Persist `stage: "code"`, tell client `stage` event.
3. Send `[STAGE_CODE]` to Gemini (stop verbal Q&A).
4. Immediately `beginCodeReviewHandoff()` to put code on screen.

**`beginCodeReviewHandoff`:**
1. Many guards: must be code stage, not busy, no active task, remaining > 0, minutesLeft ≥ 2.
2. Prefer `prewarmedTasks.shift()`, else `generateBuggyCodeTask` (12s timeout → `FALLBACK_CODE_TASK`), else fallback again.
3. Decrement remaining, push to `codeTasks`, set `activeCodeTask`, Mongo update.
4. Client `task` event; wait 400ms; `[CODE_REVIEW_READY]` to Gemini.

**`handleFinishCodeReview`:** clear active task, `task-clear` to client. Next CR opens after 600ms (`maybeOpenNextCodeReview({ force: true })`) from speech regex or tool path.

**`maybeSendWrapUp`:** when `minutesLeft() ≤ 2`, set wrap, client stage wrap, `[TIME]` cue — thank + ask to press End. Does not auto-close the WS.

**Why server-owned transitions?** Models love to wrap early (`isEarlyWrapSpeech`). `sendKeepGoing` injects `[KEEP_GOING]` when the AI tries to conclude during verbal, or when the candidate asks for more questions. Without this, interviews end halfway and recruiters get thin transcripts.

**Edge cases:**
- Non-coding interviews never enter code; verbal continues until wrap time / end button.
- `aiIsSpeaking` blocks opening the next CR so a new panel does not appear while the model is mid-sentence (timer tick respects this; force paths after finish do not wait).
- Prewarm failure queues FALLBACK so the stage transition is not blocked on Vertex latency.

---

## 3.5 `handleLiveMessage` — audio, transcripts, and leash logic

**Per Gemini message:**
1. Optional tool calls → `handleToolCalls` (mostly “server owns panels”; finish_code_review can clear panel).
2. `interrupted` → tell client, clear aiBuffer, mark not speaking (barge-in).
3. Input transcription → append candidate buffer + `transcript-delta`.
4. Inline audio parts → `audio-chunk` to client; mark AI speaking.
5. Output transcription → strip control tags when tags present; forward text; append aiBuffer.
6. `turnComplete` → flush both buffers into Mongo turns (AI lines filtered by `isUsableSpokenText`), then:
   - Block early wrap speech with KEEP_GOING
   - Honor “more questions”
   - If candidate asks about coding early during verbal → explain timing + KEEP_GOING
   - If candidate speech matches finish-code regex during active CR → clear + schedule next
   - Else prewarm / advance stage / open next CR
   - Time status every even elapsed minute in verbal
   - Maybe wrap

**Why buffer then commit on turnComplete?** Live STT arrives in scraps. Committing every delta would create hundreds of tiny turns and wreck analysis. The client mirrors the same buffering pattern for UI.

---

## 3.6 `processFinalAnalysis` (jobProcessors) — after the room goes dark

**Triggered by:** `endInterview` enqueue (and mentor backfill paths).

**Step by step (conceptually):** load Interview + Session → build messages via `sessionToConversationMessages` → `generateConversationAnalysis` (Vertex JSON) → save `Interview.aiAnalysis`, status `analyzed` → if job application, update Application scores/status and `handleJobInterviewDecision` → derive pass outcome → enqueue mentor analysis → optionally email.

**Failure:** BullMQ retries. Candidate already saw “Interview complete.” Recruiter waits longer for report. Incomplete mentor reports can be regenerated via `ensureCandidateMentorAnalysis` / incomplete detection.

---

## 3.7 `geminiGenerateJson` / structured JSON — the quiet workhorse

Used by job creation, conversation analysis, mentor reports, health ping. Tries primary model; on failure may fall back to configured fallback/fast models. Parses with `safeJsonParse` because models still wrap JSON in fences or chatter.

**Naive version that breaks:** `JSON.parse(rawText)` with no repair → intermittent 500s in production. The safe parser + fallbacks exist because Vertex output is not contractually clean.

---

## 3.8 `queueWrite` / `appendTurns` — the boring race fix

Every session field update and turn push goes through a promise chain. Without it, two turnCompletes close together could `$push` out of order or overwrite `$set` fields. You will not notice in a quiet interview; you will notice under barge-in + fast turns + code handoff writes.

---

# 4. FAILURE MODES

| Location | What can fail | What code does | What human sees |
|----------|---------------|----------------|-----------------|
| `Server.js` startup | Bad Razorpay keys, Mongo down | Log error; **no exit** | API never listens / process zombie |
| Redis ping health | Redis down | 503 JSON | Ops alert; interviews cannot cache context |
| Vertex health | GCP auth/model | 503 | Ops alert |
| `getInterviewDetailsByToken` | Missing interview / Mongo error | 404/500 | Prep screen error |
| WS without Redis context | Skipped HTTP details or TTL expired | `error` + close | Client fails to connect |
| Gemini Live connect | Auth, quota, network | `error` + close WS | “Failed to connect to Vertex AI” |
| Gemini Live mid-call close | Transient Live drop | Auto-reconnect ≤5 | “Reconnecting” badge; possible audio gap |
| Reconnect exhausted | Repeated Live failure | Final `error` | Must refresh page |
| Code task generation timeout/throw | Vertex slow/error | `FALLBACK_CODE_TASK` | Candidate still sees a React snippet |
| Malformed WS client JSON | Bad client | Log + ignore | No effect |
| Mic forward without geminiSession | Reconnecting | Chunks dropped | Brief lost audio |
| Mongo save in `queueWrite` | DB blip | Log; chain continues | Possible missing turns if process dies before retry |
| WS close flush | Save failure | Log | Last partial utterance may be lost |
| `endInterview` / video upload | Upload or API fail | Client still ends locally; server may lack video | Analysis may run without video |
| BullMQ processors | AI/JSON/PDF errors | Retry 5× then fail job | Delayed/missing analysis; check worker logs |
| Resume analysis quota | Subscription limit | Assert fails in processor | Application stuck without scores |
| Razorpay webhook bad signature | Spoof/wrong secret | Reject | Subscription/payment state not updated |
| SES send | AWS misconfig | Worker job fails/retries | No email; OTP flow broken |
| S3 upload middleware | Missing env | 500 with storage status | Upload UI error |
| Auth JWT | Bad/expired token | 401/403 | Forced re-login |
| Early wrap by model | Model says goodbye early | `[KEEP_GOING]` injected | Candidate hears another question (good) |
| Candidate asks for coding early | Speech regex | Cue + KEEP_GOING | Model explains coding comes later |

### Fragile spots / past bugs encoded in the design

1. **HTTP-before-WS contract** — Redis miss is fatal. TTL 3h; long lunch breaks can expire context mid-prep.
2. **Model wants to end early** — `isEarlyWrapSpeech` + KEEP_GOING; still imperfect NLP.
3. **Stage vs tools** — `tools: undefined` but tool-call handler remains; model may still emit tool calls from prior prompt eras.
4. **Dual Gemini clients** — Live in NewInterview; JSON/TTS in `vertexGemini.service.js`. Different env defaults can confuse debugging.
5. **Interview type naming** — schema enums vs runtime `general` / `skill_based` / `coding` branches in processors; know which path your interview actually uses.
6. **Startup catch without exit** — easy to miss in deployment.
7. **Logout does not revoke JWT** — stolen token works until expiry (7d hardcoded in `generateToken`).
8. **Talent pool notify is sync from Jobs**, not the removed BullMQ queue — do not look for `talent-pool-notify` workers.

---

# 5. “IF YOU WANT TO CHANGE X”

| Goal | Touch first | Also affects |
|------|-------------|--------------|
| Change verbal/code time split | `getVerbalMinutes` in `NewInterview.controller.js` | Prewarm timing `codePrewarmAt`; prompts that mention minutes |
| Change wrap threshold (now 2 min) | `MIN_MINUTES_FOR_CODE_REVIEW` | `maybeSendWrapUp`, CR handoff time guard |
| Change stage transition triggers | `maybeAdvanceStage`, `enterCodeStage`, 15s timer | Client `stage` UI; system instructions |
| Change Gemini Live model/voice | `openGeminiLive` config in NewInterview | Latency/cost; reconnect behavior |
| Change verbal/code *prompt* | `buildVerbalSystemInstruction` / `buildCodeSystemInstruction` | KEEP_GOING / STAGE_CODE / TIME cue texts must stay consistent |
| Add a new interview type | `Interview` model enum + NewInterview stage gates + `deriveInterviewPassOutcome` + mentor policy + mail copy | Client interview UI; scheduling |
| Change reconnect policy | `MAX_LIVE_RECONNECTS`, backoff in `openGeminiLive` onclose | Client connection badge |
| Swap Redis for something else | `Connection.js`, `queues.js`, `worker.js`, NewInterview `contextCacheKey` SET/GET | BullMQ hard-depends on Redis semantics (`maxRetriesPerRequest: null`) |
| Change context TTL | `CONTEXT_TTL_SECONDS` | Long prep flows |
| Change analysis models | `vertexModels.config.js` + callers | Cost/quality; health ping model |
| Change resume JSON shape | `resumeJsonSchemas.config.js` + AiResumeAnalyser | ApplicationAnalysis schema |
| Change pass thresholds | `mentorAnalysis.constants.js` | Mentor enqueue + job decisions |
| Change job decision emails | `jobInterviewDecision.service.js` + `mail.service.js` | Candidate inbox |
| Add a new email type | `mail.service.js` + `worker.js` email switch + `emailQueue.add` call site | SES templates |
| Change subscription limits | `subscriptionPlans.js` + `subscription.service.js` | Middleware gates; processors quota |
| Change Razorpay plans | env plan IDs + `subscriptionPlans.js` + `razorpay.service.js` | Checkout + webhooks |
| Change auth token lifetime | `generateToken.utils.js` (`expiresIn`) | All clients |
| Add REST endpoint | module `*.routes.js` + controller + maybe `routes/index.js` | Auth/role middleware |
| Change CORS | `app.js` `corsOrigins` | Browser clients |
| Change webhook mounting | `app.js` raw body route **before** `express.json` | Signature verify breaks if order wrong |
| Disable code review | schedule non-coding `interviewType` or set `codeReviewCount` 0 in AiSettings | NewInterview skips code path |
| Change fallback buggy code | `FALLBACK_CODE_TASK` constant | Seen when Vertex times out |
| Change STT commit rules | `handleLiveMessage` turnComplete + `isUsableSpokenText` | Transcript quality for analysis |
| Change final analysis prompt/schema | `AiInterviewConversation.js` | Recruiter report UI |
| Change mentor report shape | `AiCandidateMentorAnalysis.service.js` + `mentorReportNormalize.utils.js` + Interview schema | Candidate mentor UI + payments unlock |

---

# Closing notes for the new owner

1. **Own `NewInterview.controller.js` first.** Everything else is familiar Express + queues. This file is the product differentiator and the largest source of production incidents.
2. **Always reproduce with Redis + Mongo + GCP credentials locally.** Without Redis, WS dies. Without Vertex, Live connect fails. Without SES, OTP appears broken on the frontend.
3. **Prefer logging with the `[NewInterview]` prefix** already in the file — stage/tick/CR logs are how you debug “why didn’t code appear?”
4. **Do not “simplify away” KEEP_GOING / TIME_STATUS / ordered save chains** without a replacement for early wrap and write races.
5. **`api/index.js` is not a full server.** Workers and WebSockets expect the `Server.js` long-running process (e.g. EC2/Docker).

When in doubt, trace one token end-to-end: HTTP details → Redis GET → WS → Gemini onopen → one mic-chunk → one turnComplete → Mongo turns → End → `finalAnalysisQueue` → Interview.aiAnalysis. That single path teaches more than any diagram.

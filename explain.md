# Plavist Interview System — Full Architecture Guide

This document explains **everything** about how interviews work in Plavist — from sending a link to assessing a candidate after pass or fail. Written in simple language so anyone can follow it.

---

## The Big Picture (Like Explaining to a 5-Year-Old)

Imagine Plavist is a school gatekeeper. Before you enter the "best students club," you talk to a smart robot teacher (the AI interviewer).

1. **You get a special link** (like a ticket to the interview room).
2. **You click the link** and the robot says hello and asks **Question 1**.
3. **You answer** by typing or speaking.
4. The robot **listens**, gives a **small friendly comment**, and asks **Question 2**.
5. This repeats until about **5 questions** are done.
6. **You click "End Interview"** when the robot says you're finished.
7. **Behind the scenes**, another smart AI reads the whole conversation and decides if you **passed or failed**.
8. **You get an email** with the result, and sometimes a detailed mentor report.

The robot **never uses a fixed list of questions anymore**. Every interview gets **fresh, unique questions** made just for that candidate.

---

## Three Types of Interviews

| Type | Who takes it | What it checks | Difficulty |
|------|--------------|----------------|------------|
| **General** (`general`) | Every new candidate on Plavist | Behavior, communication, ownership, teamwork | Medium-high — screening level |
| **Skill-based** (`skill_based`) | Candidates who passed general | Real technical skills and project experience | Scales with experience (entry → senior) |
| **Job-specific** (`job_specific`) | Candidates applying to a company job | Fit for that exact role | High — tied to job description |

**Goal of the platform:** Only the **top 10–20%** of candidates should pass. Interviews stay challenging even if someone gives a weak answer.

---

## End-to-End Journey (Step by Step)

### Phase 1 — Interview Gets Created

Different paths create different interview types:

#### A) General Interview
- **When:** Candidate completes their profile.
- **File:** `src/services/createGeneralInterview.service.js`
- **Function:** `createGeneralInterviewForCandidate(candidateId)`
- **What happens:**
  1. Creates an `Interview` document with `interviewType: "general"`, `status: "pending"`.
  2. Saves link token on candidate's `generalInterview.interviewId`.
  3. Sends email with link: `/interview/{token}`.

#### B) Skill Interview
- **When:** Candidate passed general and clicks "Start Skill Interview."
- **Files:**
  - Controller: `src/modules/interview/Interview.controllers.js` → `startSkillInterview`
  - Service: `src/services/createSkillInterview.service.js`
- **Route:** `POST /interview/skill/start`
- **Rules:** Must pass general first. Retry has 7-day cooldown or paid ₹119 instant retry.

#### C) Job-Specific Interview
- **When:** Recruiter schedules interview for a job application.
- **File:** `src/modules/interview/Interview.controllers.js` → `scheduleInterview`
- **What happens:** Creates interview linked to `applicationId`, `jobId`, `companyId`.

---

### Phase 2 — Candidate Opens the Link

- **Route:** `GET /interview/:token`
- **Controller:** `getInterviewDetailsByToken` in `Interview.controllers.js`
- **Returns:** Interview info, time limit, messages so far, whether it's completed.

**Gates (checks before allowing access):**
- Skill interview blocked if general not passed (`candidateGates.middleware.js`).
- Retry cooldown enforced if failed recently.

---

### Phase 3 — Interview Starts (First Question)

- **Route:** `POST /interview/conversation/:token` (empty body or first call)
- **Controller:** `handleInterviewConversation` in `Interview.controllers.js`

**What happens inside:**

```
Candidate opens page
    ↓
Frontend calls POST /interview/conversation/:token
    ↓
Interview status is "pending"
    ↓
Status → "in_progress", startedAt = now
    ↓
Load candidate profile (skills, experience, work history, education)
    ↓
Call generateInterviewGreeting() in AiInterviewConversation.js
    ↓
AI generates UNIQUE Question 1 (not from any bank)
    ↓
Save AI message to InterviewConversation collection
    ↓
Return greeting + question to frontend (optional TTS audio)
```

---

### Phase 4 — Each Answer Turn (The Main Loop)

Every time the candidate sends an answer:

```
1. Save candidate answer to InterviewConversation
2. Parse conversation state (how many questions asked, follow-ups, etc.)
3. Decide next action (rules, NOT the LLM):
   - followup → ask clarifying question on same topic
   - next_question → generate brand new main question
   - prompt_end → tell candidate to click End Interview
4. Score the answer (relevance, depth, clarity, overall)
5. Generate AI response (feedback + next question OR follow-up)
6. Save AI message with evaluation scores
7. Return response to frontend
```

**Important rule:** Weak answers do **NOT** make the next question easier. Difficulty stays fixed per interview type.

---

### Phase 5 — Candidate Ends Interview

- **Route:** `POST /interview/end/:token`
- **Controller:** `endInterview` in `Interview.controllers.js`
- **What happens:**
  1. Status → `"completed"`
  2. Job queued: `ai-final-analysis-queue`
  3. Completion email sent

---

### Phase 6 — Final Analysis (Background Job)

- **File:** `src/helpers/jobProcessors.js` → `processFinalAnalysis`
- **AI service:** `generateConversationAnalysis()` in `AiInterviewConversation.js`
- **Model:** `VERTEX_ANALYSIS_MODEL` (heavier model for final report)

**Scores produced (0–100):**
- overallScore
- communicationScore
- technicalScore
- matchScore

**Pass/fail thresholds** (`src/helpers/mentorAnalysis.constants.js`):
- General pass: **≥ 60**
- Skill pass (technical): **≥ 65**
- Job pass: **≥ 70** (+ resume match rules)

**After analysis, candidate record updated:**
- General: `candidate.generalInterview.status` = passed/failed
- Skill: new entry in `candidate.skillInterviews[]`
- Job: application status updated via `jobInterviewDecision.service.js`

**Emails sent:**
- Pass/fail emails via `mail.service.js`
- Mentor analysis email when ready

---

### Phase 7 — Mentor Analysis (Optional Paid Report)

- **File:** `src/services/AiCandidateMentorAnalysis.service.js`
- **Model:** `VERTEX_ANALYSIS_MODEL` with Google Search grounding
- **Pricing:** General unlock ₹20, Skill unlock ₹50 (see `Payments.controllers.js`)

---

## How Questions Are Generated (No Question Bank)

### Old way (removed)
Static lists in `interviewQuestionBank.js` — same questions for everyone. **This caused repeated questions.**

### New way (current)
Every main question is created fresh by AI at runtime.

**Key files:**
| File | Role |
|------|------|
| `src/services/AiInterviewConversation.js` | Main brain for live interview |
| `src/config/interviewPrompts.config.js` | World-class interviewer prompts + difficulty rules |
| `src/utils/interviewState.utils.js` | Duplicate detection + flow decisions |

### Question 1 (Greeting)
- Function: `generateInterviewGreeting()`
- Calls: `generateUniqueMainQuestion()` with questionNumber = 1
- Uses candidate skills, work experience, education, interview type
- Wraps question in friendly hello message

### Questions 2–5 (After each answer)
- Function: `generateNextInterviewMessage()`
- Flow decision first (`resolveInterviewAction` — pure code rules)
- If `next_question`:
  1. `generateUniqueMainQuestion()` creates fresh question
  2. `buildNextQuestionTransition()` adds brief feedback + question
- If `followup`: `buildFollowUpQuestion()` on same topic (max 1 follow-up per question by default)

### How we prevent repeats (same interview session)
1. **Prompt:** AI told all prior questions — must not repeat
2. **Thematic slots:** Each question number has a different focus area (motivation, ownership, collaboration, etc.)
3. **Similarity check:** `isDuplicateQuestion()` compares word overlap (Jaccard similarity)
4. **Retry loop:** Up to 3 regeneration attempts if duplicate detected
5. **Dedupe pool:** Includes all main questions AND follow-ups from current session

---

## How Answers Are Assessed

### Per-turn scoring (during interview)
- **File:** `AiInterviewConversation.js` → `scoreCandidateAnswer()`
- **Default:** Fast heuristics (`heuristicAnswerScore.utils.js`) — word count, substance checks
- **Optional:** LLM scoring if `INTERVIEW_LLM_SCORING=true` in env

**Scores (0–10 each):**
- relevance — did they answer the question?
- depth — specific examples?
- clarity — easy to understand?
- overall — holistic quality

Scores are saved on each AI message in `InterviewConversation.messages[].evaluation`.

### Final scoring (after interview ends)
- **Function:** `generateConversationAnalysis()`
- **Model:** `VERTEX_ANALYSIS_MODEL`
- Reads full transcript + per-turn evaluations
- Returns 0–100 scores and hire recommendation

---

## How the AI Responds to Candidates

| Situation | AI behavior |
|-----------|-------------|
| Good answer | Brief positive acknowledgment → next planned question |
| Weak answer | Encouraging acknowledgment → **same difficulty** next question OR one follow-up |
| Skip request ("next question") | Acknowledges skip → moves on |
| Last question answered | Prompts to click "End Interview" |
| Time limit exceeded | HTTP 410 error |

**The AI never says:**
- Numeric scores out loud
- "You're struggling"
- "Unfortunately..."

---

## AI Models Used

All AI runs on **Google Vertex AI (Gemini)** via `src/services/vertexGemini.service.js`.

Configured in `src/config/vertexModels.config.js`:

| Env variable | Default model | Used for |
|--------------|---------------|----------|
| `VERTEX_GEMINI_FAST_MODEL` | `gemini-2.5-flash-lite` | Live interview turns (questions, follow-ups, transitions) |
| `VERTEX_GEMINI_MODEL` | `gemini-2.5-flash` | General text/JSON tasks |
| `VERTEX_GEMINI_ANALYSIS_MODEL` | `gemini-2.5-flash` | Final interview analysis, mentor reports |
| `VERTEX_GEMINI_TTS_MODEL` | `gemini-2.5-flash-tts` | Text-to-speech for interview audio |

**Feature flags (env):**
| Flag | Default | Effect |
|------|---------|--------|
| `INTERVIEW_POLISH_SPOKEN` | `false` | Extra LLM pass to polish spoken lines |
| `INTERVIEW_LLM_SCORING` | `false` | LLM scores every answer (slower but richer) |

---

## File Map — Interview Stack

```
src/
├── modules/interview/
│   ├── Interview.controllers.js   ← ONE controller for all interview conversation
│   └── Interview.routes.js        ← All interview HTTP routes
│
├── services/
│   ├── AiInterviewConversation.js ← Question gen, scoring, final analysis
│   ├── createGeneralInterview.service.js  ← Create/restart general interview
│   ├── createSkillInterview.service.js    ← Create skill interview
│   ├── AiCandidateMentorAnalysis.service.js ← Paid mentor report
│   ├── jobInterviewDecision.service.js    ← Job interview pass/fail logic
│   └── vertexGemini.service.js            ← All Gemini API calls
│
├── config/
│   ├── interviewPrompts.config.js  ← World-class prompts + difficulty rails
│   ├── interviewQuestionBank.js    ← Only UI helper text (end message, skip ack)
│   └── vertexModels.config.js      ← Model names + feature flags
│
├── utils/
│   └── interviewState.utils.js     ← Flow rules, duplicate detection, state parsing
│
├── helpers/
│   ├── jobProcessors.js            ← Background: final analysis + pass/fail updates
│   └── mentorAnalysis.constants.js ← Pass score thresholds
│
├── models/
│   ├── Interview.js                ← Interview document (token, type, status, scores)
│   ├── InterviewConversation.js    ← All messages + evaluations
│   └── Candidate.js                ← generalInterview, skillInterviews, retry credits
│
└── modules/payments/
    └── Payments.controllers.js     ← Retry pricing (₹99 general, ₹119 skill)
```

---

## API Routes Cheat Sheet

| Method | Route | Purpose |
|--------|-------|---------|
| GET | `/interview/:token` | Get interview details |
| POST | `/interview/conversation/:token` | Start interview OR send answer |
| POST | `/interview/end/:token` | End and submit interview |
| POST | `/interview/tts/:token` | Get audio for text |
| POST | `/interview/general/start` | Start/retry general interview |
| POST | `/interview/skill/start` | Start skill interview |
| GET | `/payments/general-retry/pricing` | General retry price |
| POST | `/payments/general-retry/order` | Pay for instant general retry |
| GET | `/payments/skill-retry/pricing` | Skill retry price |
| POST | `/payments/skill-retry/order` | Pay for instant skill retry |

---

## Interview Flow Diagram

```mermaid
flowchart TD
  create[InterviewCreated] --> link[CandidateGetsLink]
  link --> open[OpensInterviewPage]
  open --> start[POST conversation token]
  start --> q1[AI generates unique Q1]
  q1 --> answer[Candidate answers]
  answer --> score[Score answer]
  score --> decide{Next action?}
  decide -->|followup| fu[Follow-up on same topic]
  decide -->|next| gen[Generate unique next question]
  decide -->|end prompt| prompt[Ask to click End Interview]
  fu --> answer
  gen --> answer
  prompt --> endBtn[Candidate clicks End]
  endBtn --> endAPI[POST end token]
  endAPI --> queue[Queue final analysis job]
  queue --> analyze[generateConversationAnalysis]
  analyze --> passfail{Pass or fail?}
  passfail -->|pass| passEmail[Pass email + next steps]
  passfail -->|fail| failEmail[Fail email + retry info]
  analyze --> mentor[Optional mentor analysis]
```

---

## Difficulty Rules by Interview Type

Defined in `interviewPrompts.config.js` → `getInterviewDifficultyProfile()`:

### General Interview
- **Rigor:** Medium-high (screening grade)
- **Topics:** Ownership, communication, learning, pressure, teamwork
- **Does NOT get easier** if candidate answers poorly

### Skill Interview
- **Rigor:** Scales with `candidate.experienceLevel`
  - internship → medium
  - entry-level → medium-high
  - associate/mid → high
  - senior → very high
- **Topics:** Real projects, debugging, trade-offs, technical depth

### Job Interview
- **Rigor:** High
- **Topics:** Role fit, relevant projects, job skills, team communication

---

## Retry and Payment Flow

| Interview | Free retry wait | Paid instant retry |
|-----------|-----------------|-------------------|
| General | 3 days after fail | ₹99 |
| Skill | 7 days after fail | ₹119 |

**Files:**
- Pricing: `Payments.controllers.js`
- Credits stored on: `candidate.generalRetryCredits`, `candidate.skillRetryCredits`
- Retry start: `restartGeneralInterviewForCandidate()` / `createSkillInterviewForCandidate()`

---

## Data Stored During Interview

### Interview document (`Interview` model)
- `token` — secret link ID
- `interviewType` — general | skill_based | job_specific
- `status` — pending → in_progress → completed → analyzed
- `questionsAsked` — count of main questions
- `startedAt`, `completedAt`, `timeLimitMinutes`
- `aiAnalysis` — final scores after background job

### Conversation document (`InterviewConversation` model)
Each message:
```json
{
  "role": "ai" | "candidate",
  "content": "spoken text",
  "type": "question" | "followup" | "answer" | "feedback",
  "evaluation": { "relevance": 7, "depth": 6, "clarity": 8, "overall": 7 },
  "decision": { "action": "next_question", "reasoning": "..." }
}
```

---

## Safeguards and Failure Handling

| Issue | What happens |
|-------|--------------|
| Duplicate question generated | Regenerate up to 3 times |
| LLM call fails | Fallback generic but unique-ish question |
| TTS fails | Interview continues without audio (non-critical) |
| Time limit exceeded | 410 error — interview blocked |
| Interview already completed | 410 error |
| Empty candidate answer | Treated as low effort → follow-up or move on |

---

## What Changed (Fix for Repeated Questions)

**Before:** `pickQuestionFromBank()` picked from 8 fixed questions per type → same questions every interview.

**After:**
- `generateDynamicMainQuestion()` — AI creates fresh question every time
- `generateUniqueMainQuestion()` — dedupe + retry loop
- `buildNextQuestionTransition()` — feedback + next unique question
- Candidate resume/skills/experience fed into every generation call
- Thematic focus rotates per question slot to reduce overlap

---

## Quick Reference — Which Function Does What

| Function | File | When called |
|----------|------|-------------|
| `handleInterviewConversation` | Interview.controllers.js | Every HTTP turn |
| `generateInterviewGreeting` | AiInterviewConversation.js | Interview start |
| `generateNextInterviewMessage` | AiInterviewConversation.js | Each answer |
| `generateUniqueMainQuestion` | AiInterviewConversation.js | New main question |
| `resolveInterviewAction` | interviewState.utils.js | Decide followup/next/end |
| `scoreCandidateAnswer` | AiInterviewConversation.js | Score each answer |
| `generateConversationAnalysis` | AiInterviewConversation.js | After interview ends |
| `processFinalAnalysis` | jobProcessors.js | Background worker |
| `generateCandidateMentorAnalysis` | AiCandidateMentorAnalysis.service.js | Mentor report |

---

## Summary

Plavist interviews are a **pipeline**:

1. **Create** interview + send link
2. **Start** → AI generates unique Question 1 from candidate profile
3. **Loop** → answer → score → feedback → unique next question
4. **End** → candidate submits
5. **Analyze** → heavy AI model scores full interview
6. **Decide** → pass/fail + emails + optional mentor report

One controller (`handleInterviewConversation`) handles all live questioning. One service (`AiInterviewConversation.js`) handles all AI generation. No question bank. Every interview is unique.

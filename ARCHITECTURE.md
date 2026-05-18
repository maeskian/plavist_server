# Plavist Backend Architecture

AI-powered hiring platform API. Recruiters use role `admin`. Candidates use role `candidate`.

## Flow (ASCII)

```
RECRUITER                          CANDIDATE
─────────                          ─────────
register (admin)                   register (candidate)
    │                                  │ PROFILE_INCOMPLETE
create company                           │
    │                              complete profile
post job (published)                     │ PROFILE_COMPLETE
    │                              general interview (pass >= 60)
notify talent pool ──────────────────────┤
    │                              skill interview (pass >= 65)
    │                                  │ TALENT_POOL_READY
    │                              browse jobs / apply (pending)
review applications                      │
shortlist → job interview                │
    │                              job AI interview
    │                              decision: score>=70 AND resume>=70
    └──────── offer / rejection email ───┘
```

## Status flows

### Candidate `profileStatus`

```
PROFILE_INCOMPLETE → PROFILE_COMPLETE → TALENT_POOL_READY
```

| Status | Can see jobs | Can apply | Notes |
|--------|--------------|-----------|-------|
| PROFILE_INCOMPLETE | No | No | After register |
| PROFILE_COMPLETE | No | No | Profile filled; general interview invited |
| TALENT_POOL_READY | Yes | Yes | Skill interview passed |

### Application `status`

| Value | Spec alias |
|-------|------------|
| pending | PENDING_REVIEW |
| shortlisted | SHORTLISTED |
| ai_interview_scheduled | Interview scheduled |
| ai_interview_complete | Interview done, pending decision |
| accepted | PASS (offer sent) |
| rejected | FAIL (report email) |

### General / skill interview

- General pass: `overallScore >= 60`; fail → retry after **3 days**
- Skill pass: `technicalScore >= 65`; fail → retry after **7 days**
- Skill interview locked until general **passed**

### Job interview decision (strict)

```
PASS if overallScore >= 70 AND jobMatchScore >= 70 → accepted + offer email
FAIL otherwise → rejected + analysis report link
```

## API response format

```json
{ "success": true, "message": "...", "data": {}, "error": null }
```

## Endpoint summary (MVP)

| Method | Path | Role | Purpose |
|--------|------|------|---------|
| POST | /api/auth/register | public | Register |
| POST | /api/auth/login | public | Login |
| POST | /api/company/ | admin | Create company |
| POST | /api/jobs/create | admin | Create job (default published) |
| POST | /api/jobs/create/ai | admin | AI job description |
| GET | /api/jobs/ | optional/candidate* | List published jobs |
| POST | /api/candidates/create | candidate | Create profile |
| PATCH | /api/candidates/* | candidate | Update profile sections |
| GET | /api/interview/:token | candidate | Interview session |
| POST | /api/interview/conversation/:token | candidate | AI Q&A |
| POST | /api/interview/skill/start | candidate | Start skill interview |
| POST | /api/application/apply | candidate** | Apply to job |
| GET | /api/application/job/:jobId | admin | Applications + filters |
| PUT | /api/application/:id/shortlist | admin | Shortlist + schedule interview |
| GET | /api/application/:id/report | candidate/admin | Analysis report |

\* Candidates require `TALENT_POOL_READY`  
\*\* Same gate

## Email triggers

| Event | Email |
|-------|-------|
| Job published (skill match) | New job match |
| Profile complete | General interview invite |
| General pass | Pass + skill unlock |
| General fail | Retry in 3 days |
| Skill pass | Talent pool welcome |
| Skill fail | Retry in 7 days |
| Application submitted | Application received |
| Shortlisted | Interview scheduled for [Job] |
| Job interview PASS | Offer |
| Job interview FAIL | Feedback + report link |

## AI decision points

| Stage | Rule |
|-------|------|
| Resume vs job | Scores stored 0–100 (informational for recruiter) |
| General | Pass if overall >= 60 |
| Skill | Pass if technical >= 65 |
| Job interview | Pass if overall >= 70 AND resume match >= 70 |

## Key files

- Gates: `src/middlewares/candidateGates.middleware.js`
- Profile status: `src/utils/candidateProfileStatus.utils.js`
- Processors: `src/helpers/jobProcessors.js`
- Decision: `src/services/jobInterviewDecision.service.js`
- Emails: `src/services/mail.service.js`

## Testing checklist (curl)

Base: `http://localhost:5000/api`  
Token: `Authorization: Bearer <JWT>`

### 1. Recruiter onboarding

```bash
curl -X POST $BASE/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Recruiter","email":"rec@test.com","password":"pass12345","role":"admin"}'

curl -X POST $BASE/auth/login -H "Content-Type: application/json" \
  -d '{"email":"rec@test.com","password":"pass12345"}'

curl -X POST $BASE/company/ -H "Authorization: Bearer $TOKEN" \
  -F 'name=Acme' -F 'description=Tech' -F 'industry=IT' -F 'size=11-50'

curl -X POST $BASE/jobs/create -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Backend Dev","description":"Node.js role","skills":["nodejs"],"status":"published"}'
```

### 2. Candidate onboarding

```bash
curl -X POST $BASE/auth/register -H "Content-Type: application/json" \
  -d '{"name":"Cand","email":"cand@test.com","password":"pass12345","role":"candidate"}'

curl -X POST $BASE/candidates/create -H "Authorization: Bearer $CTOKEN" \
  -H "Content-Type: application/json" \
  -d '{"contactPhone":"1","contactEmail":"cand@test.com","experienceLevel":"mid-level","skills":["nodejs"]}'

# PATCH resume, education, work-experience until profileStatus PROFILE_COMPLETE
# Complete general interview via /interview/:token + /conversation/:token
# POST /interview/skill/start then complete skill interview
# Verify GET /jobs returns 200 only when TALENT_POOL_READY
```

### 3. Apply and hire

```bash
curl -X POST $BASE/application/apply -H "Authorization: Bearer $CTOKEN" \
  -F "jobId=<JOB_ID>" -F "resume=@resume.pdf"

curl -X PUT $BASE/application/<APP_ID>/shortlist -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"scheduledAt":"2026-06-01T10:00:00Z"}'

# Complete job interview; verify accepted/rejected + emails
curl $BASE/application/<APP_ID>/report -H "Authorization: Bearer $CTOKEN"
```

### 4. Gate checks

- `GET /jobs` as candidate before talent pool → **403**
- `POST /application/apply` before talent pool → **403**
- `POST /interview/skill/start` before general pass → **403**

---

## Subscriptions & payments (Razorpay, India)

### Recruiter plans (per company / month)

| Plan | Price (INR) | Active jobs | Applications / month | AI job interviews | Talent pool emails |
|------|-------------|-------------|----------------------|-------------------|-------------------|
| **Starter** (free) | ₹0 | 1 | 20 | No | No |
| **Growth** | ₹1,999 | 5 | 200 | Yes | Yes |
| **Scale** | ₹4,999 | 50 | 2,000 | Yes | Yes |

New companies get **Starter** automatically on company create.

### Candidate one-time

| Product | Price | Purpose |
|---------|-------|---------|
| Skill interview retry | **₹119** | Skip 7-day cooldown after failed skill interview |

### Environment variables

```env
RAZORPAY_KEY_ID=rzp_test_xxxx
RAZORPAY_KEY_SECRET=xxxx
RAZORPAY_WEBHOOK_SECRET=whsec_xxxx   # optional, for /api/payments/webhook/razorpay
```

### Subscription API

| Method | Path | Role | Purpose |
|--------|------|------|---------|
| GET | `/api/subscriptions/plans` | public | List plans + limits |
| GET | `/api/subscriptions/me` | admin | Current plan + usage |
| GET | `/api/subscriptions/usage` | admin | Usage vs limits |
| POST | `/api/subscriptions/upgrade/order` | admin | Create Razorpay order (`{ planId: "growth" \| "scale" }`) |
| POST | `/api/subscriptions/upgrade/verify` | admin | Verify payment + activate 30 days |

### Candidate payment API

| Method | Path | Role | Purpose |
|--------|------|------|---------|
| GET | `/api/payments/skill-retry/pricing` | public | ₹119 retry info + `keyId` |
| POST | `/api/payments/skill-retry/order` | candidate | Create Razorpay order |
| POST | `/api/payments/skill-retry/verify` | candidate | Verify + add `skillRetryCredits` |
| POST | `/api/payments/webhook/razorpay` | Razorpay | Webhook (raw body) |

### Frontend Razorpay checkout flow

1. Call `upgrade/order` or `skill-retry/order` → get `orderId`, `amount`, `keyId`
2. Open Razorpay checkout with those values
3. On success, POST `verify` with `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`

### Limit enforcement

- **Post job**: `requireActiveJobSlot` on `POST /jobs/create` and publishing via `PUT /jobs/:id`
- **Review applications**: monthly cap on `GET /application/company`, `/job/:jobId`, `/:applicationId`
- **Shortlist + AI interview**: requires Growth+ (`requireAiJobInterviews`)
- **Talent pool emails on publish**: Growth+ only
- **Skill retry**: `skillRetryCredits` consumed in `createSkillInterviewForCandidate`

### Subscription testing (curl)

```bash
# List plans
curl $BASE/subscriptions/plans

# Recruiter upgrade (after login + company)
curl -X POST $BASE/subscriptions/upgrade/order -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"planId":"growth"}'

# After Razorpay checkout:
curl -X POST $BASE/subscriptions/upgrade/verify -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"razorpay_order_id":"order_xxx","razorpay_payment_id":"pay_xxx","razorpay_signature":"sig","planId":"growth"}'

# Candidate skill retry
curl -X POST $BASE/payments/skill-retry/order -H "Authorization: Bearer $CTOKEN"
curl -X POST $BASE/payments/skill-retry/verify -H "Authorization: Bearer $CTOKEN" \
  -H "Content-Type: application/json" \
  -d '{"razorpay_order_id":"order_xxx","razorpay_payment_id":"pay_xxx","razorpay_signature":"sig"}'
```

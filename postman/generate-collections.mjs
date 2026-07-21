/**
 * Generates three Postman Collection v2.1 files for Candidate, Admin, Super Admin.
 * Run: node postman/generate-collections.mjs
 */
import { writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

const SCHEMA =
  "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";

const TOKEN_SCRIPT = `const json = pm.response.json();
if (json?.data?.token) {
  pm.collectionVariables.set("token", json.data.token);
  console.log("Token saved to collection variable");
}
if (json?.data?.user?._id) {
  pm.collectionVariables.set("userId", json.data.user._id);
}
if (json?.data?.user?.role) {
  pm.collectionVariables.set("role", json.data.user.role);
}`;

const bearerAuth = {
  type: "bearer",
  bearer: [{ key: "token", value: "{{token}}", type: "string" }],
};

function hdr(extra = []) {
  return [
    { key: "Accept", value: "application/json" },
    ...extra,
  ];
}

function jsonBody(obj) {
  return {
    mode: "raw",
    raw: JSON.stringify(obj, null, 2),
    options: { raw: { language: "json" } },
  };
}

function formBody(fields) {
  return {
    mode: "formdata",
    formdata: fields.map((f) =>
      f.type === "file"
        ? { key: f.key, type: "file", src: f.src || [], description: f.description || "" }
        : {
            key: f.key,
            value: f.value ?? "",
            type: "text",
            description: f.description || "",
          },
    ),
  };
}

function url(path, query = []) {
  const pathParts = path.replace(/^\//, "").split("/").filter(Boolean);
  const q = query.map((qItem) =>
    typeof qItem === "string"
      ? { key: qItem, value: `{{${qItem}}}`, disabled: false }
      : {
          key: qItem.key,
          value: qItem.value ?? "",
          disabled: qItem.disabled ?? false,
          description: qItem.description || "",
        },
  );
  return {
    raw: `{{baseUrl}}/api/${pathParts.join("/")}${q.length ? "?" + q.map((x) => `${x.key}=${x.value}`).join("&") : ""}`,
    host: ["{{baseUrl}}"],
    path: ["api", ...pathParts],
    ...(q.length ? { query: q } : {}),
  };
}

function req(name, method, path, opts = {}) {
  const {
    body,
    query,
    auth,
    description = "",
    event,
    noAuth = false,
  } = opts;
  const item = {
    name,
    request: {
      method,
      header: hdr(
        body?.mode === "raw"
          ? [{ key: "Content-Type", value: "application/json" }]
          : [],
      ),
      url: url(path, query),
      description,
    },
    response: [],
  };
  if (body) item.request.body = body;
  if (noAuth) item.request.auth = { type: "noauth" };
  else if (auth) item.request.auth = auth;
  if (event) item.event = event;
  return item;
}

function folder(name, items, description = "") {
  return { name, item: items, description };
}

function loginFolder(roleHint) {
  const emailByRole = {
    candidate: "candidate@example.com",
    admin: "admin@example.com",
    "super-admin": "superadmin@example.com",
  };
  const nameByRole = {
    candidate: "Jane Candidate",
    admin: "Alex Admin",
    "super-admin": "Sam SuperAdmin",
  };
  const email = emailByRole[roleHint];
  const items = [];

  // Public register only accepts candidate | admin (super-admin is usually seeded).
  if (roleHint !== "super-admin") {
    items.push(
      req("Register", "POST", "auth/register", {
        noAuth: true,
        description: `Register as ${roleHint}. Then verify email with OTP before login.`,
        body: jsonBody({
          name: nameByRole[roleHint],
          email,
          password: "Secret123!",
          role: roleHint,
        }),
      }),
      req("Verify Email", "POST", "auth/verify-email", {
        noAuth: true,
        body: jsonBody({ email, otp: "123456", role: roleHint }),
      }),
      req("Resend OTP", "POST", "auth/resend-otp", {
        noAuth: true,
        body: jsonBody({ email, role: roleHint }),
      }),
    );
  }

  items.push(
    {
      name: "Login (saves token)",
      event: [
        {
          listen: "test",
          script: {
            type: "text/javascript",
            exec: TOKEN_SCRIPT.split("\n"),
          },
        },
      ],
      request: {
        method: "POST",
        header: hdr([{ key: "Content-Type", value: "application/json" }]),
        auth: { type: "noauth" },
        body: jsonBody({ email, password: "Secret123!" }),
        url: url("auth/login"),
        description:
          roleHint === "super-admin"
            ? "Use a seeded super-admin account. Saves data.token to {{token}} automatically."
            : "Logs in and automatically saves data.token to collection variable {{token}}. All other requests use Bearer {{token}}.",
      },
      response: [],
    },
    req("Forgot Password", "POST", "auth/forgot-password", {
      noAuth: true,
      body: jsonBody({ email }),
    }),
    req("Reset Password", "POST", "auth/reset-password", {
      noAuth: true,
      body: jsonBody({
        email,
        otp: "123456",
        newPassword: "NewSecret123!",
      }),
    }),
    req("Logout", "POST", "auth/logout", {
      description: "Requires Bearer token.",
    }),
  );

  return folder("Auth", items);
}

function usersMeFolder() {
  return folder("Users (Me)", [
    req("Get My Profile", "GET", "users/me"),
    req("Update My Profile", "PUT", "users/me", {
      body: jsonBody({
        name: "Updated Name",
        email: "updated@example.com",
        profileImage: "https://example.com/avatar.png",
      }),
    }),
    req("Delete My Account", "DELETE", "users/me"),
  ]);
}

function storageFolder() {
  return folder("Storage", [
    req("Get Download URL", "GET", "storage/download-url", {
      query: [
        { key: "ref", value: "{{fileRef}}", description: "Stored file ref/key" },
      ],
    }),
  ]);
}

function skillsFolder() {
  return folder("Skills (Public)", [
    req("List Skills", "GET", "skills", {
      noAuth: true,
      query: [
        { key: "search", value: "react", disabled: false },
        { key: "limit", value: "50", disabled: false },
      ],
    }),
  ]);
}

/* ===================== CANDIDATE ===================== */
function candidateCollection() {
  return {
    info: {
      name: "Plavist — Candidate",
      description:
        "All Candidate-role APIs for Plavist server.\n\n1. Run Auth → Login (saves token automatically)\n2. Replace path variables (jobId, interviewToken, etc.)\n3. baseUrl defaults to http://localhost:8001",
      schema: SCHEMA,
    },
    auth: bearerAuth,
    variable: [
      { key: "baseUrl", value: "http://localhost:8001" },
      { key: "token", value: "" },
      { key: "userId", value: "" },
      { key: "role", value: "candidate" },
      { key: "companyId", value: "COMPANY_ID_HERE" },
      { key: "jobId", value: "JOB_ID_HERE" },
      { key: "applicationId", value: "APPLICATION_ID_HERE" },
      { key: "interviewId", value: "INTERVIEW_ID_HERE" },
      { key: "interviewToken", value: "INTERVIEW_TOKEN_HERE" },
      { key: "fileRef", value: "FILE_REF_HERE" },
      { key: "razorpay_order_id", value: "" },
      { key: "razorpay_payment_id", value: "" },
      { key: "razorpay_signature", value: "" },
    ],
    item: [
      loginFolder("candidate"),
      usersMeFolder(),
      skillsFolder(),
      folder("Candidate Profile", [
        req("Create Candidate Profile", "POST", "candidates/create", {
          body: jsonBody({
            contactPhone: "+919876543210",
            contactEmail: "candidate@example.com",
            experienceLevel: "mid-level",
            skills: ["javascript", "react", "node.js"],
            workExperience: [
              {
                company: "Acme Corp",
                title: "Software Engineer",
                startDate: "2022-01-01",
                endDate: "2024-06-01",
                description: "Built web apps",
                currentlyWorking: false,
              },
            ],
            education: [
              {
                institution: "IIT Example",
                degree: "B.Tech",
                field: "Computer Science",
                startDate: "2018-08-01",
                endDate: "2022-05-01",
                gradeType: "cgpa",
                gradeValue: "8.5",
              },
            ],
            socialLinks: [
              {
                platform: "linkedin",
                url: "https://linkedin.com/in/example",
              },
              { platform: "github", url: "https://github.com/example" },
            ],
            experienceYears: { total: 2, relevant: 2 },
          }),
        }),
        req("Get My Profile", "GET", "candidates/me"),
        req("Update Profile", "PATCH", "candidates/profile", {
          body: jsonBody({
            contactPhone: "+919876543210",
            contactEmail: "candidate@example.com",
            skills: ["javascript", "react", "typescript"],
            experienceLevel: "mid-level",
            experienceYears: { total: 3, relevant: 2 },
          }),
        }),
        req("Update Social Links", "PATCH", "candidates/social", {
          body: jsonBody({
            socialLinks: [
              {
                platform: "linkedin",
                url: "https://linkedin.com/in/example",
              },
              { platform: "github", url: "https://github.com/example" },
              { platform: "twitter", url: "https://x.com/example" },
              {
                platform: "personal_website",
                url: "https://example.dev",
              },
            ],
          }),
        }),
        req("Update Work Experience", "PATCH", "candidates/work-experience", {
          body: jsonBody({
            workExperience: [
              {
                company: "Acme Corp",
                title: "Senior Engineer",
                startDate: "2022-01-01",
                endDate: null,
                description: "Leading frontend",
                currentlyWorking: true,
              },
            ],
          }),
        }),
        req("Update Education", "PATCH", "candidates/education", {
          body: jsonBody({
            education: [
              {
                institution: "IIT Example",
                degree: "B.Tech",
                field: "Computer Science",
                startDate: "2018-08-01",
                endDate: "2022-05-01",
                gradeType: "cgpa",
                gradeValue: "8.5",
              },
            ],
          }),
        }),
        req("Upload Resume", "POST", "candidates/resume", {
          body: formBody([
            {
              key: "resume",
              type: "file",
              description: "PDF resume file",
            },
          ]),
        }),
        req("Parse Resume for Profile", "POST", "candidates/resume/parse", {
          body: formBody([
            {
              key: "resume",
              type: "file",
              description: "PDF resume to parse",
            },
          ]),
        }),
        req("Apply Parsed Profile", "POST", "candidates/resume/apply", {
          body: jsonBody({
            contactPhone: "+919876543210",
            contactEmail: "candidate@example.com",
            skills: ["javascript", "react"],
            experienceLevel: "mid-level",
            experienceYears: { total: 2 },
            education: [],
            workExperience: [],
          }),
        }),
        req("Search Colleges", "GET", "candidates/colleges/search", {
          query: [
            { key: "keyword", value: "IIT", description: "Min 2 characters" },
          ],
        }),
        req("Upsert Job Preference", "POST", "candidates/job-preference", {
          body: jsonBody({
            experiencePreference: ["mid-level", "senior-level"],
            workTypePreference: ["full-time", "remote"],
            companySizePreference: ["startup", "mid-size"],
            industryPreference: ["technology", "fintech"],
            locationPreference: ["Bangalore", "Remote"],
          }),
        }),
        req("Delete My Profile", "DELETE", "candidates/me", {
          body: jsonBody({ password: "Secret123!" }),
        }),
      ]),
      folder("Candidate Interviews", [
        req("List My Interviews", "GET", "candidates/interviews"),
        req("Interview Detail", "GET", "candidates/interviews/{{interviewId}}"),
        req(
          "Mentor Analysis",
          "GET",
          "candidates/interviews/{{interviewId}}/mentor-analysis",
        ),
      ]),
      folder("Jobs (Browse)", [
        req("List Jobs", "GET", "jobs", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "skills", value: "react,node", disabled: true },
            { key: "experienceLevel", value: "mid-level", disabled: true },
            { key: "workType", value: "full-time", disabled: true },
            { key: "createdAt", value: "2026-01-01", disabled: true },
          ],
        }),
        req("Get Job By ID", "GET", "jobs/{{jobId}}", { noAuth: true }),
      ]),
      folder("Applications", [
        req("Apply to Job", "POST", "application/apply", {
          body: formBody([
            { key: "jobId", value: "{{jobId}}", description: "Required" },
            {
              key: "coverLetter",
              value: "I am excited to apply for this role.",
            },
            {
              key: "resume",
              type: "file",
              description: "Optional; uses profile resume if omitted",
            },
          ]),
        }),
        req("My Applications", "GET", "application/me", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "status", value: "pending", disabled: true },
          ],
        }),
        req(
          "Application Report",
          "GET",
          "application/{{applicationId}}/report",
        ),
      ]),
      folder("Live Interview Session", [
        req(
          "Get Interview By Token",
          "GET",
          "interview/{{interviewToken}}",
        ),
        req("Upload Interview Video", "POST", "interview/upload/video/{{interviewToken}}", {
          body: formBody([
            { key: "video", type: "file", description: "Video file" },
          ]),
        }),
        req("End Interview", "POST", "interview/end/{{interviewToken}}", {
          body: jsonBody({
            transcript: [
              { role: "ai", text: "Tell me about yourself." },
              {
                role: "user",
                text: "I am a full-stack developer with 3 years of experience.",
              },
            ],
          }),
        }),
        req("Generate TTS Audio", "POST", "interview/tts/{{interviewToken}}", {
          description: "Returns raw audio binary, not JSON.",
          body: jsonBody({
            text: "Hello, welcome to your interview.",
          }),
        }),
        req(
          "Complete Stage",
          "POST",
          "interviews/{{interviewToken}}/stage/complete",
        ),
        req(
          "Interview Detail",
          "GET",
          "interview/detail/{{interviewId}}",
        ),
        req(
          "Interview Transcript",
          "GET",
          "interview/detail/{{interviewId}}/transcript",
        ),
      ]),
      folder("Payments", [
        req("Skill Retry Pricing", "GET", "payments/skill-retry/pricing", {
          noAuth: true,
        }),
        req("Create Skill Retry Order", "POST", "payments/skill-retry/order"),
        req("Verify Skill Retry Payment", "POST", "payments/skill-retry/verify", {
          body: jsonBody({
            razorpay_order_id: "{{razorpay_order_id}}",
            razorpay_payment_id: "{{razorpay_payment_id}}",
            razorpay_signature: "{{razorpay_signature}}",
          }),
        }),
        req("General Retry Pricing", "GET", "payments/general-retry/pricing", {
          noAuth: true,
        }),
        req(
          "Create General Retry Order",
          "POST",
          "payments/general-retry/order",
        ),
        req(
          "Verify General Retry Payment",
          "POST",
          "payments/general-retry/verify",
          {
            body: jsonBody({
              razorpay_order_id: "{{razorpay_order_id}}",
              razorpay_payment_id: "{{razorpay_payment_id}}",
              razorpay_signature: "{{razorpay_signature}}",
            }),
          },
        ),
        req("Analysis Unlock Pricing", "GET", "payments/analysis-unlock/pricing", {
          query: [
            {
              key: "interviewId",
              value: "{{interviewId}}",
              description: "Required",
            },
          ],
        }),
        req(
          "Create Analysis Unlock Order",
          "POST",
          "payments/analysis-unlock/order",
          {
            body: jsonBody({ interviewId: "{{interviewId}}" }),
          },
        ),
        req(
          "Verify Analysis Unlock Payment",
          "POST",
          "payments/analysis-unlock/verify",
          {
            body: jsonBody({
              razorpay_order_id: "{{razorpay_order_id}}",
              razorpay_payment_id: "{{razorpay_payment_id}}",
              razorpay_signature: "{{razorpay_signature}}",
              interviewId: "{{interviewId}}",
            }),
          },
        ),
      ]),
      folder("Feedback", [
        req("Submit Interview Feedback", "POST", "feedback/interview/{{interviewToken}}", {
          body: jsonBody({
            message: "The interview experience was smooth and fair.",
            rating: 5,
          }),
        }),
      ]),
      folder("Company (Public)", [
        req("List Companies", "GET", "company", {
          noAuth: true,
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
          ],
        }),
        req("Get Company By ID", "GET", "company/{{companyId}}", {
          noAuth: true,
        }),
      ]),
      folder("Subscriptions (Public)", [
        req("List Plans", "GET", "subscriptions/plans", { noAuth: true }),
      ]),
      storageFolder(),
    ],
  };
}

/* ===================== ADMIN ===================== */
function adminCollection() {
  return {
    info: {
      name: "Plavist — Admin",
      description:
        "All Admin (recruiter/company) APIs for Plavist server.\n\n1. Run Auth → Login (saves token automatically)\n2. Create company first if needed\n3. Replace path variables as needed\n4. baseUrl defaults to http://localhost:8001",
      schema: SCHEMA,
    },
    auth: bearerAuth,
    variable: [
      { key: "baseUrl", value: "http://localhost:8001" },
      { key: "token", value: "" },
      { key: "userId", value: "" },
      { key: "role", value: "admin" },
      { key: "companyId", value: "COMPANY_ID_HERE" },
      { key: "jobId", value: "JOB_ID_HERE" },
      { key: "pipelineId", value: "PIPELINE_ID_HERE" },
      { key: "applicationId", value: "APPLICATION_ID_HERE" },
      { key: "candidateId", value: "CANDIDATE_ID_HERE" },
      { key: "interviewId", value: "INTERVIEW_ID_HERE" },
      { key: "interviewToken", value: "INTERVIEW_TOKEN_HERE" },
      { key: "fileRef", value: "FILE_REF_HERE" },
      { key: "razorpay_subscription_id", value: "" },
      { key: "razorpay_payment_id", value: "" },
      { key: "razorpay_signature", value: "" },
    ],
    item: [
      loginFolder("admin"),
      usersMeFolder(),
      skillsFolder(),
      folder("Company", [
        req("List Companies (Public)", "GET", "company", {
          noAuth: true,
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "size", value: "", disabled: true },
            { key: "isActive", value: "true", disabled: true },
          ],
        }),
        req("Get My Company", "GET", "company/my"),
        req("Create Company", "POST", "company", {
          body: formBody([
            { key: "name", value: "Acme Hiring Pvt Ltd" },
            {
              key: "description",
              value: "We build great products and hire great people.",
            },
            { key: "industry", value: "Technology" },
            { key: "size", value: "51-200" },
            {
              key: "location",
              value: JSON.stringify({
                address: "123 MG Road",
                city: "Bangalore",
                state: "Karnataka",
                zip: "560001",
              }),
            },
            {
              key: "socialMedia",
              value: JSON.stringify({
                linkedin: "https://linkedin.com/company/acme",
                x: "https://x.com/acme",
                instagram: "https://instagram.com/acme",
              }),
            },
            { key: "logo", type: "file", description: "Company logo image" },
          ]),
        }),
        req("Get Company By ID", "GET", "company/{{companyId}}", {
          noAuth: true,
        }),
        req("Update Company", "PUT", "company/{{companyId}}", {
          body: jsonBody({
            name: "Acme Hiring Pvt Ltd",
            description: "Updated description",
            industry: "Technology",
            size: "201-500",
            location: {
              address: "123 MG Road",
              city: "Bangalore",
              state: "Karnataka",
              zip: "560001",
            },
            socialMedia: {
              linkedin: "https://linkedin.com/company/acme",
              x: "https://x.com/acme",
              instagram: "https://instagram.com/acme",
            },
          }),
        }),
        req("Delete Company", "DELETE", "company/{{companyId}}"),
      ]),
      folder("Jobs", [
        req("Create Job", "POST", "jobs/create", {
          body: jsonBody({
            title: "Senior Frontend Engineer",
            description:
              "We are looking for a Senior Frontend Engineer with React experience.",
            jobType: "Indian",
            mode: "hybrid",
            workType: "full-time",
            experienceLevel: "senior-level",
            applicationDeadline: "2026-12-31T23:59:59.000Z",
            skills: ["react", "typescript", "javascript"],
            location: {
              address: "123 MG Road",
              city: "Bangalore",
              state: "Karnataka",
              zip: "560001",
            },
            salary: 2500000,
            currency: "INR",
            disclosed: true,
            equity: false,
            status: "published",
            type: "coding",
          }),
        }),
        req("Create Job With AI", "POST", "jobs/create/ai", {
          body: jsonBody({
            title: "Backend Engineer",
            description: "Node.js and MongoDB experience required.",
            jobType: "Indian",
            type: "coding",
            status: "draft",
            currency: "INR",
          }),
        }),
        req("Generate Job With AI (alias)", "POST", "jobs/generate/ai", {
          body: jsonBody({
            title: "Product Designer",
            description: "Design systems and user research.",
            jobType: "World Wide",
            type: "design",
          }),
        }),
        req("My Jobs", "GET", "jobs/me", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "skills", value: "", disabled: true },
            { key: "experienceLevel", value: "", disabled: true },
            { key: "workType", value: "", disabled: true },
          ],
        }),
        req("List Jobs (Public)", "GET", "jobs", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
          ],
        }),
        req("Job Stats", "GET", "jobs/stats"),
        req("Get Job By ID", "GET", "jobs/{{jobId}}", { noAuth: true }),
        req("Update Job", "PUT", "jobs/{{jobId}}", {
          body: jsonBody({
            title: "Senior Frontend Engineer (Updated)",
            description: "Updated job description.",
            status: "published",
            skills: ["react", "typescript", "next.js"],
            salary: 2800000,
            currency: "INR",
            disclosed: true,
          }),
        }),
        req("Single Job Stats", "GET", "jobs/{{jobId}}/stats"),
        req("Delete Job", "DELETE", "jobs/{{jobId}}"),
      ]),
      folder("Pipelines", [
        req(
          "Generate Pipeline for Job",
          "POST",
          "jobs/{{jobId}}/pipeline/generate",
        ),
        req("Get Pipeline for Job", "GET", "jobs/{{jobId}}/pipeline"),
        req("Update Pipeline", "PATCH", "pipelines/{{pipelineId}}", {
          body: jsonBody({
            stages: [
              {
                order: 0,
                type: "verbal_round",
                label: "Verbal Round",
                durationMinutes: 14,
                config: { questionCountMin: 5, questionCountMax: 10 },
              },
              {
                order: 1,
                type: "code_review_round",
                label: "Code Review",
                durationMinutes: 15,
                config: {},
              },
              {
                order: 2,
                type: "dsa_round",
                label: "DSA Round",
                durationMinutes: 15,
                config: {},
              },
            ],
          }),
        }),
        req("Publish Pipeline", "POST", "pipelines/{{pipelineId}}/publish"),
      ]),
      folder("Applications", [
        req("Company Applications", "GET", "application/company", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "jobId", value: "{{jobId}}", disabled: true },
            { key: "status", value: "pending", disabled: true },
            { key: "type", value: "coding", disabled: true },
            { key: "experienceLevel", value: "mid-level", disabled: true },
            { key: "extractedSkills", value: "react,node", disabled: true },
            { key: "analysisResume", value: "completed", disabled: true },
            { key: "aiScore", value: "50", disabled: true },
            { key: "aiScoreMax", value: "100", disabled: true },
          ],
        }),
        req("Application Stats", "GET", "application/stats"),
        req("Job Applications", "GET", "application/job/{{jobId}}", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "status", value: "", disabled: true },
          ],
        }),
        req("Get Application", "GET", "application/{{applicationId}}"),
        req(
          "Application Report",
          "GET",
          "application/{{applicationId}}/report",
        ),
        req(
          "Retry Resume Analysis",
          "POST",
          "application/{{applicationId}}/retry-resume-analysis",
        ),
        req("Update Application Status", "PUT", "application/{{applicationId}}/status", {
          body: jsonBody({
            status: "shortlisted",
          }),
          description:
            "Status enum: pending, shortlisted, ai_interview_scheduled, ai_interview_complete, ai_shortlisted, ai_rejected, interview_scheduled, interview_complete, accepted, rejected",
        }),
        req("Shortlist Application", "PUT", "application/{{applicationId}}/shortlist", {
          body: jsonBody({
            scheduledAt: "2026-08-01T10:00:00.000Z",
            interviewNotes: "Focus on system design and React.",
          }),
        }),
        req("Delete Application", "DELETE", "application/{{applicationId}}"),
      ]),
      folder("Interviews", [
        req("Create Interview Invite", "POST", "interviews", {
          body: jsonBody({
            applicationId: "{{applicationId}}",
            scheduledAt: "2026-08-01T10:00:00.000Z",
            interviewNotes: "Multi-stage pipeline interview",
          }),
        }),
        req("Company Interviews", "GET", "interview/company", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "jobId", value: "{{jobId}}", disabled: true },
            {
              key: "applicationId",
              value: "{{applicationId}}",
              disabled: true,
            },
          ],
        }),
        req("Interview Stats", "GET", "interview/stats"),
        req("Interview Detail", "GET", "interview/detail/{{interviewId}}"),
        req(
          "Interview Transcript",
          "GET",
          "interview/detail/{{interviewId}}/transcript",
        ),
        req(
          "Complete Stage",
          "POST",
          "interviews/{{interviewToken}}/stage/complete",
        ),
      ]),
      folder("Candidates", [
        req("List Candidates", "GET", "candidates", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "skills", value: "react,node", disabled: true },
            {
              key: "experienceLevel",
              value: "mid-level,senior-level",
              disabled: true,
            },
            { key: "minScore", value: "50", disabled: true },
            { key: "maxScore", value: "100", disabled: true },
          ],
        }),
        req("Get Candidate By ID", "GET", "candidates/{{candidateId}}"),
      ]),
      folder("AI Settings", [
        req("Get AI Settings", "GET", "ai-settings"),
        req("Upsert AI Settings", "PUT", "ai-settings", {
          body: jsonBody({
            interview: {
              maxQuestions: 10,
              verbalQuestionCount: 8,
              codeReviewCount: 2,
              timeLimitMinutes: 20,
              difficulty: "mixed",
              behaviour: "professional and encouraging",
              customPrompt: "",
              followUpEnabled: true,
              maxFollowUps: 2,
            },
            resumeAnalyser: {
              strictness: "moderate",
              minimumMatchScore: 60,
              customPrompt: "",
            },
            finalAnalyser: {
              autoReject: true,
              autoRejectThreshold: 30,
              autoShortlistThreshold: 70,
              customPrompt: "",
            },
          }),
        }),
        req("Delete AI Settings", "DELETE", "ai-settings"),
      ]),
      folder("Subscriptions", [
        req("List Plans", "GET", "subscriptions/plans", { noAuth: true }),
        req("My Subscription", "GET", "subscriptions/me"),
        req("Usage", "GET", "subscriptions/usage"),
        req("Start Trial", "POST", "subscriptions/start-trial"),
        req("Verify Checkout", "POST", "subscriptions/verify", {
          body: jsonBody({
            razorpay_subscription_id: "{{razorpay_subscription_id}}",
            razorpay_payment_id: "{{razorpay_payment_id}}",
            razorpay_signature: "{{razorpay_signature}}",
          }),
        }),
        req("Cancel Subscription", "POST", "subscriptions/cancel"),
        req("Create Upgrade Order", "POST", "subscriptions/upgrade/order"),
        req("Verify Upgrade Payment", "POST", "subscriptions/upgrade/verify", {
          body: jsonBody({
            razorpay_subscription_id: "{{razorpay_subscription_id}}",
            razorpay_payment_id: "{{razorpay_payment_id}}",
            razorpay_signature: "{{razorpay_signature}}",
          }),
        }),
      ]),
      storageFolder(),
    ],
  };
}

/* ===================== SUPER ADMIN ===================== */
function superAdminCollection() {
  return {
    info: {
      name: "Plavist — Super Admin",
      description:
        "All Super Admin APIs for Plavist server.\n\n1. Run Auth → Login with a super-admin account (token auto-saved)\n2. Note: register role is typically candidate/admin; super-admin is usually seeded\n3. baseUrl defaults to http://localhost:8001",
      schema: SCHEMA,
    },
    auth: bearerAuth,
    variable: [
      { key: "baseUrl", value: "http://localhost:8001" },
      { key: "token", value: "" },
      { key: "userId", value: "" },
      { key: "role", value: "super-admin" },
      { key: "targetUserId", value: "USER_ID_HERE" },
      { key: "companyId", value: "COMPANY_ID_HERE" },
      { key: "jobId", value: "JOB_ID_HERE" },
      { key: "applicationId", value: "APPLICATION_ID_HERE" },
      { key: "candidateId", value: "CANDIDATE_ID_HERE" },
      { key: "interviewId", value: "INTERVIEW_ID_HERE" },
      { key: "fileRef", value: "FILE_REF_HERE" },
    ],
    item: [
      loginFolder("super-admin"),
      usersMeFolder(),
      folder("Dashboard", [
        req("Admin Dashboard", "GET", "dashboard/admin"),
      ]),
      folder("Users Management", [
        req("List All Users", "GET", "users", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "role", value: "candidate", disabled: true },
          ],
        }),
        req("Users With Stats", "GET", "users/with-stats", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "role", value: "", disabled: true },
          ],
        }),
        req("Get User By ID", "GET", "users/{{targetUserId}}"),
        req("Update User", "PUT", "users/{{targetUserId}}", {
          body: jsonBody({
            name: "Updated User",
            email: "updated.user@example.com",
            role: "admin",
          }),
        }),
        req("Delete User", "DELETE", "users/{{targetUserId}}"),
      ]),
      folder("Candidates", [
        req("List Candidates", "GET", "candidates", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "skills", value: "", disabled: true },
            { key: "experienceLevel", value: "", disabled: true },
            { key: "minScore", value: "", disabled: true },
            { key: "maxScore", value: "", disabled: true },
          ],
        }),
        req("Get Candidate By ID", "GET", "candidates/{{candidateId}}"),
        req("Toggle Candidate Status", "PATCH", "candidates/status/{{candidateId}}"),
      ]),
      folder("Jobs", [
        req("All Jobs Admin", "GET", "jobs/all", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "status", value: "published", disabled: true },
            { key: "experienceLevel", value: "", disabled: true },
            { key: "workType", value: "", disabled: true },
          ],
        }),
        req("Jobs Stats Admin", "GET", "jobs/stats/admin"),
        req("Get Job By ID", "GET", "jobs/{{jobId}}", { noAuth: true }),
        req("List Jobs (Public)", "GET", "jobs", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
          ],
        }),
      ]),
      folder("Applications", [
        req("All Applications", "GET", "application", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "jobId", value: "{{jobId}}", disabled: true },
            { key: "status", value: "", disabled: true },
            { key: "type", value: "coding", disabled: true },
            { key: "experienceLevel", value: "", disabled: true },
            { key: "analysisResume", value: "", disabled: true },
            { key: "aiScore", value: "", disabled: true },
            { key: "aiScoreMax", value: "", disabled: true },
          ],
        }),
        req("Application Stats Admin", "GET", "application/stats/admin"),
        req("Job Applications", "GET", "application/job/{{jobId}}"),
        req("Get Application", "GET", "application/{{applicationId}}"),
        req(
          "Application Report",
          "GET",
          "application/{{applicationId}}/report",
        ),
        req(
          "Retry Resume Analysis",
          "POST",
          "application/{{applicationId}}/retry-resume-analysis",
        ),
        req("Update Application Status", "PUT", "application/{{applicationId}}/status", {
          body: jsonBody({ status: "accepted" }),
        }),
        req("Shortlist Application", "PUT", "application/{{applicationId}}/shortlist", {
          body: jsonBody({
            scheduledAt: "2026-08-01T10:00:00.000Z",
            interviewNotes: "Platform-level shortlist",
          }),
        }),
        req("Delete Application", "DELETE", "application/{{applicationId}}"),
      ]),
      folder("Interviews", [
        req("All Interviews", "GET", "interview", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "search", value: "", disabled: true },
            { key: "jobId", value: "{{jobId}}", disabled: true },
            { key: "companyId", value: "{{companyId}}", disabled: true },
            {
              key: "applicationId",
              value: "{{applicationId}}",
              disabled: true,
            },
          ],
        }),
        req("All Interviews (alias)", "GET", "interview/all", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
          ],
        }),
        req("Interview Stats Super Admin", "GET", "interview/stats/super-admin"),
        req("Interview Detail", "GET", "interview/detail/{{interviewId}}"),
        req(
          "Interview Transcript",
          "GET",
          "interview/detail/{{interviewId}}/transcript",
        ),
      ]),
      folder("Subscriptions", [
        req("All Subscriptions", "GET", "subscriptions/admin", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "status", value: "", disabled: true },
            { key: "planId", value: "", disabled: true },
          ],
        }),
        req("List Plans", "GET", "subscriptions/plans", { noAuth: true }),
      ]),
      folder("Payments", [
        req("All Payments", "GET", "payments/admin", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "type", value: "", disabled: true },
            { key: "status", value: "", disabled: true },
            { key: "from", value: "2026-01-01", disabled: true },
            { key: "to", value: "2026-12-31", disabled: true },
          ],
        }),
        req("Payments Stats", "GET", "payments/admin/stats"),
      ]),
      folder("Feedback", [
        req("List Feedback", "GET", "feedback/admin", {
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
            { key: "context", value: "", disabled: true },
          ],
        }),
      ]),
      folder("AI Settings", [
        req("Upsert AI Settings", "PUT", "ai-settings", {
          body: jsonBody({
            interview: {
              maxQuestions: 10,
              verbalQuestionCount: 8,
              codeReviewCount: 2,
              timeLimitMinutes: 20,
              difficulty: "mixed",
              behaviour: "professional and encouraging",
              customPrompt: "",
              followUpEnabled: true,
              maxFollowUps: 2,
            },
            resumeAnalyser: {
              strictness: "moderate",
              minimumMatchScore: 60,
              customPrompt: "",
            },
            finalAnalyser: {
              autoReject: true,
              autoRejectThreshold: 30,
              autoShortlistThreshold: 70,
              customPrompt: "",
            },
          }),
        }),
        req("Delete AI Settings", "DELETE", "ai-settings"),
      ]),
      folder("Company (Public)", [
        req("List Companies", "GET", "company", {
          noAuth: true,
          query: [
            { key: "page", value: "1" },
            { key: "limit", value: "10" },
          ],
        }),
        req("Get Company By ID", "GET", "company/{{companyId}}", {
          noAuth: true,
        }),
      ]),
      skillsFolder(),
      storageFolder(),
    ],
  };
}

const out = [
  ["Plavist_Candidate.postman_collection.json", candidateCollection()],
  ["Plavist_Admin.postman_collection.json", adminCollection()],
  ["Plavist_Super_Admin.postman_collection.json", superAdminCollection()],
];

for (const [file, data] of out) {
  const path = join(__dirname, file);
  writeFileSync(path, JSON.stringify(data, null, 2));
  const count = (arr) =>
    arr.reduce(
      (n, i) => n + (i.item ? count(i.item) : 1),
      0,
    );
  console.log(`Wrote ${file} (${count(data.item)} requests)`);
}

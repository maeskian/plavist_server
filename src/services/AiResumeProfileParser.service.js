import {
  geminiGenerateStructuredJson,
  RESUME_PROFILE_PARSE_JSON_SCHEMA,
  VERTEX_ANALYSIS_MODEL,
} from "./vertexGemini.service.js";
import {
  extractSkillsFromResume,
  inferExperienceLevel,
} from "../utils/heuristicResumeAnalysis.utils.js";

const EXPERIENCE_LEVELS = [
  "internship",
  "entry-level",
  "associate",
  "mid-level",
  "senior-level",
];

const DEGREE_HINTS = [
  "10th",
  "12th",
  "High School",
  "Diploma",
  "BCA",
  "B.Tech",
  "B.E.",
  "B.Sc",
  "BBA",
  "B.Com",
  "MCA",
  "M.Tech",
  "M.E.",
  "M.Sc",
  "MBA",
  "Ph.D",
];

/**
 * Parse raw resume text into a structured candidate profile draft.
 * Does NOT persist — caller shows preview for user edits before save.
 */
export async function parseResumeToCandidateProfile(extractedText) {
  const text = String(extractedText || "").slice(0, 14000);
  if (!text.trim()) {
    throw new Error("Resume text is empty");
  }

  const prompt = `Extract structured profile data from this resume for an Indian IT job seeker.

RESUME TEXT:
${text}

RULES:
1. contactPhone: Indian mobile if present (10 digits, may include +91)
2. contactEmail: primary email
3. skills: lowercase technical skills (languages, frameworks, tools) — include everything clearly listed
4. experienceLevel: one of ${EXPERIENCE_LEVELS.join(", ")}
5. experienceYears: total IT experience inferred from roles
6. education: degree, institution, graduationYear, gradeType (cgpa|percentage|""), gradeValue, description
   - degree examples: ${DEGREE_HINTS.join(", ")}
7. workExperience: companyName, role (job title), startDate/endDate as YYYY-MM-DD or "", description, isCurrent
8. Use [] only when a section is truly absent in the resume.`;

  let raw = {};
  try {
    raw = await geminiGenerateStructuredJson({
      model: VERTEX_ANALYSIS_MODEL,
      systemInstruction:
        "You are a resume parsing API. Return JSON matching the schema. Skills must be lowercase.",
      userPrompt: prompt,
      responseJsonSchema: RESUME_PROFILE_PARSE_JSON_SCHEMA,
      temperature: 0.1,
      maxOutputTokens: 4096,
    });
  } catch (err) {
    console.error("[ProfileParser] Structured parse failed:", err.message);
  }

  const normalized = normalizeParsedProfile(raw, text);

  const sparse =
    normalized.skills.length === 0 &&
    normalized.education.length === 0 &&
    normalized.workExperience.length === 0;

  if (sparse) {
    console.warn(
      "[ProfileParser] Sparse AI result — applied heuristic backfill from resume text",
    );
  }

  return normalized;
}

function normalizeParsedProfile(raw, resumeText = "") {
  const level = EXPERIENCE_LEVELS.includes(raw?.experienceLevel)
    ? raw.experienceLevel
    : inferExperienceLevel(resumeText);

  let skills = Array.isArray(raw?.skills)
    ? [
        ...new Set(
          raw.skills.map((s) => String(s).toLowerCase().trim()).filter(Boolean),
        ),
      ]
    : [];

  if (skills.length === 0 && resumeText) {
    skills = extractSkillsFromResume(resumeText);
  }

  const education = (Array.isArray(raw?.education) ? raw.education : [])
    .map((e) => ({
      degree: String(e?.degree || "").trim(),
      institution: String(e?.institution || "").trim(),
      graduationYear: Number(e?.graduationYear) || new Date().getFullYear(),
      gradeType: ["cgpa", "percentage"].includes(e?.gradeType)
        ? e.gradeType
        : "",
      gradeValue:
        e?.gradeValue != null && !Number.isNaN(Number(e.gradeValue))
          ? Number(e.gradeValue)
          : null,
      description: String(e?.description || "").trim(),
    }))
    .filter((e) => e.degree || e.institution);

  const workExperience = (
    Array.isArray(raw?.workExperience) ? raw.workExperience : []
  )
    .map((w) => ({
      companyName: String(w?.companyName || "").trim(),
      role: String(w?.role || "").trim(),
      startDate: normalizeDate(w?.startDate),
      endDate: normalizeDate(w?.endDate),
      description: String(w?.description || "").trim(),
      isCurrent: Boolean(w?.isCurrent),
    }))
    .filter((w) => w.companyName || w.role);

  const exp = raw?.experienceYears || {};
  const text = String(resumeText || "");

  let contactEmail = String(raw?.contactEmail || "").trim();
  if (!contactEmail) {
    const emailMatch = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    contactEmail = emailMatch?.[0] || "";
  }

  let contactPhone = String(raw?.contactPhone || "").trim();
  if (!contactPhone) {
    const phoneMatch = text.match(/(?:\+91[\s-]?)?[6-9]\d{9}/);
    contactPhone = phoneMatch?.[0]?.replace(/\s/g, "") || "";
  }

  return {
    contactPhone,
    contactEmail,
    skills,
    experienceLevel: level,
    experienceYears: {
      years: Math.max(0, Number(exp.years) || 0),
      months: Math.max(0, Math.min(11, Number(exp.months) || 0)),
      isFresher: Boolean(exp.isFresher),
    },
    education,
    workExperience,
  };
}

function normalizeDate(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

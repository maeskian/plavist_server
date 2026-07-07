import {
  geminiGenerateJson,
  VERTEX_ANALYSIS_MODEL,
} from "./vertexGemini.service.js";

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

  const prompt = `You are an expert resume parser for Indian IT job seekers. Extract structured profile data from the resume below.

RESUME TEXT:
${text}

RULES:
1. contactPhone: Indian mobile if present (10 digits, may include +91)
2. contactEmail: primary email
3. skills: lowercase technical skills only (languages, frameworks, tools). At least what is clearly listed.
4. experienceLevel: one of ${EXPERIENCE_LEVELS.join(", ")}
5. experienceYears: { years: number, months: number, isFresher: boolean } — infer total IT experience
6. education: array of { degree, institution, graduationYear, gradeType ("cgpa"|"percentage"|""), gradeValue (number or null), description }
   - degree should match common forms like ${DEGREE_HINTS.join(", ")}
   - institution = college/university name
   - graduationYear = 4-digit year if known, else best estimate
   - gradeType "cgpa" if CGPA/GPA mentioned, "percentage" if % mentioned, else ""
7. workExperience: array of { companyName, role, startDate (YYYY-MM-DD or ""), endDate (YYYY-MM-DD or ""), description, isCurrent }
   - role = job title (e.g. React Developer, Backend Engineer)
8. Omit empty arrays; use [] if none found.

Return ONLY valid JSON:
{
  "contactPhone": "string",
  "contactEmail": "string",
  "skills": ["string"],
  "experienceLevel": "string",
  "experienceYears": { "years": 0, "months": 0, "isFresher": false },
  "education": [
    {
      "degree": "string",
      "institution": "string",
      "graduationYear": 2024,
      "gradeType": "cgpa",
      "gradeValue": 8.5,
      "description": "string"
    }
  ],
  "workExperience": [
    {
      "companyName": "string",
      "role": "string",
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD",
      "description": "string",
      "isCurrent": false
    }
  ]
}`;

  const raw = await geminiGenerateJson({
    model: VERTEX_ANALYSIS_MODEL,
    systemInstruction:
      "You are a JSON-only API. Return ONLY valid JSON. Dates as ISO YYYY-MM-DD strings.",
    userPrompt: prompt,
    temperature: 0.15,
    maxOutputTokens: 4096,
  });

  return normalizeParsedProfile(raw);
}

function normalizeParsedProfile(raw) {
  const level = EXPERIENCE_LEVELS.includes(raw?.experienceLevel)
    ? raw.experienceLevel
    : "entry-level";

  const skills = Array.isArray(raw?.skills)
    ? [...new Set(raw.skills.map((s) => String(s).toLowerCase().trim()).filter(Boolean))]
    : [];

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

  return {
    contactPhone: String(raw?.contactPhone || "").trim(),
    contactEmail: String(raw?.contactEmail || "").trim(),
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

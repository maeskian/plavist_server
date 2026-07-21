// Heuristic resume skill and experience extraction when Vertex JSON parsing fails.
const EXPERIENCE_LEVELS = [
  "internship",
  "entry-level",
  "associate",
  "mid-level",
  "senior-level",
];

const COMMON_TECH_TERMS = [
  "javascript",
  "typescript",
  "python",
  "java",
  "react",
  "node",
  "nodejs",
  "angular",
  "vue",
  "next.js",
  "nextjs",
  "express",
  "mongodb",
  "postgresql",
  "mysql",
  "aws",
  "docker",
  "kubernetes",
  "git",
  "html",
  "css",
  "flutter",
  "dart",
  "kotlin",
  "swift",
  "android",
  "ios",
  "graphql",
  "redis",
  "terraform",
  "ci/cd",
  "agile",
  "scrum",
  "rest",
  "api",
  "microservices",
  "machine learning",
  "data science",
  "sql",
  "nosql",
  "spring",
  "django",
  "fastapi",
  "laravel",
  "php",
  "ruby",
  "go",
  "golang",
  "rust",
  "c++",
  "c#",
  ".net",
  "salesforce",
  "figma",
  "jira",
];

function normalizeSkill(s) {
  return String(s || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function skillMentioned(resumeLower, skill) {
  const s = normalizeSkill(skill);
  if (!s || s.length < 2) return false;
  if (resumeLower.includes(s)) return true;
  const compact = s.replace(/[.\s]/g, "");
  if (compact.length >= 3 && resumeLower.replace(/[.\s]/g, "").includes(compact)) {
    return true;
  }
  try {
    const re = new RegExp(`\\b${escapeRegex(s)}\\b`, "i");
    return re.test(resumeLower);
  } catch {
    return resumeLower.includes(s);
  }
}

export function extractSkillsFromResume(resumeText, jobSkills = []) {
  const text = String(resumeText || "").toLowerCase();
  const found = new Set();

  const candidates = [
    ...normalizeToArray(jobSkills),
    ...COMMON_TECH_TERMS,
  ];

  for (const skill of candidates) {
    const norm = normalizeSkill(skill);
    if (norm && skillMentioned(text, norm)) {
      found.add(norm);
    }
  }

  return [...found].slice(0, 40);
}

function normalizeToArray(data) {
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
}

export function inferExperienceLevel(resumeText, jobLevel = "entry-level") {
  const text = String(resumeText || "").toLowerCase();

  if (/\b(intern|internship|trainee|fresher|graduate)\b/.test(text)) {
    return "internship";
  }
  if (/\b(senior|sr\.|lead|principal|staff|architect|manager|head of)\b/.test(text)) {
    return "senior-level";
  }
  if (/\b(junior|jr\.|entry.?level|graduate|0-1 year|0-2 year)\b/.test(text)) {
    return "entry-level";
  }
  if (/\b(mid.?level|intermediate|3\+?\s*years?|4\+?\s*years?)\b/.test(text)) {
    return "mid-level";
  }
  if (/\b(associate|2\+?\s*years?)\b/.test(text)) {
    return "associate";
  }

  const yearMatches = [...text.matchAll(/(\d+)\+?\s*(?:years?|yrs?)\b/gi)];
  const maxYears = yearMatches.reduce(
    (max, m) => Math.max(max, Number(m[1]) || 0),
    0,
  );

  if (maxYears >= 8) return "senior-level";
  if (maxYears >= 5) return "mid-level";
  if (maxYears >= 2) return "associate";
  if (maxYears >= 1) return "entry-level";

  return EXPERIENCE_LEVELS.includes(jobLevel) ? jobLevel : "entry-level";
}

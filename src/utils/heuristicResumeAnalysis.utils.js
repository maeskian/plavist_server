/**
 * Deterministic resume-vs-job scoring when Vertex JSON parsing fails.
 * Ensures recruiters always get filterable scores and skill tags.
 */

const EXPERIENCE_LEVELS = [
  "internship",
  "entry-level",
  "associate",
  "mid-level",
  "senior-level",
];

const LEVEL_RANK = {
  internship: 0,
  "entry-level": 1,
  associate: 2,
  "mid-level": 3,
  "senior-level": 4,
};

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

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, Math.round(n)));
}

function normalizeSkill(s) {
  return String(s || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Case-insensitive skill presence in resume text. */
export function skillMentioned(resumeLower, skill) {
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

export function extractExperienceSummary(resumeText) {
  const text = String(resumeText || "").replace(/\s+/g, " ").trim();
  if (!text) return "Experience details not extracted";

  const yearMatch = text.match(/(\d+)\+?\s*(?:years?|yrs?)/i);
  if (yearMatch) {
    return `${yearMatch[1]}+ years of professional experience (heuristic)`;
  }

  const snippet = text.slice(0, 180).trim();
  return snippet.length > 20 ? `${snippet}…` : "Professional background listed on resume";
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);
}

function levelAlignmentBonus(resumeLevel, jobLevel) {
  const r = LEVEL_RANK[resumeLevel] ?? 1;
  const j = LEVEL_RANK[jobLevel] ?? 1;
  const diff = Math.abs(r - j);
  if (diff === 0) return 12;
  if (diff === 1) return 8;
  if (diff === 2) return 4;
  return 0;
}

export function computeHeuristicScores({
  resumeText,
  jobSkills = [],
  jobDescription = "",
  jobExperienceLevel = "entry-level",
  extractedSkills = [],
}) {
  const resumeLower = String(resumeText || "").toLowerCase();
  const jobSkillsNorm = normalizeToArray(jobSkills)
    .map(normalizeSkill)
    .filter(Boolean);

  const skillSet = new Set(
    (extractedSkills.length ? extractedSkills : extractSkillsFromResume(resumeText, jobSkills)).map(
      normalizeSkill,
    ),
  );

  const matchedJobSkills = jobSkillsNorm.filter((s) => skillSet.has(s) || skillMentioned(resumeLower, s));
  const skillRatio =
    jobSkillsNorm.length > 0
      ? matchedJobSkills.length / jobSkillsNorm.length
      : Math.min(0.55, skillSet.size / 12);

  const descTokens = [...new Set(tokenize(jobDescription))];
  const resumeTokenSet = new Set(tokenize(resumeText));
  const descHits = descTokens.filter((t) => resumeTokenSet.has(t)).length;
  const descRatio =
    descTokens.length > 0 ? descHits / descTokens.length : 0.35;

  const resumeLevel = inferExperienceLevel(resumeText, jobExperienceLevel);
  const levelBonus = levelAlignmentBonus(resumeLevel, jobExperienceLevel);
  const lengthBonus = resumeLower.length > 800 ? 6 : resumeLower.length > 400 ? 3 : 0;

  const jobMatchScore = clamp(
    28 + skillRatio * 52 + descRatio * 12 + levelBonus + lengthBonus,
    30,
    92,
  );
  const jobRelevanceScore = clamp(
    jobMatchScore * 0.88 + descRatio * 10 + lengthBonus,
    28,
    90,
  );
  const aiScore = clamp((jobMatchScore + jobRelevanceScore) / 2, 30, 90);

  return { aiScore, jobRelevanceScore, jobMatchScore };
}

/**
 * Full fallback analysis — always returns a valid recruiter-facing payload.
 */
export function heuristicResumeAnalysis({
  resumeText,
  jobTitle = "",
  jobDescription = "",
  jobExperienceLevel = "entry-level",
  jobSkills = [],
}) {
  const extractedSkills = extractSkillsFromResume(resumeText, jobSkills);
  const experienceLevel = inferExperienceLevel(resumeText, jobExperienceLevel);
  const extractedExperience = extractExperienceSummary(resumeText);
  const scores = computeHeuristicScores({
    resumeText,
    jobSkills,
    jobDescription: `${jobTitle} ${jobDescription}`,
    jobExperienceLevel,
    extractedSkills,
  });

  return {
    extractedSkills,
    experienceLevel,
    extractedExperience,
    aiResumeToJobAnalysis: scores,
    analysisMethod: "heuristic",
  };
}

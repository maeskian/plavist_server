import Candidate from "../models/Candidate.js";
import ApplicationAnalysis from "../models/ApplicationAnalysis.js";

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Parse comma-separated skill query into normalized search terms. */
export function parseSkillsQuery(extractedSkills) {
  return String(extractedSkills || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Match skill terms against an array field (partial match per term, AND across terms).
 * e.g. "java" matches "javascript"; "java, react" requires both.
 */
function arraySkillsMatchClause(field, skillTerms) {
  if (!skillTerms.length) return null;
  return {
    $and: skillTerms.map((term) => ({
      [field]: { $regex: escapeRegex(term), $options: "i" },
    })),
  };
}

/**
 * Resolve candidate IDs whose profile skills match all requested terms (partial).
 */
async function findCandidateIdsMatchingSkills(skillTerms) {
  if (!skillTerms.length) return [];

  const clause = arraySkillsMatchClause("skills", skillTerms);
  if (!clause) return [];

  return Candidate.find(clause).distinct("_id");
}

/**
 * Skills filter: application.extractedSkills OR linked candidate.profile skills.
 * Supports partial match (java → javascript).
 */
async function applySkillsFilter(filter, extractedSkills) {
  const skillTerms = parseSkillsQuery(extractedSkills);
  if (!skillTerms.length) return filter;

  const candidateIds = await findCandidateIdsMatchingSkills(skillTerms);

  const skillsOr = [
    arraySkillsMatchClause("extractedSkills", skillTerms),
    ...(candidateIds.length
      ? [{ candidateId: { $in: candidateIds } }]
      : []),
  ].filter(Boolean);

  const skillsCondition = { $or: skillsOr };

  if (filter.$or) {
    const searchOr = filter.$or;
    delete filter.$or;
    filter.$and = [...(filter.$and || []), { $or: searchOr }, skillsCondition];
  } else if (filter.$and) {
    filter.$and.push(skillsCondition);
  } else {
    Object.assign(filter, skillsCondition);
  }

  return filter;
}

function applyScoreRange(filter, field, minVal, maxVal) {
  const min = minVal !== undefined && minVal !== "" ? Number(minVal) : null;
  const max = maxVal !== undefined && maxVal !== "" ? Number(maxVal) : null;

  if (min != null && !Number.isNaN(min) && max != null && !Number.isNaN(max)) {
    filter[field] = { $gte: min, $lte: max };
  } else if (min != null && !Number.isNaN(min)) {
    filter[field] = { $gte: min };
  } else if (max != null && !Number.isNaN(max)) {
    filter[field] = { $lte: max };
  }
}

function hasScoreBound(minVal, maxVal) {
  const min = minVal !== undefined && minVal !== "" ? Number(minVal) : null;
  const max = maxVal !== undefined && maxVal !== "" ? Number(maxVal) : null;
  return (
    (min != null && !Number.isNaN(min)) || (max != null && !Number.isNaN(max))
  );
}

/**
 * Trust scores live on ApplicationAnalysis — resolve matching applicationIds.
 */
async function applyTrustScoreFilters(filter, query) {
  const trustRanges = [
    ["overallTrustScore", query.overallTrustScore, query.overallTrustScoreMax],
    ["impactScore.score", query.impactScore, query.impactScoreMax],
    [
      "progressionScore.score",
      query.progressionScore,
      query.progressionScoreMax,
    ],
    ["skillDepthScore.score", query.skillDepthScore, query.skillDepthScoreMax],
    [
      "environmentFitScore.score",
      query.environmentFitScore,
      query.environmentFitScoreMax,
    ],
    [
      "credibilityScore.score",
      query.credibilityScore,
      query.credibilityScoreMax,
    ],
  ];

  const analysisFilter = {};
  let any = false;
  for (const [field, minVal, maxVal] of trustRanges) {
    if (!hasScoreBound(minVal, maxVal)) continue;
    applyScoreRange(analysisFilter, field, minVal, maxVal);
    any = true;
  }
  if (!any) return filter;

  const applicationIds = await ApplicationAnalysis.find(
    analysisFilter,
  ).distinct("applicationId");

  const idCondition = { _id: { $in: applicationIds } };
  if (filter.$and) {
    filter.$and.push(idCondition);
  } else if (filter.$or) {
    const searchOr = filter.$or;
    delete filter.$or;
    filter.$and = [...(filter.$and || []), { $or: searchOr }, idCondition];
  } else {
    Object.assign(filter, idCondition);
  }

  return filter;
}

/**
 * Build MongoDB filter for application list queries (async — skills use candidate lookup).
 */
export async function buildApplicationListFilter(query, baseFilter = {}) {
  const {
    search,
    jobId,
    type,
    experienceLevel,
    extractedSkills,
    extractedExperience,
    analysisResume,
    aiScore,
    aiScoreMax,
    jobRelevanceScore,
    jobRelevanceScoreMax,
    jobMatchScore,
    jobMatchScoreMax,
    status,
  } = query;

  const filter = { ...baseFilter };

  if (search) {
    filter.$or = [
      { applicantName: { $regex: search, $options: "i" } },
      { applicantEmail: { $regex: search, $options: "i" } },
    ];
  }
  if (jobId) filter.jobId = jobId;
  if (type && ["coding", "design"].includes(type)) filter.type = type;
  if (experienceLevel) filter.experienceLevel = experienceLevel;
  if (extractedExperience) {
    filter.extractedExperience = {
      $regex: extractedExperience,
      $options: "i",
    };
  }
  if (analysisResume) filter.analysisResume = analysisResume;
  if (status) filter.status = status;

  applyScoreRange(
    filter,
    "aiResumeToJobAnalysis.aiScore",
    aiScore,
    aiScoreMax,
  );
  applyScoreRange(
    filter,
    "aiResumeToJobAnalysis.jobRelevanceScore",
    jobRelevanceScore,
    jobRelevanceScoreMax,
  );
  applyScoreRange(
    filter,
    "aiResumeToJobAnalysis.jobMatchScore",
    jobMatchScore,
    jobMatchScoreMax,
  );

  if (extractedSkills) {
    await applySkillsFilter(filter, extractedSkills);
  }

  await applyTrustScoreFilters(filter, query);

  return filter;
}

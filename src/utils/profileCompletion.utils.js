/**
 * Profile-only completion percent (0–100). NO interview weights.
 *
 * Weights (sum to 100):
 * - Basic contact info (phone + email): 15%
 * - Resume uploaded (non-empty URL/string): 15%
 * - Work experience (≥1 entry with company + role): 25%
 * - Education (≥1 entry with degree + institution): 20%
 * - Skills (≥3): 15%
 * - Experience level OR experience years set: 10%
 *
 * A candidate is "PROFILE_READY" (can browse/apply to jobs) at >= 90%.
 */

export const PROFILE_READY_PERCENT = 90;

const COMPLETION_WEIGHTS = {
  basicInfo: 15,
  resume: 15,
  workExperience: 25,
  education: 20,
  skills: 15,
  experience: 10,
};

export function calculateProfileCompletionPercent(candidate) {
  if (!candidate) return 0;

  let percent = 0;

  const hasPhone = Boolean(candidate.contactPhone?.trim());
  const hasEmail = Boolean(candidate.contactEmail?.trim());
  if (hasPhone && hasEmail) {
    percent += COMPLETION_WEIGHTS.basicInfo;
  }

  if (typeof candidate.resume === "string" && candidate.resume.trim()) {
    percent += COMPLETION_WEIGHTS.resume;
  }

  const hasWorkExperience =
    Array.isArray(candidate.workExperience) &&
    candidate.workExperience.some(
      (entry) => entry?.companyName?.trim() && entry?.role?.trim(),
    );
  if (hasWorkExperience) {
    percent += COMPLETION_WEIGHTS.workExperience;
  }

  const hasEducation =
    Array.isArray(candidate.education) &&
    candidate.education.some(
      (entry) => entry?.degree?.trim() && entry?.institution?.trim(),
    );
  if (hasEducation) {
    percent += COMPLETION_WEIGHTS.education;
  }

  if (Array.isArray(candidate.skills) && candidate.skills.length >= 3) {
    percent += COMPLETION_WEIGHTS.skills;
  }

  const hasExperienceYears =
    candidate.experienceYears &&
    (candidate.experienceYears.isFresher === true ||
      (candidate.experienceYears.years ?? 0) > 0 ||
      (candidate.experienceYears.months ?? 0) > 0);
  if (candidate.experienceLevel || hasExperienceYears) {
    percent += COMPLETION_WEIGHTS.experience;
  }

  return Math.min(100, Math.max(0, Math.round(percent)));
}

export function isProfileReady(candidate) {
  return calculateProfileCompletionPercent(candidate) >= PROFILE_READY_PERCENT;
}

/**
 * Human-readable checklist of what is missing — used by the frontend
 * completion hub so the candidate knows exactly what to fill in.
 */
export function getProfileCompletionChecklist(candidate) {
  const hasPhone = Boolean(candidate?.contactPhone?.trim());
  const hasEmail = Boolean(candidate?.contactEmail?.trim());
  return [
    {
      key: "basicInfo",
      label: "Phone number and email",
      weight: COMPLETION_WEIGHTS.basicInfo,
      done: hasPhone && hasEmail,
    },
    {
      key: "resume",
      label: "Resume uploaded",
      weight: COMPLETION_WEIGHTS.resume,
      done: Boolean(candidate?.resume?.trim?.()),
    },
    {
      key: "workExperience",
      label: "At least one work experience entry",
      weight: COMPLETION_WEIGHTS.workExperience,
      done:
        Array.isArray(candidate?.workExperience) &&
        candidate.workExperience.some(
          (e) => e?.companyName?.trim() && e?.role?.trim(),
        ),
    },
    {
      key: "education",
      label: "At least one education entry",
      weight: COMPLETION_WEIGHTS.education,
      done:
        Array.isArray(candidate?.education) &&
        candidate.education.some(
          (e) => e?.degree?.trim() && e?.institution?.trim(),
        ),
    },
    {
      key: "skills",
      label: "At least 3 skills",
      weight: COMPLETION_WEIGHTS.skills,
      done: Array.isArray(candidate?.skills) && candidate.skills.length >= 3,
    },
    {
      key: "experience",
      label: "Experience level or years of experience",
      weight: COMPLETION_WEIGHTS.experience,
      done: Boolean(
        candidate?.experienceLevel ||
          candidate?.experienceYears?.isFresher ||
          (candidate?.experienceYears?.years ?? 0) > 0 ||
          (candidate?.experienceYears?.months ?? 0) > 0,
      ),
    },
  ];
}

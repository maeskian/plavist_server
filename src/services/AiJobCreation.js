// services/createAiJob.js   ← Put this in your services folder

import { geminiGenerateJson } from "./vertexGemini.service.js";

/**
 * Simple & Powerful AI Job Creator
 */
export const createAiJob = async (
  title,
  description,
  slug,
  jobType,
  overrides = {},
  type,
) => {
  try {
    const isIndian = jobType === "Indian";
    const today = new Date().toISOString().split("T")[0];

    // Build locked fields section for LLM
    const locked = [];
    if (overrides.workType) locked.push(`workType: "${overrides.workType}"`);
    if (overrides.mode) locked.push(`mode: "${overrides.mode}"`);
    if (overrides.experienceLevel)
      locked.push(`experienceLevel: "${overrides.experienceLevel}"`);
    if (overrides.skills?.length)
      locked.push(`skills: ${JSON.stringify(overrides.skills)}`);
    if (overrides.location)
      locked.push(`location: ${JSON.stringify(overrides.location)}`);

    const lockedSection = locked.length
      ? `\nUSER OVERRIDES (MUST FOLLOW EXACTLY):\n${locked.join("\n")}`
      : "";

    const prompt = `You are an expert HR and Technical Recruiter and Designing Recruiter specialised in ${type} jobs. Create a professional, attractive job posting for ${type} jobs.

**Job Title:** ${title}
**Job Description:** ${description}
**Job Type:** ${jobType}
**Type:** ${type}
**Market:** ${isIndian ? "India" : "International"}
**Today:** ${today}

${lockedSection}


Return ONLY valid JSON with this exact structure:

{
  "title": "${title}",
  "description": "Detailed, well-written 2-3 paragraph job description",
  "mode": "remote" | "hybrid" | "onsite",
  "workType": "full-time" | "part-time" | "contract" | "freelance",
  "experienceLevel": "internship" | "entry-level" | "associate" | "mid-level" | "senior-level",
  "type": "coding" | "design",
  "applicationDeadline": "YYYY-MM-DD",
  "location": {
    "address": "string",
    "city": "string",
    "state": "string",
    "zip": "string"
  },
  "salary": number,
  "disclosed": boolean,
  "equity": number,
  "skills": ["string", "string"]
}

Rules:
- Respect all user overrides exactly.
- For Indian jobs: salary in LPA (e.g. 15, 25, 45).
- For International jobs: salary in USD (e.g. 85000, 135000).
- type must be exactly "${type}" ("coding" for engineering/developer/QA/data roles, or "design" for graphic design/UI/UX/product/visual design roles).
- Skills should be lowercase, realistic, and relevant.
- Make description engaging and professional.
- The job should be for the type of ${type} jobs.
- The job should be for the jobType of ${jobType} jobs.
- The Jobs should not be generic Jobs post but should be highly engaging and attractive to good candidates.
- Set applicationDeadline to 10-14 days from today unless overridden.
- Make the job sound attractive to good candidates.`;

    const aiData = await geminiGenerateJson({
      userPrompt: prompt,
      temperature: 0.6,
      maxOutputTokens: 2048,
    });

    // Apply overrides as safety net
    Object.keys(overrides).forEach((key) => {
      if (overrides[key] !== undefined) {
        aiData[key] = overrides[key];
      }
    });

    if (!["coding", "design"].includes(aiData.type)) {
      aiData.type = "coding";
    }
    if (["coding", "design"].includes(type)) {
      aiData.type = type;
    }

    return aiData;
  } catch (error) {
    console.error("createAiJob failed:", error.message);
  }
};

import Groq from "groq-sdk";

const getGroq = () => new Groq();

export const createAiJob = async (
  title,
  description,
  slug,
  jobType,
  overrides = {},
) => {
  try {
    const today = new Date().toISOString().split("T")[0];

    // Build a section listing user-provided values the AI must not override
    const isIndian = jobType === "Indian";

    const lockedLines = [];
    if (overrides.workType)
      lockedLines.push(`- workType: "${overrides.workType}" (DO NOT change)`);
    if (overrides.mode)
      lockedLines.push(`- mode: "${overrides.mode}" (DO NOT change)`);
    if (overrides.experienceLevel)
      lockedLines.push(
        `- experienceLevel: "${overrides.experienceLevel}" (DO NOT change)`,
      );
    if (overrides.applicationDeadline)
      lockedLines.push(
        `- applicationDeadline: "${overrides.applicationDeadline}" (DO NOT change)`,
      );
    if (overrides.salary !== undefined)
      lockedLines.push(`- salary: ${overrides.salary} (DO NOT change)`);
    if (overrides.disclosed !== undefined)
      lockedLines.push(`- disclosed: ${overrides.disclosed} (DO NOT change)`);
    if (overrides.equity !== undefined)
      lockedLines.push(`- equity: ${overrides.equity} (DO NOT change)`);
    if (overrides.skills && overrides.skills.length > 0)
      lockedLines.push(
        `- skills: [${overrides.skills.map((s) => `"${s}"`).join(", ")}] (DO NOT change)`,
      );
    if (overrides.location && Object.keys(overrides.location).length > 0)
      lockedLines.push(
        `- location: ${JSON.stringify(overrides.location)} (DO NOT change)`,
      );

    const lockedSection =
      lockedLines.length > 0
        ? `\nUSER-PROVIDED VALUES — copy these EXACTLY into your JSON, do not modify them:\n${lockedLines.join("\n")}\n`
        : "";

    const salaryInstructions = isIndian
      ? `- salary: a realistic annual salary in LPA (Lakhs Per Annum) as a plain number (e.g., 12 for 12 LPA, 24 for 24 LPA). Do NOT use USD.`
      : `- salary: a realistic annual salary in USD as a plain number (e.g., 120000 for $120k, 160000 for $160k). Do NOT use LPA.`;

    const locationInstructions = isIndian
      ? `- location: use a real Indian city and state. The address, city, state, and zip must be Indian.`
      : `- location: use a real international city and country (e.g., San Francisco, New York, London, Berlin, Singapore).`;

    const prompt = `You are an expert HR assistant that generates structured job postings for a hiring platform.

Given the following job information, generate a complete and professional job posting.

Job Title: ${title}
Job Description: ${description}
Slug: ${slug}
Job Market: ${isIndian ? "India (Indian market job)" : "World Wide (international job)"}
${lockedSection}
INSTRUCTIONS:
- Expand the description into a detailed, professional job description (2-3 paragraphs).
- For any field listed above as user-provided, return it EXACTLY as specified — do not infer or modify it.
- For fields NOT listed above, infer the best fitting value from the job title and description.
- Set the applicationDeadline to 10 days from today (${today}) UNLESS it is already provided above.
- Choose relevant skills ONLY from this allowed list (unless skills are already provided above): javascript, react, nodejs, mongodb, express, typescript, python, django, flask, java, spring boot, c++, html, css, tailwind, aws, docker, kubernetes, git, github, sql, postgresql, firebase, nextjs, redux, graphql, rest api, linux, figma, testing
- ${salaryInstructions}
- ${locationInstructions}
- disclosed should be true if salary is shown publicly, false otherwise.
- equity should be a realistic percentage as a number (e.g., 0.5 for 0.5%).

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "title": "string",
  "description": "string (detailed job description)",
  "slug": "string",
  "mode": "remote" | "hybrid" | "onsite",
  "workType": "full-time" | "part-time" | "contract" | "freelance",
  "experienceLevel": "internship" | "entry-level" | "associate" | "mid-level" | "senior-level",
  "applicationDeadline": "ISO date string",
  "location": {
    "address": "string",
    "city": "string",
    "state": "string",
    "zip": "string"
  },
  "salary": number,
  "disclosed": boolean,
  "equity": number,
  "skills": ["string"]
}`;

    const response = await getGroq().chat.completions.create({
      model: "llama-3.1-8b-instant",
      messages: [
        {
          role: "system",
          content:
            "You are a JSON-only API. You must return ONLY valid JSON. No markdown, no code fences, no explanations.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    });

    const raw = response.choices[0].message.content
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();
    const aiData = JSON.parse(raw);

    // Programmatic failsafe: always enforce user-provided values regardless of AI output
    if (overrides.workType) aiData.workType = overrides.workType;
    if (overrides.mode) aiData.mode = overrides.mode;
    if (overrides.experienceLevel)
      aiData.experienceLevel = overrides.experienceLevel;
    if (overrides.applicationDeadline)
      aiData.applicationDeadline = overrides.applicationDeadline;
    if (overrides.salary !== undefined) aiData.salary = overrides.salary;
    if (overrides.disclosed !== undefined)
      aiData.disclosed = overrides.disclosed;
    if (overrides.equity !== undefined) aiData.equity = overrides.equity;
    if (overrides.skills && overrides.skills.length > 0)
      aiData.skills = overrides.skills;
    if (overrides.location && Object.keys(overrides.location).length > 0)
      aiData.location = overrides.location;

    return aiData;
  } catch (error) {
    console.error("Error in createAiJob service:", error);
    throw new Error("Failed to create AI job");
  }
};

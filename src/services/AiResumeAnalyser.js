import {
  geminiGenerateJson,
  VERTEX_ANALYSIS_MODEL,
} from "./vertexGemini.service.js";

export const aiResumeAnalysis = async (
  title,
  description,
  experienceLevel,
  skills,
  extractedText,
) => {
  try {
    const safeResumeText = String(extractedText || "")
      .slice(0, 12000)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, " ")
      .replace(/"/g, "'");

    const prompt = `You are an expert HR recruiter and resume analyst. Analyze the following resume against the job description and provide a structured evaluation.

JOB DETAILS:
- Title: ${title}
- Description: ${description}
- Required Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}

CANDIDATE RESUME TEXT (truncated if long):
${safeResumeText}

INSTRUCTIONS:
1. Extract ALL technical skills found in the resume (frameworks, languages, tools, platforms, etc.). Return skill names as lowercase strings, e.g. "flutter", "dart", "react native", "nodejs". Do not restrict to any fixed list — extract whatever is genuinely in the resume.
2. Determine the candidate's experience level from: internship, entry-level, associate, mid-level, senior-level
3. Extract a brief summary of the candidate's work experience (e.g. "3 years in full-stack development")
4. Score the resume against the job:
   - aiScore: Overall match score (0-100)
   - jobRelevanceScore: How relevant the candidate's background is to this job (0-100)
   - jobMatchScore: How well skills and experience match the requirements (0-100)

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "extractedSkills": ["string"],
  "experienceLevel": "string",
  "extractedExperience": "string",
  "aiResumeToJobAnalysis": {
    "aiScore": number,
    "jobRelevanceScore": number,
    "jobMatchScore": number
  }
}`;

    return await geminiGenerateJson({
      model: VERTEX_ANALYSIS_MODEL,
      systemInstruction:
        "You are a JSON-only API. Return ONLY valid JSON. No markdown. Keep string values on one line; escape internal double quotes.",
      userPrompt: prompt,
      temperature: 0.2,
      maxOutputTokens: 4096,
    });
  } catch (error) {
    console.error("Error in aiResumeAnalysis service:", error);
    throw new Error("Failed to analyze resume with AI");
  }
};

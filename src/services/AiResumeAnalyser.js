import Groq from "groq-sdk";

const getGroq = () => new Groq();

export const aiResumeAnalysis = async (
  title,
  description,
  experienceLevel,
  skills,
  extractedText,
) => {
  try {
    const prompt = `You are an expert HR recruiter and resume analyst. Analyze the following resume against the job description and provide a structured evaluation.

JOB DETAILS:
- Title: ${title}
- Description: ${description}
- Required Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}

CANDIDATE RESUME TEXT:
${extractedText}

INSTRUCTIONS:
1. Extract skills from the resume that match ONLY these allowed values: javascript, react, nodejs, mongodb, express, typescript, python, django, flask, java, spring boot, c++, html, css, tailwind, aws, docker, kubernetes, git, github, sql, postgresql, firebase, nextjs, redux, graphql, rest api, linux, figma, testing
2. Determine the candidate's experience level from: internship, entry-level, associate, mid-level, senior-level
3. Extract a brief summary of the candidate's work experience (e.g. "3 years in full-stack development")
4. Score the resume against the job:
   - aiScore: Overall match score (0-100)
   - jobRelevanceScore: How relevant the candidate's background is to this job (0-100)
   - jobMatchScore: How well skills and experience match the requirements (0-100)

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "extractedSkills": [type: "string", enum: [
        "javascript",
        "react",
        "nodejs",
        "mongodb",
        "express",
        "typescript",
        "python",
        "django",
        "flask",
        "java",
        "spring boot",
        "c++",
        "html",
        "css",
        "tailwind",
        "aws",
        "docker",
        "kubernetes",
        "git",
        "github",
        "sql",
        "postgresql",
        "firebase",
        "nextjs",
        "redux",
        "graphql",
        "rest api",
        "linux",
        "figma",
        "testing",
      ]],
  "experienceLevel": "string",
  "extractedExperience": "string",
  "aiResumeToJobAnalysis": {
    "aiScore": number,
    "jobRelevanceScore": number,
    "jobMatchScore": number
  }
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

    return aiData;
  } catch (error) {
    console.error("Error in aiResumeAnalysis service:", error);
    throw new Error("Failed to analyze resume with AI");
  }
};

import Groq from "groq-sdk";

const getGroq = () => new Groq();

export const createAiJob = async (title, description, slug) => {
  try {
    const today = new Date().toISOString().split("T")[0];

    const prompt = `You are an expert HR assistant that generates structured job postings for a hiring platform.

Given the following job information, generate a complete and professional job posting.

Job Title: ${title}
Job Description: ${description}
Slug: ${slug}

INSTRUCTIONS:
- Expand the description into a detailed, professional job description (2-3 paragraphs).
- Infer the best fitting mode, workType, experienceLevel from the description.
- Set the applicationDeadline to 10 days from today (${today}).
- Choose relevant skills ONLY from this allowed list: javascript, react, nodejs, mongodb, express, typescript, python, django, flask, java, spring boot, c++, html, css, tailwind, aws, docker, kubernetes, git, github, sql, postgresql, firebase, nextjs, redux, graphql, rest api, linux, figma, testing
- Set a realistic salary (annual, in USD), equity percentage, and location.
- disclosed should be true if salary is shown publicly, false otherwise.

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "title": "string",
  "description": "string (detailed job description)",
  "slug": "string",
  "mode": "remote" | "hybrid" | "onsite",
  "workType": "full-time" | "part-time" | "contract" | "freelance",
  "experienceLevel": "internship" | "entry-level" | "associate" | "mid-level" | 
  "senior-level",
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
  "skills": [type: "string", enum : enum: [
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
    console.error("Error in createAiJob service:", error);
    throw new Error("Failed to create AI job");
  }
};

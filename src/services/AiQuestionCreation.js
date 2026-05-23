import {
  geminiGenerateJson,
  VERTEX_TEXT_MODEL,
} from "./vertexGemini.service.js";

export const createAiQuestion = async (
  jobTitle,
  jobDescription,
  skills,
  difficulty,
  experienceLevel,
) => {
  try {
    const prompt = `You are an expert technical interviewer. Generate exactly 5 ${difficulty} interview questions for a ${experienceLevel} level position.

Job Title: ${jobTitle}
Job Description: ${jobDescription}
Required Skills: ${skills.join(", ")}

INSTRUCTIONS:
- All questions should be theory-based and relevant to the job role and required skills.
- Each question should test the candidate's understanding of the required skills.
- Assign a difficulty level to each question: "easy", "medium", or "hard".
- If difficulty is "${difficulty}", all questions should be "${difficulty}" level.
- If difficulty is "mixed", assign varied difficulties across questions.

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "questions": [
    {
      "question": "string (the interview question)",
      "difficulty": "easy" | "medium" | "hard"
    }
  ]
}`;

    return await geminiGenerateJson({
      model: VERTEX_TEXT_MODEL,
      systemInstruction:
        "You are a JSON-only API. Return ONLY valid JSON. No markdown, no code fences, no explanations.",
      userPrompt: prompt,
      temperature: 0.5,
      maxOutputTokens: 1536,
    });
  } catch (error) {
    console.error("Error in createAiQuestion service:", error);
    throw new Error("Failed to create AI question");
  }
};

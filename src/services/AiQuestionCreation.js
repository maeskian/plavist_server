import Groq from "groq-sdk";

const getGroq = () => new Groq();

export const createAiQuestion = async (
  //This is coming from Job details
  jobTitle,
  jobDescription,
  skills,

  //This is direct coming from Body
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
    console.error("Error in createAiQuestion service:", error);
    throw new Error("Failed to create AI question");
  }
};

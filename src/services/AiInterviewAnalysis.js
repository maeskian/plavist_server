import { Ollama } from "ollama";
import Application from "../models/Application.js";
import Interview from "../models/Interview.js";
import Jobs from "../models/Jobs.js";
const ollama = new Ollama();

/**
 * Generates feedback for a single interview answer.
 * Called after each answer submission (background worker).
 */
export const generateAnswerFeedback = async ({
  jobId,
  applicationId,
  interviewId,
  messages,
}) => {
  console.log("Generating feedback for candidate answer using Ollama...");

  try {
    const existingJob = await Jobs.findById(jobId);
    const existingApplication = await Application.findById(applicationId);
    const existingInterview = await Interview.findById(interviewId);
    const message = messages[messages.length - 1];

    const prompt = `You are an expert technical interviewer evaluating a candidate's answer.

Job Title: ${jobTitle}
Experience Level: ${experienceLevel}

Question: ${question}
Candidate's Answer: ${answer}

Provide brief, constructive feedback on this answer. Evaluate:
1. Correctness and accuracy
2. Depth of understanding
3. Communication clarity

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "feedback": "string (2-4 sentences of constructive feedback)"
}`;

    const response = await ollama.chat({
      model: "gemma3",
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
      stream: false,
    });

    const raw = response.message.content
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();
    return JSON.parse(raw);
  } catch (error) {
    console.error("Error in generateAnswerFeedback service:", error);
    return { feedback: "Unable to generate feedback at this time." };
  }
};

/**
 * Generates a full interview analysis after all answers are submitted.
 * Called once when the interview is completed (background worker).
 * Results are stored in Interview.aiAnalysis AND Application.aiFinalInterviewAnalysis.
 */
export const generateFullInterviewAnalysis = async (
  candidateName,
  jobTitle,
  experienceLevel,
  questionsWithAnswers,
) => {
  try {
    const transcript = questionsWithAnswers
      .map(
        (qa, i) =>
          `Q${i + 1}: ${qa.question}\nAnswer: ${qa.answer}\nFeedback: ${qa.feedback || "N/A"}`,
      )
      .join("\n\n");

    const prompt = `You are an expert HR interviewer conducting a final evaluation of a candidate's AI interview.

Candidate Name: ${candidateName}
Job Title: ${jobTitle}
Experience Level Required: ${experienceLevel}

Interview Transcript:
${transcript}

Analyze the complete interview and provide a structured evaluation.

SCORING GUIDELINES:
- overallScore: Overall interview performance (0-100)
- communicationScore: How well the candidate communicates (0-100)
- technicalScore: Technical knowledge demonstrated (0-100)
- matchScore: How well candidate matches the job requirements (0-100)

RECOMMENDATION GUIDELINES:
- "strong_yes": Outstanding candidate, exceeds requirements (score > 85)
- "yes": Good candidate, meets requirements (score 70-85)
- "neutral": Average, needs human review (score 50-69)
- "no": Below requirements (score 30-49)
- "strong_no": Significantly below requirements (score < 30)

Return ONLY valid JSON with no extra text, comments, or markdown:
{
  "overallScore": number,
  "communicationScore": number,
  "technicalScore": number,
  "matchScore": number,
  "summary": "string (2-3 paragraph evaluation)",
  "strengths": ["string"],
  "weaknesses": ["string"],
  "greenFlags": ["string"],
  "redFlags": ["string"],
  "recommendation": "strong_yes" | "yes" | "neutral" | "no" | "strong_no"
}`;

    const response = await ollama.chat({
      model: "gemini-3-flash-preview",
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
      stream: false,
    });

    const raw = response.message.content
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();
    return JSON.parse(raw);
  } catch (error) {
    console.error("Error in generateFullInterviewAnalysis service:", error);
    throw new Error("Failed to generate full interview analysis");
  }
};

import Groq from "groq-sdk";

const getGroq = () => new Groq();

/**
 * Parses a JSON string from an LLM response, with a fallback sanitizer.
 * LLMs sometimes embed literal control characters (e.g. raw \n) inside JSON
 * string values, which is invalid JSON and causes JSON.parse to throw.
 * This sanitizer escapes those characters only when they appear inside string
 * literals, preserving valid JSON whitespace outside strings.
 */
function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    // Walk the string and escape control chars only inside quoted values
    let inString = false;
    let escaped = false;
    let out = "";
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (escaped) {
        out += c;
        escaped = false;
      } else if (c === "\\") {
        out += c;
        escaped = true;
      } else if (c === '"') {
        inString = !inString;
        out += c;
      } else if (inString && c.charCodeAt(0) < 0x20) {
        // Escape illegal control chars inside a JSON string value
        switch (c) {
          case "\n":
            out += "\\n";
            break;
          case "\r":
            out += "\\r";
            break;
          case "\t":
            out += "\\t";
            break;
          default:
            out += `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
        }
      } else {
        out += c;
      }
    }
    return JSON.parse(out);
  }
}

/**
 * Generates the opening greeting + first question for a new interview.
 * AI analyses the job post and applicant data to craft a personalised start.
 */
export const generateInterviewGreeting = async ({
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  settings, // interview section of AiSettings (may be null → use defaults)
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const difficulty = settings?.difficulty || "mixed";
  const behaviour = settings?.behaviour || "professional and encouraging";
  const customPrompt = settings?.customPrompt || "";

  const prompt = `You are an AI interviewer for ${companyName || "our company"}.
Your behaviour should be: ${behaviour}.
${customPrompt ? `Additional instructions from the hiring team: ${customPrompt}` : ""}

You are about to start an AI interview with the candidate.

JOB DETAILS:
- Title: ${jobTitle}
- Description: ${jobDescription}
- Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}

CANDIDATE: ${candidateName}

INSTRUCTIONS:
1. Greet the candidate warmly by name.
2. Briefly introduce yourself as the AI interviewer for this position at ${companyName || "the company"}.
3. Mention the interview will have around ${maxQuestions} questions at ${difficulty} difficulty.
4. Ask your FIRST interview question — it should be relevant to the job and skills.

Return ONLY valid JSON:
{
  "content": "string (your full greeting message including the first question)",
  "questionNumber": 1,
  "totalPlanned": ${maxQuestions},
  "difficulty": "easy" | "medium" | "hard"
}`;

  const response = await getGroq().chat.completions.create({
    model: "llama-3.1-8b-instant",
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a JSON-only API. Return ONLY valid JSON. No markdown, no code fences.",
      },
      { role: "user", content: prompt },
    ],
  });

  const raw = response.choices[0].message.content
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();
  return safeJsonParse(raw);
};

/**
 * Evaluates the candidate's answer and decides the next action:
 * - "next_question" → move on with a new question
 * - "followup"      → ask a follow-up for clarity
 * - "end"           → all planned questions asked, wrap up
 */
export const generateNextInterviewMessage = async ({
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  messages, // full conversation history [{role, content}]
  questionsAsked,
  settings,
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const difficulty = settings?.difficulty || "mixed";
  const behaviour = settings?.behaviour || "professional and encouraging";
  const followUpEnabled = settings?.followUpEnabled !== false;
  const maxFollowUps = settings?.maxFollowUps ?? 1;
  const customPrompt = settings?.customPrompt || "";

  // Build conversation transcript for context
  const transcript = messages
    .map(
      (m) => `${m.role === "ai" ? "Interviewer" : "Candidate"}: ${m.content}`,
    )
    .join("\n\n");

  const prompt = `You are an AI interviewer for ${companyName || "our company"}.
Your behaviour: ${behaviour}.
${customPrompt ? `Additional instructions: ${customPrompt}` : ""}

JOB DETAILS:
- Title: ${jobTitle}
- Description: ${jobDescription}
- Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}

Candidate: ${candidateName}
Questions asked so far: ${questionsAsked} out of ${maxQuestions} planned.
Follow-ups allowed: ${followUpEnabled ? `yes (max ${maxFollowUps} per question)` : "no"}
Difficulty: ${difficulty}

CONVERSATION SO FAR:
${transcript}

INSTRUCTIONS:
1. Evaluate the candidate's LAST answer. Consider correctness, depth, clarity.
2. Decide your action:
   - If the answer is clear enough OR follow-ups are exhausted → ask the NEXT question (action: "next_question")
   - If the answer needs more clarity and follow-ups are allowed → ask a follow-up (action: "followup")
   - If all ${maxQuestions} questions have been asked → wrap up (action: "end")
3. Provide a brief evaluation of the last answer.
4. Write your next message to the candidate.

Return ONLY valid JSON:
{
  "content": "string (your message to the candidate — feedback on their answer + next question or wrap-up)",
  "action": "next_question" | "followup" | "end",
  "evaluation": {
    "relevance": number (0-10),
    "depth": number (0-10),
    "clarity": number (0-10),
    "overall": number (0-10)
  },
  "questionNumber": number (current question number after this message),
  "difficulty": "easy" | "medium" | "hard"
}`;

  const response = await getGroq().chat.completions.create({
    model: "llama-3.1-8b-instant",
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a JSON-only API. Return ONLY valid JSON. No markdown, no code fences.",
      },
      { role: "user", content: prompt },
    ],
  });

  const raw = response.choices[0].message.content
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();
  return safeJsonParse(raw);
};
export const generateConversationAnalysis = async ({
  candidateName,
  jobTitle,
  experienceLevel,
  messages, // full conversation [{role, content, evaluation?}]
  settings, // finalAnalyser section of AiSettings (may be null)
}) => {
  const customPrompt = settings?.customPrompt || "";

  const transcript = messages
    .map((m) => {
      const label = m.role === "ai" ? "Interviewer" : "Candidate";
      let line = `${label}: ${m.content}`;
      if (m.evaluation) {
        line += `\n  [Evaluation: relevance=${m.evaluation.relevance}, depth=${m.evaluation.depth}, clarity=${m.evaluation.clarity}, overall=${m.evaluation.overall}]`;
      }
      return line;
    })
    .join("\n\n");

  const prompt = `You are an expert HR analyst conducting a final evaluation of an AI interview.
${customPrompt ? `Additional instructions from the hiring team: ${customPrompt}` : ""}

Candidate: ${candidateName}
Job Title: ${jobTitle}
Experience Level Required: ${experienceLevel}

FULL INTERVIEW TRANSCRIPT:
${transcript}

Analyze the complete interview and provide a structured evaluation.

SCORING (0-100):
- overallScore: Overall performance
- communicationScore: Communication quality
- technicalScore: Technical knowledge
- matchScore: Job-requirement match

RECOMMENDATION:
- "strong_yes": score > 85
- "yes": score 70-85
- "neutral": score 50-69
- "no": score 30-49
- "strong_no": score < 30

Return ONLY valid JSON:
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

  const response = await getGroq().chat.completions.create({
    model: "llama-3.1-8b-instant",
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "You are a JSON-only API. Return ONLY valid JSON. No markdown, no code fences.",
      },
      { role: "user", content: prompt },
    ],
  });

  const raw = response.choices[0].message.content
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();
  return safeJsonParse(raw);
};

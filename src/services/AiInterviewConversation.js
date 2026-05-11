import Groq from "groq-sdk";

const getGroq = () => new Groq();

/**
 * Safe JSON parse with control-char escaping fallback.
 * Keeps the original implementation.
 */
function safeJsonParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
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
 * Generates opening greeting + first question.
 * Now supports both job_specific and general interviews.
 */
export const generateInterviewGreeting = async ({
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  settings,
  interviewType = "job_specific",
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const difficulty = settings?.difficulty || "mixed";
  const behaviour = settings?.behaviour || "professional and encouraging";
  const customPrompt = settings?.customPrompt || "";

  const isGeneral = interviewType === "general" || !jobTitle;

  const contextBlock = isGeneral
    ? `INTERVIEW TYPE: GENERAL SKILLS & BEHAVIORAL ASSESSMENT
This is a general interview to evaluate the candidate's problem-solving approach, communication, teamwork, and overall professional thinking.
It is NOT tied to one specific job. Use the candidate's background and the skills they mentioned: ${Array.isArray(skills) ? skills.join(", ") : "general professional skills"}.`
    : `JOB DETAILS:
- Title: ${jobTitle}
- Description: ${jobDescription}
- Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}`;

  const prompt = `You are an AI interviewer for ${companyName || "our company"}.
Your behaviour should be: ${behaviour}.
${customPrompt ? `Additional instructions from the hiring team: ${customPrompt}` : ""}

${contextBlock}

CANDIDATE: ${candidateName}

INSTRUCTIONS:
1. Greet the candidate warmly by name.
2. Briefly introduce yourself as the AI interviewer.
3. Mention the interview will have around ${maxQuestions} questions at ${difficulty} difficulty.
4. Ask your FIRST interview question — make it relevant to ${isGeneral ? "general professional skills and behavioral scenarios" : "the job and skills above"}.

Return ONLY valid JSON (no markdown, no extra text):
{
  "content": "string (full greeting + first question)",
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
 * Generates next message after candidate answer.
 * Hardened with try/catch + defaults so we NEVER break the interview flow.
 */
export const generateNextInterviewMessage = async ({
  jobTitle,
  jobDescription,
  experienceLevel,
  skills,
  candidateName,
  companyName,
  messages,
  questionsAsked,
  settings,
  interviewType = "job_specific",
}) => {
  const maxQuestions = settings?.maxQuestions || 5;
  const difficulty = settings?.difficulty || "mixed";
  const behaviour = settings?.behaviour || "professional and encouraging";
  const followUpEnabled = settings?.followUpEnabled !== false;
  const maxFollowUps = settings?.maxFollowUps ?? 1;
  const customPrompt = settings?.customPrompt || "";

  const isGeneral = interviewType === "general" || !jobTitle;

  const transcript = messages
    .map(
      (m) => `${m.role === "ai" ? "Interviewer" : "Candidate"}: ${m.content}`,
    )
    .join("\n\n");

  const contextBlock = isGeneral
    ? `INTERVIEW TYPE: GENERAL SKILLS ASSESSMENT
This is a general behavioral and problem-solving interview (not job-specific technical).
Focus on how the candidate thinks, communicates, handles ambiguity, and works with others.
Candidate background/skills: ${Array.isArray(skills) ? skills.join(", ") : "professional experience"}`
    : `JOB DETAILS:
- Title: ${jobTitle}
- Description: ${jobDescription}
- Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}`;

  const prompt = `You are an AI interviewer for ${companyName || "our company"}.
Your behaviour: ${behaviour}.
${customPrompt ? `Additional instructions: ${customPrompt}` : ""}

${contextBlock}

Candidate: ${candidateName}
Questions asked so far: ${questionsAsked} out of ${maxQuestions} planned.
Follow-ups allowed per question: ${followUpEnabled ? maxFollowUps : 0}
Difficulty: ${difficulty}

CONVERSATION SO FAR:
${transcript}

INSTRUCTIONS:
1. Evaluate the candidate's LAST answer only (relevance, depth, clarity 0-10).
2. Choose action:
   - "followup" → answer needs more detail AND we still have follow-up budget for this question
   - "next_question" → answer is clear enough OR follow-ups exhausted → ask a brand NEW question
   - "end" → we have asked enough questions (${questionsAsked} >= ${maxQuestions - 1})
3. Your message to the candidate must contain: short feedback on their answer + the next question (or wrap-up).
4. YOU MUST RETURN ALL THESE FIELDS — never omit any:

{
  "content": "string (what you say to the candidate right now)",
  "action": "next_question" | "followup" | "end",
  "evaluation": {
    "relevance": number (0-10),
    "depth": number (0-10),
    "clarity": number (0-10),
    "overall": number (0-10)
  },
  "questionNumber": number (question number you are asking in THIS message),
  "difficulty": "easy" | "medium" | "hard"
}

Return ONLY the JSON object.`;

  try {
    const response = await getGroq().chat.completions.create({
      model: "llama-3.1-8b-instant",
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are a strict JSON-only API. Return ONLY one valid JSON object with ALL required keys. No markdown, no explanations.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.6,
    });

    const raw = response.choices[0].message.content
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();

    let data = safeJsonParse(raw);

    if (!data || typeof data !== "object")
      throw new Error("Invalid LLM response shape");

    // === DEFENSIVE DEFAULTS — this is what prevents "no content" and "Qundefined" bugs ===
    data.content = String(
      data.content ||
        "Thank you for your answer. Let's continue with the next question.",
    ).trim();
    if (!["next_question", "followup", "end"].includes(data.action)) {
      data.action =
        questionsAsked >= maxQuestions - 1 ? "end" : "next_question";
    }
    data.questionNumber = Number(data.questionNumber) || questionsAsked + 1;
    data.evaluation = data.evaluation || {};
    data.evaluation.relevance = Number(data.evaluation.relevance) || 6;
    data.evaluation.depth = Number(data.evaluation.depth) || 6;
    data.evaluation.clarity = Number(data.evaluation.clarity) || 7;
    data.evaluation.overall = Number(data.evaluation.overall) || 6;
    data.difficulty = ["easy", "medium", "hard"].includes(data.difficulty)
      ? data.difficulty
      : "medium";

    return data;
  } catch (error) {
    console.error(
      "[generateNextInterviewMessage] LLM/parse failed — using safe fallback:",
      error.message,
    );

    const fallbackAction =
      questionsAsked >= maxQuestions - 1 ? "end" : "next_question";
    return {
      content:
        "Thanks for that response. I'll note it and we can move forward.",
      action: fallbackAction,
      evaluation: { relevance: 5, depth: 5, clarity: 6, overall: 5 },
      questionNumber: questionsAsked + 1,
      difficulty: "medium",
    };
  }
};

/**
 * Final analysis — unchanged, already solid.
 */
export const generateConversationAnalysis = async ({
  candidateName,
  jobTitle,
  experienceLevel,
  messages,
  settings,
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
Job Title: ${jobTitle || "General Interview"}
Experience Level Required: ${experienceLevel || "Not specified"}

FULL INTERVIEW TRANSCRIPT:
${transcript}

Analyze the complete interview and provide a structured evaluation.

SCORING (0-100):
- overallScore, communicationScore, technicalScore, matchScore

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

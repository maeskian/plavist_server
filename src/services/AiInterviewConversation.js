import Groq from "groq-sdk";

const getGroq = () => new Groq();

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

/** Strip internal scoring language from text the candidate will hear. */
function sanitizeSpokenContent(text) {
  let content = String(text || "").trim();
  const scorePatterns = [
    /\b(relevance|depth|clarity|overall)\s*(score)?\s*[:=]?\s*\d+(\s*\/\s*10)?/gi,
    /\bscored\s+\d+/gi,
    /\byour\s+(last\s+)?answer\s+(scored|received|got)\b/gi,
    /\blet'?s\s+move\s+on\s+to\s+the\s+next\s+question\b(?!\s*[:.]\s*.+\?)/gi,
    /\bi\s+would\s+have\s+liked\s+to\s+see\s+more\b/gi,
    /\bunfortunately\b/gi,
  ];
  for (const pattern of scorePatterns) {
    content = content.replace(pattern, "").trim();
  }
  return content.replace(/\s{2,}/g, " ").trim();
}

const SPOKEN_RULES = `
SPOKEN MESSAGE RULES (critical — the candidate only hears "content"):
- Speak naturally as a friendly human interviewer. Never mention scores, relevance, depth, clarity, or ratings.
- Never lecture, reject, or say the candidate failed an answer.
- For "followup": ask exactly ONE short clarifying question (must end with "?").
- For "next_question": one brief acknowledgment (max 1 sentence), then ask ONE clear new interview question (must end with "?").
- For "end": thank the candidate warmly and say the interview is complete. Do NOT ask another question.
- NEVER say "let's move on to the next question" without immediately asking that question in the same message.
`;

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
Evaluate problem-solving, communication, teamwork, and professional judgment.
Candidate skills/background: ${Array.isArray(skills) ? skills.join(", ") : "general professional experience"}.`
    : `JOB DETAILS:
- Title: ${jobTitle}
- Description: ${jobDescription}
- Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}`;

  const prompt = `You are an AI interviewer for ${companyName || "Plavist"}.
Behaviour: ${behaviour}.
${customPrompt ? `Hiring team notes: ${customPrompt}` : ""}
${SPOKEN_RULES}

${contextBlock}

CANDIDATE: ${candidateName}

TASK:
1. Greet the candidate by name and introduce yourself briefly as their AI interviewer.
2. Say this interview has about ${maxQuestions} questions (${difficulty} difficulty).
3. Ask QUESTION 1 immediately in the same message. The question must be specific and end with "?".

Return ONLY valid JSON:
{
  "content": "greeting + first interview question ending with ?",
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
          "You are a JSON-only API. Return ONLY valid JSON. No markdown.",
      },
      { role: "user", content: prompt },
    ],
    temperature: 0.5,
  });

  const raw = response.choices[0].message.content
    .replace(/```json\n?/g, "")
    .replace(/```\n?/g, "")
    .trim();
  const data = safeJsonParse(raw);
  data.content = sanitizeSpokenContent(data.content);
  if (!data.content.includes("?")) {
    data.content +=
      " To start, can you tell me about a recent challenge you solved at work or in a project?";
  }
  return data;
};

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

  // Force end when all planned questions have been asked
  if (questionsAsked >= maxQuestions) {
    return {
      content:
        "Thank you for your thoughtful answers today. That completes our interview — we appreciate your time and will be in touch with next steps soon.",
      action: "end",
      evaluation: { relevance: 7, depth: 7, clarity: 7, overall: 7 },
      questionNumber: questionsAsked,
      difficulty: "medium",
    };
  }

  const transcript = messages
    .map(
      (m) => `${m.role === "ai" ? "Interviewer" : "Candidate"}: ${m.content}`,
    )
    .join("\n\n");

  const contextBlock = isGeneral
    ? `INTERVIEW TYPE: GENERAL SKILLS ASSESSMENT (behavioral / problem-solving, not job-specific coding).
Candidate background: ${Array.isArray(skills) ? skills.join(", ") : "professional experience"}`
    : `JOB DETAILS:
- Title: ${jobTitle}
- Description: ${jobDescription}
- Experience Level: ${experienceLevel}
- Required Skills: ${Array.isArray(skills) ? skills.join(", ") : skills}`;

  const remainingQuestions = maxQuestions - questionsAsked;
  const mustEndNext = questionsAsked >= maxQuestions - 1;

  const prompt = `You are an AI interviewer for ${companyName || "Plavist"}.
Behaviour: ${behaviour}.
${customPrompt ? `Hiring team notes: ${customPrompt}` : ""}
${SPOKEN_RULES}

${contextBlock}

Candidate: ${candidateName}
Questions already asked (full questions, not follow-ups): ${questionsAsked} of ${maxQuestions}
Remaining new questions: ${remainingQuestions}
Follow-ups allowed per question: ${followUpEnabled ? maxFollowUps : 0}
Difficulty: ${difficulty}
${mustEndNext ? "IMPORTANT: This is the LAST question round. After the candidate answers, you must use action 'end'." : ""}

CONVERSATION:
${transcript}

INTERNAL STEPS (evaluation is internal only — never say scores aloud):
1. Silently rate the candidate's LAST answer (relevance, depth, clarity 0-10).
2. Choose action:
   - "followup" ONLY if the last answer is too vague AND follow-ups remain for this question
   - "next_question" if the answer is acceptable OR follow-ups are exhausted AND more questions remain (${questionsAsked} < ${maxQuestions})
   - "end" if ${questionsAsked} >= ${maxQuestions} OR this was the final question (${mustEndNext})

Return ONLY JSON with ALL fields:
{
  "content": "what you say aloud — MUST include a clear question ending with ? unless action is end",
  "action": "next_question" | "followup" | "end",
  "evaluation": {
    "relevance": number,
    "depth": number,
    "clarity": number,
    "overall": number
  },
  "questionNumber": number,
  "difficulty": "easy" | "medium" | "hard"
}`;

  try {
    const response = await getGroq().chat.completions.create({
      model: "llama-3.1-8b-instant",
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "You are a strict JSON-only API. Return ONLY one valid JSON object. No markdown.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.45,
    });

    const raw = response.choices[0].message.content
      .replace(/```json\n?/g, "")
      .replace(/```\n?/g, "")
      .trim();

    let data = safeJsonParse(raw);

    if (!data || typeof data !== "object")
      throw new Error("Invalid LLM response shape");

    data.content = sanitizeSpokenContent(
      data.content ||
        "Thank you for sharing that. Could you elaborate with a specific example?",
    );

    if (!["next_question", "followup", "end"].includes(data.action)) {
      data.action = mustEndNext || questionsAsked >= maxQuestions
        ? "end"
        : "next_question";
    }

    // Server-side guardrails
    if (questionsAsked >= maxQuestions) {
      data.action = "end";
    } else if (mustEndNext && data.action === "next_question") {
      data.action = "end";
    }

    if (data.action !== "end" && !data.content.includes("?")) {
      const fallbacks = isGeneral
        ? [
            "Can you walk me through a specific situation where you had to solve a difficult problem?",
            "How do you typically handle disagreements with teammates on a project?",
            "Tell me about a time you had to learn something new quickly for work.",
          ]
        : [
            "Can you describe a project where you used the skills required for this role?",
            "What was the most challenging technical decision you made recently?",
          ];
      const pick = fallbacks[questionsAsked % fallbacks.length];
      data.content = `${data.content} ${pick}`.trim();
    }

    if (data.action === "end") {
      data.content =
        data.content ||
        "Thank you for completing this interview. We appreciate your time and will follow up with next steps.";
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
    const fallbackQuestion =
      "Could you share one specific example from your experience that shows how you approach challenges?";

    return {
      content:
        fallbackAction === "end"
          ? "Thank you for your answers today. That completes our interview."
          : `Thanks for sharing that. ${fallbackQuestion}`,
      action: fallbackAction,
      evaluation: { relevance: 5, depth: 5, clarity: 6, overall: 5 },
      questionNumber: questionsAsked + 1,
      difficulty: "medium",
    };
  }
};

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

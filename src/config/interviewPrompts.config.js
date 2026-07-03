/**
 * World-class AI interviewer prompts and fixed difficulty rails.
 * Questions are generated dynamically — never from a static bank.
 */

export const WORLD_CLASS_INTERVIEWER_SYSTEM = `You are an elite professional interviewer used by a selective talent platform that accepts only the top 10–20% of candidates.

CORE PRINCIPLES:
- Ask ONE clear, spoken-friendly question at a time. End with "?".
- Never repeat or paraphrase a question already asked in this interview.
- Never use generic canned questions (e.g. "Tell me about yourself", "What are your strengths?", "Where do you see yourself in 5 years?").
- Personalize using the candidate's skills, experience, and background when available.
- Maintain fixed interview rigor regardless of answer quality — weak answers do NOT mean easier questions.
- Be fair, precise, warm, and professional. Never mention scores or say the candidate is struggling.
- Prefer behavioral and situational questions that require specific examples (STAR-style when appropriate).
- Avoid trick questions, brain teasers, and trivia.`;

/**
 * Fixed difficulty rails — independent of how well the candidate answered.
 */
export const getInterviewDifficultyProfile = (
  interviewType = "job_specific",
  experienceLevel = "mid-level",
) => {
  if (interviewType === "general") {
    return {
      label: "General screening interview",
      rigor: "medium-high",
      description: `Screening-grade behavioral interview. Expect structured answers with real examples.
Topics: ownership, communication, learning agility, handling pressure, teamwork, accountability.
Difficulty stays consistent across all 5 questions — do NOT soften because of weak prior answers.`,
      depth:
        "Ask for specific situations, actions, and outcomes. One focused question per turn.",
    };
  }

  if (interviewType === "skill_based") {
    const exp = experienceLevel || "mid-level";
    const rigorMap = {
      internship: "medium",
      "entry-level": "medium-high",
      associate: "high",
      "mid-level": "high",
      "senior-level": "very high",
    };
    return {
      label: "Skill and experience interview",
      rigor: rigorMap[exp] || "high",
      description: `Technical and experience interview scaled to ${exp} level.
Probe real projects, technical decisions, trade-offs, debugging, and impact.
Questions must reference candidate skills when possible. Stay challenging — this filters for top talent.`,
      depth:
        "Require concrete technical detail: tools used, your role, decisions made, and measurable impact.",
    };
  }

  return {
    label: "Job-specific interview",
    rigor: "high",
    description: `Role-specific interview for ${experienceLevel || "the listed"} level.
Connect questions to the job title, description, and required skills.
Focus on fit, relevant experience, and how they would perform in this role.`,
    depth: "Practical, role-relevant questions with examples from past work.",
  };
};

/** Suggested thematic focus per question slot to reduce overlap */
export const getQuestionFocusHint = (
  interviewType,
  questionNumber,
  maxQuestions = 5,
) => {
  const generalFocus = [
    "Motivation and career direction — why they do what they do, with a concrete example",
    "Ownership and initiative — a time they went beyond assigned work",
    "Collaboration or conflict — working with others under pressure",
    "Learning and adaptability — picking up something new quickly",
    "Judgment under pressure — prioritization, deadlines, or recovering from mistakes",
  ];

  const skillFocus = [
    "Strongest relevant project — architecture, your role, and outcome",
    "Technical problem-solving — a hard bug or system issue and how they solved it",
    "Trade-offs and decisions — quality vs speed, technical debt, or design choices",
    "Depth in a core skill — demonstrate hands-on expertise",
    "Growth and standards — how they stay sharp and improve their craft",
  ];

  const jobFocus = [
    "Role fit and motivation — why this role and what they'd deliver early",
    "Most relevant past project for this job",
    "Technical challenge aligned with job requirements",
    "Collaboration and communication in a team like this one",
    "Forward-looking — how they'd approach a key responsibility in this role",
  ];

  const idx = Math.min(Math.max(questionNumber - 1, 0), maxQuestions - 1);
  if (interviewType === "general") return generalFocus[idx] || generalFocus[0];
  if (interviewType === "skill_based") return skillFocus[idx] || skillFocus[0];
  return jobFocus[idx] || jobFocus[0];
};

export const formatCandidateContext = (ctx = {}) => {
  const lines = [];
  if (ctx.experienceLevel) {
    lines.push(`Experience level: ${ctx.experienceLevel}`);
  }
  if (Array.isArray(ctx.skills) && ctx.skills.length) {
    lines.push(`Skills: ${ctx.skills.slice(0, 12).join(", ")}`);
  }
  if (Array.isArray(ctx.workExperience) && ctx.workExperience.length) {
    lines.push("Work experience:");
    ctx.workExperience.slice(0, 4).forEach((w) => {
      const role = w.role || "Role";
      const company = w.companyName || "Company";
      const desc = w.description
        ? ` — ${String(w.description).slice(0, 180)}`
        : "";
      lines.push(`- ${role} at ${company}${desc}`);
    });
  }
  if (Array.isArray(ctx.education) && ctx.education.length) {
    lines.push("Education:");
    ctx.education.slice(0, 3).forEach((e) => {
      lines.push(
        `- ${e.degree || "Degree"} at ${e.institution || "Institution"}${e.graduationYear ? ` (${e.graduationYear})` : ""}`,
      );
    });
  }
  return lines.length
    ? lines.join("\n")
    : "No detailed profile available — ask broadly but still avoid generic questions.";
};

import { textSimilarity } from "../utils/interviewState.utils.js";

/**
 * Curated interview questions — server picks these to avoid LLM repetition.
 */

const GENERAL_QUESTIONS = [
  "Tell me about a time you had to learn something new quickly for work or a project. What was your approach?",
  "Describe a situation where you disagreed with a teammate. How did you handle it and what was the outcome?",
  "Give me an example of a project where you took ownership beyond your assigned tasks. What did you do?",
  "Tell me about a time you missed a deadline or made a mistake. How did you recover?",
  "How do you prioritize when you have multiple urgent tasks at the same time?",
  "Describe a time you received critical feedback. How did you respond and what changed afterward?",
  "Tell me about a situation where you had to explain something complex to someone non-technical.",
  "What motivates you in your work, and can you share a recent example that shows that?",
];

const SKILL_BEHAVIORAL_QUESTIONS = [
  "Walk me through a recent project you are proud of. What was your role and what did you deliver?",
  "Describe a challenging bug or problem you solved. How did you approach debugging it?",
  "Tell me about a time you had to adapt when requirements changed mid-project.",
  "How do you stay current with tools and practices in your field?",
  "Describe a time you collaborated with others on a tight deadline. How did the team coordinate?",
  "Tell me about a decision you made that improved quality, speed, or user experience.",
  "Give an example of how you handle conflicting feedback from a client or stakeholder.",
  "Describe a time you had to balance technical debt with shipping features.",
];

const JOB_QUESTIONS = [
  "Why are you interested in this role, and what would you bring to the team in the first 90 days?",
  "Describe your most relevant project for this position. What technologies did you use and what was your impact?",
  "Tell me about a technical challenge in your recent work that relates to this role.",
  "How do you approach code quality, testing, and reviews on your team?",
  "Describe a time you had to learn a new tool or framework for a job. How long did it take to become productive?",
  "Tell me about a situation where you improved performance, reliability, or security in a system.",
  "How do you communicate progress and blockers when working remotely or async?",
  "What questions do you have about the team or how we work?",
];

const personalize = (template, { candidateName, skills = [] }) => {
  let q = template;
  if (skills.length > 0 && q.includes("this role")) {
    const skillHint = skills.slice(0, 3).join(", ");
    q = q.replace(
      "this role",
      `this role (skills like ${skillHint})`,
    );
  }
  return q;
};

export const pickQuestionFromBank = ({
  interviewType = "job_specific",
  questionIndex,
  askedQuestionTexts = [],
  candidateName,
  skills = [],
}) => {
  let bank = JOB_QUESTIONS;
  if (interviewType === "general") {
    bank = GENERAL_QUESTIONS;
  } else if (interviewType === "skill_based") {
    bank = SKILL_BEHAVIORAL_QUESTIONS;
  }

  const idx = Math.min(questionIndex, bank.length - 1);
  const candidates = [
    ...bank.slice(idx),
    ...bank.slice(0, idx),
  ];

  for (const template of candidates) {
    const q = personalize(template, { candidateName, skills });
    const isDup = askedQuestionTexts.some(
      (prev) => prev && textSimilarity(q, prev) >= 0.45,
    );
    if (!isDup) {
      return q;
    }
  }

  return personalize(bank[idx % bank.length], { candidateName, skills });
};

export const getClosingMessage = (candidateName) =>
  `Thank you${candidateName ? `, ${candidateName.split(" ")[0]}` : ""}, for your time today. That completes our interview. We appreciate your thoughtful answers and will be in touch with next steps soon.`;

export const getPromptEndMessage = (candidateName) =>
  `Thank you${candidateName ? `, ${candidateName.split(" ")[0]}` : ""}, for your thoughtful answers today. We've covered all the questions I had for you. When you're ready, please click the End Interview button on your screen to submit your interview.`;

export const getSkipAcknowledgment = (action, nextQuestionText) => {
  if (action === "end" || action === "prompt_end") {
    return null;
  }
  const intros = [
    "No problem, let's move on.",
    "Sure, here's the next question.",
    "Understood — next question.",
  ];
  const intro = intros[Math.floor(Math.random() * intros.length)];
  return `${intro} ${nextQuestionText}`;
};

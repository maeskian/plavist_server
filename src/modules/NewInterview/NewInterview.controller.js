// Live interview WebSocket — one Gemini Live connection per stage.
// Interviewer persona + Live config come from the Interviewer model (attached on the pipeline stage).

import { GoogleGenAI } from "@google/genai";
import Interview from "../../models/Interview.js";
import InterviewSession from "../../models/InterviewSession.js";
import Interviewer from "../../models/Interviewer.js";
import { redisConnection } from "../../config/Connection.js";
import {
  sendErrorRes,
  sendSuccessRes,
} from "../../utils/sendResponse.utils.js";
import {
  stripControlTags,
  isUsableSpokenText,
} from "../../utils/interviewControlTags.utils.js";
import {
  geminiGenerateContent,
  geminiGenerateJson,
  JSON_ONLY_SYSTEM_INSTRUCTION,
} from "../../services/vertexGemini.service.js";
import { safeJsonParse } from "../../utils/safeJsonParse.utils.js";
import { defaultInterviewerKey } from "../../utils/seedInterviewers.utils.js";
import {
  fillInterviewerInstruction,
  buildLiveConnectConfig,
} from "../../utils/interviewerLive.utils.js";

const LOG = "[NewInterview]";
const ai = new GoogleGenAI({
  vertexai: true,
  project: process.env.GCP_PROJECT_ID,
  location: process.env.GCP_LOCATION,
});

const CONTEXT_TTL = 60 * 60 * 3; // 3 hours
const MAX_RECONNECTS = 5;
const ctxKey = (token, stageOrder) =>
  `interview:context:${token}:${stageOrder}`;

// Match exercise language to job skills — never random Python for a React role.
const LANG_FROM_SKILL = [
  { re: /react|next\.?js/i, lang: "React" },
  { re: /typescript|\bts\b/i, lang: "TypeScript" },
  { re: /javascript|\bjs\b|node\.?js|express|vue|angular|frontend/i, lang: "JavaScript" },
  { re: /python|django|flask|fastapi/i, lang: "Python" },
  { re: /java(?!script)/i, lang: "Java" },
  { re: /\bgo\b|golang/i, lang: "Go" },
  { re: /ruby|rails/i, lang: "Ruby" },
  { re: /php|laravel/i, lang: "PHP" },
  { re: /c#|\.net|csharp/i, lang: "C#" },
  { re: /swift|ios|kotlin|android/i, lang: "Mobile" },
  { re: /sql|postgres|mysql/i, lang: "SQL" },
];

const DEFAULT_WEB_LANGS = ["JavaScript", "TypeScript", "React"];

/** Pick a stack from job skills; skip languages already used this round. */
const pickCodeLanguage = (skills = [], exclude = []) => {
  const skip = new Set(
    (exclude || []).map((l) => String(l).toLowerCase().trim()).filter(Boolean),
  );
  const matched = [];
  for (const skill of skills || []) {
    for (const rule of LANG_FROM_SKILL) {
      if (!rule.re.test(String(skill))) continue;
      if (skip.has(rule.lang.toLowerCase())) continue;
      if (!matched.includes(rule.lang)) matched.push(rule.lang);
    }
  }
  if (matched.length) return matched[0];
  const fallback = DEFAULT_WEB_LANGS.find((l) => !skip.has(l.toLowerCase()));
  return fallback || "JavaScript";
};

const FALLBACK_CODE_TASK = {
  title: "Product List Component Review",
  language: "REACT_JS",
  instructions:
    "Review the code on screen and explain bugs and fixes out loud.",
  code: `import { useState, useEffect } from "react";

function ProductList() {
  const [products, setProducts] = useState(null);
  const [loading, setLoading] = useState(false);

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const res = await fetch("https://dummyjson.com/products?limit=3");
      const data = await res.json();
      setProducts(data.products);
    } catch (err) {
      console.log(err);
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  if (loading) return <p>Loading...</p>;

  return (
    <div className="grid">
      {products.map((p) => (
        <div>
          <img src={p.thumbnail} />
          <h3>{p.title}</h3>
          <span>{p.price}</span>
        </div>
      ))}
    </div>
  );
}

export default ProductList;`,
};

// ---------- helpers ----------

const skillsOf = (c) =>
  Array.isArray(c.skills) ? c.skills.join(", ") : c.skills || "general";

const appendStt = (prev, chunk) => {
  if (!chunk) return prev || "";
  if (!prev) return chunk;
  const needSpace =
    !/\s$/.test(prev) &&
    /^[A-Za-z(]/.test(chunk[0]) &&
    /[A-Za-z0-9),.!?:;'"\]]$/.test(prev.slice(-1));
  return needSpace ? `${prev} ${chunk}` : prev + chunk;
};

// Compact summary on reconnect — never replay the full transcript (context bloat).
const buildResumeSummary = (turns) => {
  if (!turns?.length)
    return "This is the very start of the round. Nothing has happened yet.";
  const recent = turns.slice(-4);
  const line = recent
    .map(
      (t) =>
        `${t.role === "ai" ? "You" : "Candidate"}: ${String(t.text).slice(0, 160)}`,
    )
    .join(" || ");
  return `[RESUME STATE] The round was interrupted and reconnected. Recent exchange for context: ${line}. Continue naturally from here — do not restart the intro, do not repeat a question already answered.`;
};

/** Resolve Interviewer doc for a pipeline stage (by interviewerKey, with safe default). */
const loadInterviewerForStage = async (stage, jobTypeHint = "coding") => {
  const key =
    stage?.interviewerKey ||
    defaultInterviewerKey(stage?.type, jobTypeHint);
  let interviewer = await Interviewer.findOne({ key, isActive: true });
  if (!interviewer) {
    // Fallback if seed missing for some reason
    const fallbackKey = defaultInterviewerKey(stage?.type, jobTypeHint);
    interviewer = await Interviewer.findOne({
      key: fallbackKey,
      isActive: true,
    });
  }
  return interviewer;
};

const generateBuggyCodeTask = async (context, { excludeLanguages = [] } = {}) => {
  const language = pickCodeLanguage(context.skills || [], excludeLanguages);

  const userPrompt = `Create a short code review exercise for a ${context.jobTitle} interview.
Candidate skills (must align): ${skillsOf(context)}
REQUIRED language/stack for THIS exercise: ${language}
You MUST write real ${language} code — not another language. Do not switch stacks.

Return ONLY a JSON object with keys: title, language, code, instructions.
Rules for "code":
- 15-25 lines of authentic ${language}
- 2-3 realistic subtle bugs (no BUG/FIXME/TODO comments)
- Escape every newline as \\n and every quote as \\" so the JSON is valid
"language" field must be exactly "${language}"
"instructions" must only say to review aloud — no hints.
Do NOT use a product-list fetch example. Avoid repeating a prior exercise title if possible.`;

  const text = await geminiGenerateContent({
    userPrompt,
    systemInstruction: JSON_ONLY_SYSTEM_INSTRUCTION,
    responseMimeType: "application/json",
    temperature: 0.4,
    maxOutputTokens: 4096,
  });

  let raw;
  try {
    raw = safeJsonParse(text);
  } catch {
    raw = await geminiGenerateJson({
      userPrompt,
      temperature: 0.3,
      maxOutputTokens: 4096,
    });
  }

  const code =
    (typeof raw?.code === "string" && raw.code.trim()) ||
    (Array.isArray(raw?.code) ? raw.code.join("\n").trim() : "") ||
    (typeof raw?.sourceCode === "string" && raw.sourceCode.trim()) ||
    "";

  if (!code) {
    console.error(
      `${LOG} code gen payload keys=`,
      raw && typeof raw === "object" ? Object.keys(raw) : typeof raw,
      "preview=",
      String(text || "").slice(0, 240),
    );
    throw new Error("Code generation returned no code");
  }

  return {
    title: String(raw.title || `${language} Review`).slice(0, 120),
    language: String(raw.language || language).slice(0, 40),
    code,
    instructions: String(
      raw.instructions ||
        "Review the code on screen and explain bugs and fixes out loud.",
    ).slice(0, 300),
  };
};

// ---------- HTTP: get interview details / prep context ----------

const getInterviewDetailsByToken = async (req, res) => {
  try {
    const { token } = req.params;
    const interview = await Interview.findOne({ token })
      .populate("jobId", "title description skills experienceLevel type")
      .populate("companyId", "name");
    if (!interview) return sendErrorRes(res, 404, null, "Interview not found");

    const stages = interview.stagesSnapshot || [];

    if (interview.status === "completed" || interview.status === "analyzed") {
      return sendSuccessRes(res, 200, "Interview context ready", {
        interviewId: interview._id.toString(),
        token,
        candidateName: interview.candidateName,
        jobTitle: interview.jobId?.title || "",
        companyName: interview.companyId?.name || "the company",
        status: interview.status,
        currentStageIndex: interview.currentStageIndex,
        totalStages: stages.length,
      });
    }

    const stageOrder = interview.currentStageIndex || 0;
    const stage = stages[stageOrder];
    if (!stage)
      return sendErrorRes(res, 400, null, "No stage found for current index");

    if (!["verbal_round", "code_review_round"].includes(stage.type)) {
      return sendErrorRes(
        res,
        400,
        null,
        `Stage type "${stage.type}" is not supported yet.`,
      );
    }

    const jobType = interview.jobId?.type || "coding";
    const interviewer = await loadInterviewerForStage(stage, jobType);
    if (!interviewer) {
      return sendErrorRes(
        res,
        500,
        null,
        "Interviewer not configured. Restart the server to seed interviewers.",
      );
    }

    let session = await InterviewSession.findOne({
      interviewId: interview._id,
      stageOrder,
    });
    if (!session) {
      const isCode = stage.type === "code_review_round";
      // Upsert avoids E11000 if another request created this stage session first
      session = await InterviewSession.findOneAndUpdate(
        { interviewId: interview._id, stageOrder },
        {
          $setOnInsert: {
            interviewId: interview._id,
            stageOrder,
            stageType: stage.type,
            stageConfig: stage.config || {},
            durationMinutes: stage.durationMinutes,
            status: "pending",
            turns: [],
            codeReviewsRemaining: isCode ? (stage.config?.reviewCount ?? 2) : 0,
            activeCodeTask: null,
            codeTasks: [],
          },
        },
        { upsert: true, returnDocument: "after" },
      );
    } else if (
      session.status === "completed" &&
      !(session.turns && session.turns.length)
    ) {
      session.status = "pending";
      session.completedAt = null;
      session.startedAt = null;
      await session.save();
    }

    const context = {
      interviewId: interview._id.toString(),
      token,
      candidateName: interview.candidateName,
      jobTitle: interview.jobId?.title || "",
      companyName: interview.companyId?.name || "the company",
      skills: interview.jobId?.skills || [],
      jobDescription: interview.jobId?.description || "",
      jobType,
      sessionId: session._id.toString(),
      status: interview.status,
      sessionStatus: session.status,
      activeCodeTask: session.activeCodeTask || null,
      codeReviewsRemaining: session.codeReviewsRemaining ?? 0,
      stageOrder,
      stageType: session.stageType,
      stageLabel: stage.label || session.stageType,
      stageConfig: session.stageConfig || {},
      durationMinutes: session.durationMinutes,
      // Interviewer attached to this round
      interviewerKey: interviewer.key,
      interviewerName: interviewer.name,
      totalStages: stages.length,
      turnCount: session.turns?.length || 0,
      stages: stages.map((s) => ({
        order: s.order,
        type: s.type,
        label: s.label,
        durationMinutes: s.durationMinutes,
        interviewerKey: s.interviewerKey,
      })),
      startedAt: session.startedAt || null,
    };

    await redisConnection.set(
      ctxKey(token, stageOrder),
      JSON.stringify(context),
      "EX",
      CONTEXT_TTL,
    );
    return sendSuccessRes(res, 200, "Interview context ready", context);
  } catch (error) {
    console.error(`${LOG} getInterviewDetailsByToken`, error);
    return sendErrorRes(res, 500, null, error.message);
  }
};

// ---------- WebSocket: live interview session ----------

const handleInterviewSession = async (ws, req) => {
  const token = new URL(req.url, "http://localhost").searchParams.get("token");
  if (!token) return ws.close();
  const send = (p) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(p));

  const interviewDoc = await Interview.findOne({ token });
  if (!interviewDoc) {
    send({ event: "error", message: "Interview not found." });
    return ws.close();
  }
  if (["completed", "analyzed"].includes(interviewDoc.status)) {
    send({ event: "prompt-end" });
    return ws.close();
  }

  const stageOrder = interviewDoc.currentStageIndex || 0;
  const cached = await redisConnection.get(ctxKey(token, stageOrder));
  if (!cached) {
    send({
      event: "error",
      message: "Interview context not found. Call the details endpoint first.",
    });
    return ws.close();
  }
  const context = JSON.parse(cached);

  if (!["verbal_round", "code_review_round"].includes(context.stageType)) {
    send({
      event: "error",
      message: `Stage type "${context.stageType}" is not supported.`,
    });
    return ws.close();
  }

  // Load Interviewer for this round (system instructions + Live config + tools)
  const stageSnap = (interviewDoc.stagesSnapshot || [])[stageOrder] || {
    type: context.stageType,
    interviewerKey: context.interviewerKey,
  };
  const interviewer = await loadInterviewerForStage(
    stageSnap,
    context.jobType || "coding",
  );
  if (!interviewer) {
    send({
      event: "error",
      message: "Interviewer not found for this round. Contact support.",
    });
    return ws.close();
  }

  let session = await InterviewSession.findById(context.sessionId);
  if (!session) {
    send({ event: "error", message: "Interview session not found." });
    return ws.close();
  }

  // Premature empty completion — reopen so the round can run.
  if (
    session.status === "completed" &&
    !(session.turns && session.turns.length)
  ) {
    session.status = "in_progress";
    session.completedAt = null;
    session.startedAt = new Date();
    await session.save();
  } else if (session.status === "completed") {
    send({
      event: "error",
      message:
        "This round has ended. Tap End round on the interview page if you need to continue.",
    });
    return ws.close();
  }

  const isCode = session.stageType === "code_review_round";

  let geminiSession = null;
  let candidateBuffer = "";
  let aiBuffer = "";
  let codeBusy = false;
  let reconnects = 0;
  let intentionalClose = false;
  let wsClosed = false;
  let resumptionHandle = null; // Gemini session resumption token
  let skipCloseReconnect = false; // set when we reconnect ourselves (goAway)
  let msgChain = Promise.resolve();
  let saveChain = Promise.resolve();

  const queue = (fn) => {
    saveChain = saveChain
      .then(fn)
      .catch((e) => console.error(`${LOG} save`, e.message || e));
    return saveChain;
  };
  const saveFields = (fields) =>
    queue(() =>
      InterviewSession.updateOne({ _id: session._id }, { $set: fields }),
    );
  const appendTurns = (turns) => {
    if (!turns.length) return saveChain;
    for (const t of turns) session.turns.push(t);
    return queue(() =>
      InterviewSession.updateOne(
        { _id: session._id },
        { $push: { turns: { $each: turns } } },
      ),
    );
  };

  if (interviewDoc.status === "pending") {
    interviewDoc.status = "in_progress";
    interviewDoc.startedAt = interviewDoc.startedAt || new Date();
    await interviewDoc.save();
  }

  // Stale empty session — reset clock so timer doesn't instantly end.
  if (
    session.startedAt &&
    !(session.turns && session.turns.length) &&
    (Date.now() - new Date(session.startedAt).getTime()) / 60000 >= 1
  ) {
    session.startedAt = new Date();
    await saveFields({ startedAt: session.startedAt, status: "in_progress" });
  } else if (!session.startedAt) {
    session.startedAt = new Date();
    session.status = "in_progress";
    await saveFields({ startedAt: session.startedAt, status: "in_progress" });
  } else if (session.status !== "in_progress") {
    session.status = "in_progress";
    await saveFields({ status: "in_progress" });
  }

  send({
    event: "stage-timer",
    startedAt: new Date(session.startedAt).toISOString(),
    durationMinutes: session.durationMinutes,
    stageLabel: context.stageLabel || session.stageType,
  });

  // Cue model that code is on screen (only for non-tool path — tool response speaks itself)
  let lastCueKey = "";
  const cueCodeReady = (task, { force = false } = {}) => {
    const key = `${task?.title || ""}|${task?.language || ""}`;
    if (!force && key && key === lastCueKey) return;
    lastCueKey = key;
    geminiSession?.sendClientContent({
      turns: [
        {
          role: "user",
          parts: [
            {
              text: `[CODE_REVIEW_READY] A ${task.language} exercise titled "${task.title}" is on their screen NOW. Say ONCE (do not repeat): the code is on screen — ask them to review it out loud. Do not invent what the code does. Do not reveal bugs. Do not re-introduce yourself.`,
            },
          ],
        },
      ],
      turnComplete: true,
    });
  };

  const sendCodeTask = (task) =>
    send({
      event: "task",
      type: "code-review",
      title: task.title,
      language: task.language,
      code: task.code,
      instructions: task.instructions,
    });

  /** Generate + show a code task. replace=true swaps without clearing first (no blank flash). */
  const loadCodeTask = async ({ replace = false, skipCue = false } = {}) => {
    if (codeBusy) return { ok: false, busy: true };
    if ((session.codeReviewsRemaining || 0) <= 0) {
      return { ok: false, lastExercise: true };
    }
    // Initial load only: skip if one already on screen
    if (!replace && session.activeCodeTask?.code) {
      return { ok: true, loaded: true, alreadyHad: true, task: session.activeCodeTask };
    }

    codeBusy = true;
    try {
      const usedLangs = (session.codeTasks || [])
        .map((t) => t.language)
        .filter(Boolean);

      let task;
      try {
        task = await generateBuggyCodeTask(context, {
          excludeLanguages: usedLangs,
        });
        console.log(
          `${LOG} code task generated`,
          task.language,
          task.title?.slice(0, 60),
        );
      } catch (err) {
        console.error(
          `${LOG} code generation failed, using fallback:`,
          err?.message || err,
        );
        task = { ...FALLBACK_CODE_TASK };
      }
      if (!task?.code) task = { ...FALLBACK_CODE_TASK };

      const codeTask = {
        title: task.title || FALLBACK_CODE_TASK.title,
        language: task.language || FALLBACK_CODE_TASK.language,
        code: task.code,
        instructions: task.instructions || FALLBACK_CODE_TASK.instructions,
        createdAt: new Date(),
      };

      session.codeReviewsRemaining = Math.max(
        0,
        (session.codeReviewsRemaining || 0) - 1,
      );
      session.activeCodeTask = codeTask;
      session.codeTasks.push(codeTask);
      await queue(() =>
        InterviewSession.updateOne(
          { _id: session._id },
          {
            $set: {
              codeReviewsRemaining: session.codeReviewsRemaining,
              activeCodeTask: codeTask,
            },
            $push: { codeTasks: codeTask },
          },
        ),
      );

      // Replace in place — never task-clear before new code is ready
      sendCodeTask(codeTask);
      if (!skipCue) {
        await new Promise((r) => setTimeout(r, 300));
        cueCodeReady(codeTask);
      }
      return {
        ok: true,
        loaded: true,
        task: codeTask,
        remaining: session.codeReviewsRemaining,
      };
    } finally {
      codeBusy = false;
    }
  };

  const replyTools = (responses) => {
    if (!responses.length || !geminiSession) return;
    try {
      geminiSession.sendToolResponse({ functionResponses: responses });
    } catch (e) {
      console.error(`${LOG} sendToolResponse`, e?.message || e);
    }
  };

  const handleTools = async (calls = []) => {
    if (!isCode) return;
    for (const fc of calls) {
      if (fc.name !== "next_code_review") continue;

      // Still generating — tell model to wait (do not clear screen)
      if (codeBusy) {
        replyTools([
          {
            id: fc.id,
            name: fc.name,
            response: {
              ok: false,
              busy: true,
              speak: "Still preparing the next exercise. Tell them to wait a few seconds — do not say code is on screen yet.",
            },
          },
        ]);
        return;
      }

      if ((session.codeReviewsRemaining || 0) <= 0) {
        replyTools([
          {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              loaded: false,
              lastExercise: true,
              speak:
                "That was the last exercise. Ask them to tap End round on screen when ready. Do not claim new code appeared.",
            },
          },
        ]);
        return;
      }

      // Generate first, then swap on screen (no blank flash). Tool response is the only speak cue.
      const result = await loadCodeTask({ replace: true, skipCue: true });
      if (result.loaded && result.task) {
        lastCueKey = `${result.task.title}|${result.task.language}`;
        replyTools([
          {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              loaded: true,
              language: result.task.language,
              title: result.task.title,
              remaining: result.remaining ?? 0,
              speak: `New ${result.task.language} exercise "${result.task.title}" is on their screen now. Say once that new code is ready and ask them to review it. Do not invent what the code does.`,
            },
          },
        ]);
      } else if (result.busy) {
        replyTools([
          {
            id: fc.id,
            name: fc.name,
            response: {
              ok: false,
              busy: true,
              speak: "Still preparing. Tell them to wait briefly.",
            },
          },
        ]);
      } else {
        replyTools([
          {
            id: fc.id,
            name: fc.name,
            response: {
              ok: true,
              loaded: false,
              lastExercise: true,
              speak:
                "No more exercises left. Ask them to tap End round when ready.",
            },
          },
        ]);
      }
      return;
    }
  };

  // Compact resume — NOT a full transcript replay.
  const sendResumeContext = () => {
    const summary = buildResumeSummary(session.turns);
    geminiSession.sendClientContent({
      turns: [{ role: "user", parts: [{ text: summary }] }],
      turnComplete: true,
    });
    if (session.activeCodeTask?.code) {
      sendCodeTask(session.activeCodeTask);
      cueCodeReady(session.activeCodeTask, { force: true });
    }
  };

  const openLive = async ({ resume = false } = {}) => {
    if (wsClosed || intentionalClose || ws.readyState !== ws.OPEN) return;
    const useHandle = resume && resumptionHandle;
    send({ event: resume ? "reconnecting" : "ready" });

    // Build system instruction from Interviewer template + this session's context
    const systemInstruction = fillInterviewerInstruction(
      interviewer.systemInstruction,
      {
        ...context,
        durationMinutes: session.durationMinutes,
        stageConfig: session.stageConfig,
        codeReviewsRemaining: session.codeReviewsRemaining,
      },
    );

    geminiSession = await ai.live.connect({
      model: interviewer.model || "gemini-live-2.5-flash-native-audio",
      config: buildLiveConnectConfig({
        interviewer,
        systemInstruction,
        resumptionHandle: useHandle ? resumptionHandle : null,
      }),
      callbacks: {
        onopen: () => {
          reconnects = 0;
          send({ event: "ready" });
        },
        onmessage: (m) => {
          msgChain = msgChain
            .then(() => onLiveMsg(m))
            .catch((e) => console.error(`${LOG} onmessage`, e.message || e));
        },
        onerror: (e) => console.error(`${LOG} live error`, e?.message),
        onclose: () => {
          geminiSession = null;
          if (intentionalClose || wsClosed) return;
          // We already kicked off resume from goAway — don't double-connect
          if (skipCloseReconnect) {
            skipCloseReconnect = false;
            return;
          }
          if (["completed", "analyzed"].includes(interviewDoc.status)) return;
          if (reconnects >= MAX_RECONNECTS) {
            send({
              event: "error",
              message:
                "AI connection lost repeatedly. Please refresh the interview page.",
            });
            return;
          }
          reconnects += 1;
          send({ event: "reconnecting", attempt: reconnects });
          setTimeout(
            () =>
              openLive({ resume: true }).catch((e) =>
                console.error(`${LOG} reconnect`, e?.message || e),
              ),
            Math.min(2000 * reconnects, 8000),
          );
        },
      },
    });

    // If we resumed without a handle, inject compact text summary
    if (resume && !useHandle) sendResumeContext();
  };

  let onLiveMsg = async (message) => {
    // Keep latest resumption handle so reconnects restore Gemini session state
    if (message.sessionResumptionUpdate?.newHandle) {
      resumptionHandle = message.sessionResumptionUpdate.newHandle;
    }

    // Server will disconnect soon (~10 min connection limit) — reconnect early
    if (message.goAway) {
      console.log(
        `${LOG} goAway timeLeft=`,
        message.goAway.timeLeft,
        "→ reconnecting with handle",
      );
      skipCloseReconnect = true;
      try {
        geminiSession?.close();
      } catch {
        /* ignore */
      }
      geminiSession = null;
      if (!intentionalClose && !wsClosed) {
        openLive({ resume: true }).catch((e) => {
          skipCloseReconnect = false;
          console.error(`${LOG} goAway reconnect`, e?.message || e);
        });
      }
      return;
    }

    if (message.toolCall?.functionCalls?.length) {
      await handleTools(message.toolCall.functionCalls);
    }

    const sc = message.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      send({ event: "interrupted" });
      aiBuffer = "";
      return;
    }
    if (sc.inputTranscription?.text) {
      const d = sc.inputTranscription.text;
      candidateBuffer = appendStt(candidateBuffer, d);
      send({ event: "transcript-delta", role: "candidate", text: d });
    }
    for (const part of sc.modelTurn?.parts || []) {
      if (part.inlineData?.data)
        send({ event: "audio-chunk", data: part.inlineData.data });
    }
    if (sc.outputTranscription?.text) {
      const d = sc.outputTranscription.text;
      const forward = stripControlTags(d) || d;
      if (forward) {
        aiBuffer = appendStt(aiBuffer, forward);
        send({ event: "transcript-delta", role: "ai", text: forward });
      }
    }

    if (!sc.turnComplete) return;
    send({ event: "transcript-turn-complete" });

    const cText = candidateBuffer.trim();
    const aiRaw = aiBuffer.trim();
    const aiText = stripControlTags(aiRaw);
    candidateBuffer = "";
    aiBuffer = "";

    const turns = [];
    if (cText)
      turns.push({
        role: "candidate",
        text: cText,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    if (aiRaw && isUsableSpokenText(aiRaw) && aiText)
      turns.push({
        role: "ai",
        text: aiText,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    if (turns.length) await appendTurns(turns);
  };

  try {
    await openLive({ resume: false });
    if (session.activeCodeTask?.code) sendCodeTask(session.activeCodeTask);

    if (session.turns?.length) {
      sendResumeContext();
    } else if (isCode) {
      // Speak first (intro + "preparing code"), THEN generate — no silent wait
      geminiSession?.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [
              {
                text: `[START_CODE_REVIEW] This is the code review round for ${context.candidateName} (${context.jobTitle} at ${context.companyName}). Introduce yourself briefly as Jordan, explain this is the code review stage, and say you are preparing a code exercise aligned to their skills. Ask them to wait a moment while it loads. Do NOT ask deep interview questions yet. Do NOT sit silent. Do NOT invent code that is not on screen yet.`,
              },
            ],
          },
        ],
        turnComplete: true,
      });
      // Generate while interviewer talks; cueCodeReady fires once when done
      loadCodeTask({ replace: false, skipCue: false }).catch((e) =>
        console.error(`${LOG} loadCodeTask`, e?.message || e),
      );
    } else {
      geminiSession?.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [
              {
                text: `[START] Welcome ${context.candidateName} for the ${context.jobTitle} role at ${context.companyName}. Follow your conversational rules: introduce yourself and begin the interview.`,
              },
            ],
          },
        ],
        turnComplete: true,
      });
    }
  } catch (err) {
    console.error(`${LOG} Live connect FAILED`, err?.message || err);
    send({
      event: "error",
      message: err.message || "Failed to connect to Vertex AI",
    });
    return ws.close();
  }

  ws.on("message", (raw) => {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.event === "mic-chunk" && geminiSession) {
        geminiSession.sendRealtimeInput({
          audio: { mimeType: "audio/pcm;rate=16000", data: parsed.data },
        });
      }
    } catch (e) {
      console.log(`${LOG} bad client message`, e.message);
    }
  });

  ws.on("close", async () => {
    wsClosed = true;
    intentionalClose = true;
    try {
      await msgChain;
      const leftover = [];
      const cText = candidateBuffer.trim();
      const aiRaw = aiBuffer.trim();
      const aiText = stripControlTags(aiRaw);
      candidateBuffer = "";
      aiBuffer = "";
      if (cText)
        leftover.push({
          role: "candidate",
          text: cText,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      if (aiRaw && isUsableSpokenText(aiRaw) && aiText)
        leftover.push({
          role: "ai",
          text: aiText,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      if (leftover.length) await appendTurns(leftover);
      await saveChain;
    } catch (e) {
      console.error(`${LOG} close flush`, e.message || e);
    }
    geminiSession?.close();
  });
};

export { getInterviewDetailsByToken, handleInterviewSession };

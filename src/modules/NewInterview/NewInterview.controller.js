// Stage-scoped live interview: one Gemini Live connection per pipeline stage.
import { GoogleGenAI, Modality } from "@google/genai";
import Interview from "../../models/Interview.js";
import InterviewSession from "../../models/InterviewSession.js";
import { redisConnection } from "../../config/Connection.js";
import { sendErrorRes, sendSuccessRes } from "../../utils/sendResponse.utils.js";
import {
  isUsableSpokenText,
  stripControlTags,
} from "../../utils/interviewControlTags.utils.js";

const LOG = "[NewInterview]";
const ai = new GoogleGenAI({
  vertexai: true,
  project: process.env.GCP_PROJECT_ID,
  location: process.env.GCP_LOCATION,
});
const CONTEXT_TTL = 60 * 60 * 3;
const MAX_RECONNECTS = 5;
const ctxKey = (token, stageOrder) =>
  `interview:context:${token}:${stageOrder}`;

const FALLBACK_CODE_TASK = {
  title: "Product List Component Review",
  language: "REACT_JS",
  instructions: "Review the code on screen and explain bugs and fixes out loud.",
  code: `import { useState, useEffect } from "react";\n\nfunction ProductList() {\n  const [products, setProducts] = useState(null);\n  const [loading, setLoading] = useState(false);\n\n  const fetchProducts = async () => {\n    setLoading(true);\n    try {\n      const res = await fetch("https://dummyjson.com/products?limit=3");\n      const data = await res.json();\n      setProducts(data.products);\n    } catch (err) {\n      console.log(err);\n    }\n    setLoading(false);\n  };\n\n  useEffect(() => {\n    fetchProducts();\n  }, [fetchProducts]);\n\n  if (loading) return <p>Loading...</p>;\n\n  return (\n    <div className="grid">\n      {products.map((p) => (\n        <div>\n          <img src={p.thumbnail} />\n          <h3>{p.title}</h3>\n          <span>{p.price}</span>\n        </div>\n      ))}\n    </div>\n  );\n}\n\nexport default ProductList;`,
};

const appendStt = (prev, chunk) => {
  if (!chunk) return prev || "";
  if (!prev) return chunk;
  const need =
    !/\s$/.test(prev) &&
    /^[A-Za-z(]/.test(chunk[0]) &&
    /[A-Za-z0-9),.!?:;'"\]]$/.test(prev.slice(-1));
  return need ? `${prev} ${chunk}` : prev + chunk;
};
const skillsOf = (c) =>
  Array.isArray(c.skills) ? c.skills.join(", ") : c.skills || "general";

const buildVerbalInstruction = (c) => {
  const min = c.stageConfig?.questionCountMin ?? 3;
  const max = c.stageConfig?.questionCountMax ?? 5;
  return `You are a live voice interviewer for ${c.companyName}, speaking with ${c.candidateName} for the ${c.jobTitle} role. Skills to explore include ${skillsOf(c)}. Job context: ${c.jobDescription || "Not specified"}. This round lasts about ${c.durationMinutes} minutes. Ask between ${min} and ${max} questions across those skills, with natural follow-ups when answers deserve depth. Ask exactly one question per turn. Never teach, never give answers, scores, or pass or fail feedback. When you have covered enough ground for this round, call the finish_round tool. Do not end the round by only saying goodbye in speech. You must call that tool when the round is complete.`;
};

const buildCodeReviewInstruction = (c) => {
  const total = c.stageConfig?.reviewCount ?? c.codeReviewsRemaining ?? 2;
  return `You are a live voice interviewer for ${c.companyName}, speaking with ${c.candidateName} for the ${c.jobTitle} role. Skills: ${skillsOf(c)}. You are in a code review round with about ${total} exercises that appear on their screen. When you receive a cue that code is ready, say once that the code is on screen and ask them to review it out loud. Stay only on that code. Probe bugs, tradeoffs, and fixes. Never teach by revealing the bugs. Never give scores or pass or fail. When the candidate is done discussing the exercise on screen, call the finish_code_review tool. Do not wait for a magic phrase from them.`;
};

const generateBuggyCodeTask = async (context) => {
  const p = ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: `Create a short code review exercise for a ${context.jobTitle} interview.\nSkills: ${skillsOf(context)}\n\nReturn ONLY valid JSON with keys title, language, code, instructions.\ncode must be 15-25 lines with 2-3 realistic bugs a mid-level developer could spot.\nCRITICAL: Do NOT put comments, TODOs, or labels that reveal bugs (no "BUG", "FIXME", "missing dependency", "wrong", etc). The code should look like normal production code with subtle mistakes only.\ninstructions should only say to review the code aloud and discuss issues — do not hint at the bugs.`,
    config: { responseMimeType: "application/json" },
  });
  const timed = await Promise.race([
    p,
    new Promise((_, rej) =>
      setTimeout(() => rej(new Error("code_gen_timeout")), 12000),
    ),
  ]);
  return JSON.parse(timed.text);
};

const getInterviewDetailsByToken = async (req, res) => {
  try {
    const { token } = req.params;
    const interview = await Interview.findOne({ token })
      .populate("jobId", "title description skills experienceLevel")
      .populate("companyId", "name");
    if (!interview) return sendErrorRes(res, 404, null, "Interview not found");

    const stages = interview.stagesSnapshot || [];
    if (
      interview.status === "completed" ||
      interview.status === "analyzed"
    ) {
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

    let session = await InterviewSession.findOne({
      interviewId: interview._id,
      stageOrder,
    });
    if (!session) {
      const isCode = stage.type === "code_review_round";
      session = await InterviewSession.create({
        interviewId: interview._id,
        stageOrder,
        stageType: stage.type,
        stageConfig: stage.config || {},
        durationMinutes: stage.durationMinutes,
        status: "pending",
        turns: [],
        codeReviewsRemaining: isCode ? stage.config?.reviewCount ?? 2 : 0,
        activeCodeTask: null,
        codeTasks: [],
      });
    }

    const context = {
      interviewId: interview._id.toString(),
      token,
      candidateName: interview.candidateName,
      jobTitle: interview.jobId?.title || "",
      companyName: interview.companyId?.name || "the company",
      skills: interview.jobId?.skills || [],
      jobDescription: interview.jobId?.description || "",
      sessionId: session._id.toString(),
      status: interview.status,
      history: (session.turns || []).map((t) => ({
        role: t.role,
        text: stripControlTags(t.text),
      })),
      activeCodeTask: session.activeCodeTask || null,
      codeReviewsRemaining: session.codeReviewsRemaining ?? 0,
      stageOrder,
      stageType: session.stageType,
      stageConfig: session.stageConfig || {},
      durationMinutes: session.durationMinutes,
      totalStages: stages.length,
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
  let session = await InterviewSession.findById(context.sessionId);
  if (!session) {
    send({ event: "error", message: "Interview session not found." });
    return ws.close();
  }

  const isCode = session.stageType === "code_review_round";
  let geminiSession = null;
  let candidateBuffer = "";
  let aiBuffer = "";
  let timer = null;
  let codeBusy = false;
  let reconnects = 0;
  let intentionalClose = false;
  let wsClosed = false;
  let ending = false;
  let resumptionHandle = null;
  let onLiveMsg = async () => {};
  let saveChain = Promise.resolve();
  let msgChain = Promise.resolve();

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
  if (!session.startedAt) {
    session.startedAt = new Date();
    session.status = "in_progress";
    await saveFields({ startedAt: session.startedAt, status: "in_progress" });
  }
  const elapsedMin = () =>
    Math.max(0, (Date.now() - new Date(session.startedAt).getTime()) / 60000);

  const cueCodeReady = (title) => {
    geminiSession?.sendClientContent({
      turns: [
        {
          role: "user",
          parts: [
            {
              text: `[CODE_REVIEW_READY] Code titled "${title}" is on their screen NOW. Say once that the code is on screen and ask them to review it out loud. Do not repeat. Stay only on this code. Do not reveal bugs.`,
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

  const beginCodeReview = async () => {
    if (codeBusy || session.activeCodeTask?.code) return;
    if ((session.codeReviewsRemaining || 0) <= 0) return;
    codeBusy = true;
    try {
      let task;
      try {
        task = await generateBuggyCodeTask(context);
      } catch {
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
      sendCodeTask(codeTask);
      await new Promise((r) => setTimeout(r, 400));
      cueCodeReady(codeTask.title);
    } finally {
      codeBusy = false;
    }
  };

  const endStage = async () => {
    if (ending || intentionalClose || wsClosed) return;
    ending = true;
    intentionalClose = true;
    if (timer) clearInterval(timer);
    session.status = "completed";
    session.completedAt = new Date();
    await saveFields({
      status: "completed",
      completedAt: session.completedAt,
      activeCodeTask: null,
    });
    const interview = await Interview.findById(interviewDoc._id);
    const next = (interview.currentStageIndex || 0) + 1;
    if (next < (interview.stagesSnapshot || []).length) {
      interview.currentStageIndex = next;
      await interview.save();
      send({ event: "stage-complete", done: false });
    } else {
      interview.status = "completed";
      interview.completedAt = new Date();
      await interview.save();
      send({ event: "stage-complete", done: true });
    }
    try {
      geminiSession?.close();
    } catch {}
    geminiSession = null;
    if (ws.readyState === ws.OPEN) ws.close();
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
    const responses = [];
    for (const fc of calls) {
      if (fc.name === "finish_round" && !isCode) {
        replyTools([{ id: fc.id, name: fc.name, response: { ok: true } }]);
        await endStage();
        return;
      }
      if (fc.name === "finish_code_review" && isCode) {
        session.activeCodeTask = null;
        await saveFields({ activeCodeTask: null });
        send({ event: "task-clear" });
        if ((session.codeReviewsRemaining || 0) > 0) {
          replyTools([
            {
              id: fc.id,
              name: fc.name,
              response: {
                ok: true,
                speak: "Code panel cleared. Another exercise may appear shortly.",
              },
            },
          ]);
          setTimeout(
            () =>
              beginCodeReview().catch((e) =>
                console.error(`${LOG} next CR`, e),
              ),
            600,
          );
          return;
        }
        replyTools([{ id: fc.id, name: fc.name, response: { ok: true } }]);
        await endStage();
        return;
      }
      responses.push({ id: fc.id, name: fc.name, response: { ok: true } });
    }
    replyTools(responses);
  };

  const tools = [
    {
      functionDeclarations: [
        isCode
          ? {
              name: "finish_code_review",
              description:
                "Call when the candidate is done discussing the code exercise on screen.",
              parameters: { type: "OBJECT", properties: {} },
            }
          : {
              name: "finish_round",
              description:
                "Call when this verbal interview round is naturally complete.",
              parameters: { type: "OBJECT", properties: {} },
            },
      ],
    },
  ];

  const replayTurns = (extraText) => {
    const recent = (session.turns || []).slice(-12);
    if (recent.length) {
      geminiSession.sendClientContent({
        turns: recent.map((t) => ({
          role: t.role === "ai" ? "model" : "user",
          parts: [{ text: t.text }],
        })),
        turnComplete: false,
      });
    }
    geminiSession.sendClientContent({
      turns: [{ role: "user", parts: [{ text: extraText }] }],
      turnComplete: true,
    });
    if (session.activeCodeTask?.code) {
      sendCodeTask(session.activeCodeTask);
      cueCodeReady(session.activeCodeTask.title);
    }
  };

  const openLive = async ({ resume = false } = {}) => {
    if (wsClosed || intentionalClose || ws.readyState !== ws.OPEN) return;
    const useHandle = resume && resumptionHandle;
    send({ event: resume ? "reconnecting" : "ready" });
    geminiSession = await ai.live.connect({
      model: "gemini-live-2.5-flash-native-audio",
      config: {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        systemInstruction: isCode
          ? buildCodeReviewInstruction({
              ...context,
              codeReviewsRemaining: session.codeReviewsRemaining,
            })
          : buildVerbalInstruction(context),
        tools,
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } },
        },
        realtimeInputConfig: {
          automaticActivityDetection: { disabled: false },
        },
        sessionResumption: useHandle ? { handle: resumptionHandle } : {},
      },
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
    if (resume && !useHandle) {
      replayTurns(
        isCode
          ? "[RESUME] Connection restored. Continue the code review. Do not restart the intro."
          : "[RESUME] Connection restored. Continue the verbal interview. Do not restart the intro. Ask the next question now.",
      );
    }
  };

  try {
    onLiveMsg = async (message) => {
      if (message.sessionResumptionUpdate?.newHandle)
        resumptionHandle = message.sessionResumptionUpdate.newHandle;
      if (message.toolCall?.functionCalls?.length)
        await handleTools(message.toolCall.functionCalls);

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

    await openLive({ resume: false });
    if (session.activeCodeTask?.code) sendCodeTask(session.activeCodeTask);

    if (session.turns?.length) {
      replayTurns(
        isCode
          ? "[RESUME] Continue the code review from where you left off. Do not restart the intro."
          : "[RESUME] Continue the verbal interview from where you left off. Do not restart the intro.",
      );
    } else if (isCode) {
      await beginCodeReview();
    } else {
      geminiSession?.sendClientContent({
        turns: [
          {
            role: "user",
            parts: [
              {
                text: `[START] Welcome ${context.candidateName} for the ${context.jobTitle} role at ${context.companyName}. Ask them to introduce themselves briefly, then begin the interview questions.`,
              },
            ],
          },
        ],
        turnComplete: true,
      });
    }

    timer = setInterval(() => {
      if (elapsedMin() >= session.durationMinutes)
        endStage().catch((e) => console.error(`${LOG} timer end`, e));
    }, 15000);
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
    if (timer) clearInterval(timer);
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

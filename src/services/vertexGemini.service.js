import { GoogleGenAI } from "@google/genai";
import {
  safeJsonParse,
  extractLooseJsonFields,
  logJsonParseFailure,
} from "../utils/safeJsonParse.utils.js";
import {
  VERTEX_FAST_MODEL,
  VERTEX_TEXT_MODEL,
  VERTEX_TEXT_MODEL_FALLBACK,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_TTS_MODEL,
} from "../config/vertexModels.config.js";

export const VERTEX_PROJECT =
  process.env.GCP_PROJECT_ID ||
  process.env.GOOGLE_CLOUD_PROJECT ||
  process.env.GCP_PROJECT ||
  "plavist-mvp";
export const VERTEX_LOCATION =
  process.env.GCP_LOCATION ||
  process.env.GOOGLE_CLOUD_LOCATION ||
  "us-central1";

/** gemini-3.1-flash-lite is on global/us/eu — not us-central1 */
export const VERTEX_RESUME_TRUST_LOCATION =
  process.env.VERTEX_RESUME_TRUST_LOCATION || "global";

export {
  VERTEX_FAST_MODEL,
  VERTEX_TEXT_MODEL,
  VERTEX_TEXT_MODEL_FALLBACK,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_TTS_MODEL,
};

const vertexClientsByLocation = new Map();

export const getVertexAI = (location = VERTEX_LOCATION) => {
  const loc = location || VERTEX_LOCATION;
  if (!vertexClientsByLocation.has(loc)) {
    vertexClientsByLocation.set(
      loc,
      new GoogleGenAI({
        vertexai: true,
        project: VERTEX_PROJECT,
        location: loc,
      }),
    );
  }
  return vertexClientsByLocation.get(loc);
};

export const stripMarkdownJson = (raw) =>
  String(raw || "")
    .replace(/```json\n?/gi, "")
    .replace(/```\n?/g, "")
    .trim();

/** Strict system instruction for all JSON-mode Gemini calls. */
export const JSON_ONLY_SYSTEM_INSTRUCTION =
  "You are a JSON-only API. Return ONLY valid JSON. No markdown, no code fences, no explanations.";

/**
 * @param {object} opts
 * @param {string} opts.userPrompt
 * @param {string} [opts.systemInstruction]
 * @param {string} [opts.model]
 * @param {number} [opts.temperature]
 * @param {number} [opts.maxOutputTokens]
 * @param {string} [opts.responseMimeType] e.g. application/json
 */
export const geminiGenerateContent = async ({
  userPrompt,
  systemInstruction,
  model = VERTEX_TEXT_MODEL,
  temperature = 0.3,
  maxOutputTokens = 4096,
  responseMimeType,
  stream = true,
}) => {
  const ai = getVertexAI();
  const config = { temperature, maxOutputTokens };
  if (systemInstruction) {
    config.systemInstruction = systemInstruction;
  }
  if (responseMimeType) {
    config.responseMimeType = responseMimeType;
  }

  try {
    const response = await ai.models.generateContent({
      model,
      contents: userPrompt,
      config,
    });
    const text = response.text;
    if (!text?.trim()) {
      throw new Error("Empty text from Vertex Gemini");
    }
    return text;
  } catch (err) {
    const fallback = VERTEX_TEXT_MODEL_FALLBACK;
    if (model !== fallback) {
      console.warn(
        `[Vertex Gemini] ${model} failed (${err.message}); retrying ${fallback}`,
      );
      return geminiGenerateContent({
        userPrompt,
        systemInstruction,
        model: fallback,
        temperature,
        maxOutputTokens,
        responseMimeType,
      });
    }
    console.error("[Vertex Gemini]", err.message);
    throw err;
  }
};

/** Parse structured JSON from Gemini (responseMimeType: application/json). */
export const geminiGenerateJson = async (opts) => {
  const mergedSystem = opts.systemInstruction
    ? `${JSON_ONLY_SYSTEM_INSTRUCTION}\n${opts.systemInstruction}`
    : JSON_ONLY_SYSTEM_INSTRUCTION;

  const text = await geminiGenerateContent({
    ...opts,
    systemInstruction: mergedSystem,
    responseMimeType: "application/json",
    temperature: opts.temperature ?? 0.2,
  });

  try {
    return safeJsonParse(text);
  } catch (firstErr) {
    const looseFirst = extractLooseJsonFields(text);
    if (looseFirst) {
      console.warn(
        "[Vertex Gemini] Recovered via loose field extraction (first response)",
      );
      return looseFirst;
    }

    logJsonParseFailure("Vertex Gemini", text, firstErr);
    console.warn(
      "[Vertex Gemini] JSON parse failed, retrying with compact output:",
      firstErr.message,
    );
    const retryText = await geminiGenerateContent({
      ...opts,
      systemInstruction: mergedSystem,
      userPrompt: `${opts.userPrompt}\n\nIMPORTANT: Return ONE compact JSON object only. No line breaks inside string values. Escape quotes inside strings.`,
      responseMimeType: "application/json",
      temperature: 0.1,
      maxOutputTokens: opts.maxOutputTokens ?? 2048,
    });
    try {
      return safeJsonParse(retryText);
    } catch (secondErr) {
      const loose =
        extractLooseJsonFields(retryText) || extractLooseJsonFields(text);
      if (loose) {
        console.warn("[Vertex Gemini] Using loose field extraction fallback");
        return loose;
      }
      logJsonParseFailure("Vertex Gemini retry", retryText, secondErr);
      throw secondErr;
    }
  }
};

/** Flat JSON schema for resume-vs-job analysis (no nested objects — reliable parsing). */
export const RESUME_ANALYSIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  propertyOrdering: [
    "extractedSkills",
    "experienceLevel",
    "extractedExperience",
    "aiScore",
    "jobRelevanceScore",
    "jobMatchScore",
  ],
  properties: {
    extractedSkills: {
      type: "array",
      items: { type: "string" },
      maxItems: 40,
    },
    experienceLevel: {
      type: "string",
      enum: [
        "internship",
        "entry-level",
        "associate",
        "mid-level",
        "senior-level",
      ],
    },
    extractedExperience: { type: "string", maxLength: 200 },
    aiScore: { type: "integer", minimum: 0, maximum: 100 },
    jobRelevanceScore: { type: "integer", minimum: 0, maximum: 100 },
    jobMatchScore: { type: "integer", minimum: 0, maximum: 100 },
  },
  required: [
    "extractedSkills",
    "experienceLevel",
    "extractedExperience",
    "aiScore",
    "jobRelevanceScore",
    "jobMatchScore",
  ],
};

/** Flat schema for recruiter trust scores (ApplicationAnalysis). */
export const RESUME_TRUST_ANALYSIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  propertyOrdering: [
    "impactScore",
    "impactJustification",
    "progressionScore",
    "progressionJustification",
    "skillDepthScore",
    "skillDepthJustification",
    "environmentFitScore",
    "environmentFitJustification",
    "credibilityScore",
    "credibilityJustification",
    "overallTrustScore",
    "executiveSummary",
  ],
  properties: {
    impactScore: { type: "integer", minimum: 0, maximum: 100 },
    impactJustification: { type: "string", maxLength: 400 },
    progressionScore: { type: "integer", minimum: 0, maximum: 100 },
    progressionJustification: { type: "string", maxLength: 400 },
    skillDepthScore: { type: "integer", minimum: 0, maximum: 100 },
    skillDepthJustification: { type: "string", maxLength: 400 },
    environmentFitScore: { type: "integer", minimum: 0, maximum: 100 },
    environmentFitJustification: { type: "string", maxLength: 400 },
    credibilityScore: { type: "integer", minimum: 0, maximum: 100 },
    credibilityJustification: { type: "string", maxLength: 400 },
    overallTrustScore: { type: "integer", minimum: 0, maximum: 100 },
    executiveSummary: { type: "string", maxLength: 600 },
  },
  required: [
    "impactScore",
    "impactJustification",
    "progressionScore",
    "progressionJustification",
    "skillDepthScore",
    "skillDepthJustification",
    "environmentFitScore",
    "environmentFitJustification",
    "credibilityScore",
    "credibilityJustification",
    "overallTrustScore",
    "executiveSummary",
  ],
};

/** Schema for onboarding resume → candidate profile parse. */
export const RESUME_PROFILE_PARSE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  propertyOrdering: [
    "contactPhone",
    "contactEmail",
    "skills",
    "experienceLevel",
    "experienceYears",
    "education",
    "workExperience",
  ],
  properties: {
    contactPhone: { type: "string", maxLength: 20 },
    contactEmail: { type: "string", maxLength: 120 },
    skills: {
      type: "array",
      items: { type: "string" },
      maxItems: 50,
    },
    experienceLevel: {
      type: "string",
      enum: [
        "internship",
        "entry-level",
        "associate",
        "mid-level",
        "senior-level",
      ],
    },
    experienceYears: {
      type: "object",
      properties: {
        years: { type: "integer", minimum: 0, maximum: 50 },
        months: { type: "integer", minimum: 0, maximum: 11 },
        isFresher: { type: "boolean" },
      },
    },
    education: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        properties: {
          degree: { type: "string" },
          institution: { type: "string" },
          graduationYear: { type: "integer" },
          gradeType: { type: "string" },
          gradeValue: { type: "number" },
          description: { type: "string" },
        },
      },
    },
    workExperience: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        properties: {
          companyName: { type: "string" },
          role: { type: "string" },
          startDate: { type: "string" },
          endDate: { type: "string" },
          description: { type: "string" },
          isCurrent: { type: "boolean" },
        },
      },
    },
  },
  required: [
    "contactEmail",
    "skills",
    "experienceLevel",
    "education",
    "workExperience",
  ],
};

/**
 * Gemini call with JSON Schema enforcement — highest first-try success rate.
 */
export const geminiGenerateStructuredJson = async ({
  userPrompt,
  systemInstruction,
  responseJsonSchema = RESUME_ANALYSIS_JSON_SCHEMA,
  model = VERTEX_ANALYSIS_MODEL,
  temperature = 0.1,
  maxOutputTokens = 4096,
  location,
  retries = 2,
  allowModelFallback = true,
}) => {
  const ai = getVertexAI(location);
  const mergedSystem = systemInstruction
    ? `${JSON_ONLY_SYSTEM_INSTRUCTION}\n${systemInstruction}`
    : JSON_ONLY_SYSTEM_INSTRUCTION;

  const config = {
    temperature,
    maxOutputTokens,
    responseMimeType: "application/json",
    responseJsonSchema,
    systemInstruction: mergedSystem,
  };

  let lastErr;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    try {
      let response;
      try {
        response = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config,
        });
      } catch (err) {
        // Model missing in this region — optionally try FAST model once
        if (
          allowModelFallback &&
          model !== VERTEX_FAST_MODEL &&
          /NOT_FOUND|404/i.test(err.message)
        ) {
          console.warn(
            `[Vertex Gemini] Structured ${model} failed (${err.message}); retrying ${VERTEX_FAST_MODEL}`,
          );
          return geminiGenerateStructuredJson({
            userPrompt,
            systemInstruction,
            responseJsonSchema,
            model: VERTEX_FAST_MODEL,
            temperature,
            maxOutputTokens,
            location,
            retries,
            allowModelFallback: false,
          });
        }
        throw err;
      }

      const text = response.text;
      if (!text?.trim()) {
        throw new Error("Empty structured JSON from Vertex Gemini");
      }

      if (process.env.RESUME_AI_DEBUG === "true") {
        console.log("[Vertex Gemini] structured raw:", text.slice(0, 800));
      }

      try {
        return safeJsonParse(text);
      } catch (parseErr) {
        const loose = extractLooseJsonFields(text);
        if (loose) {
          console.warn(
            "[Vertex Gemini] Structured response recovered via loose parse",
          );
          return loose;
        }
        logJsonParseFailure("Vertex Gemini structured", text, parseErr);
        throw parseErr;
      }
    } catch (err) {
      lastErr = err;
      if (attempt <= retries) {
        console.warn(
          `[Vertex Gemini] Structured attempt ${attempt} failed — retrying:`,
          err.message,
        );
        await new Promise((r) => setTimeout(r, 800 * attempt));
        continue;
      }
    }
  }
  throw lastErr;
};

/**
 * JSON generation with Google Search grounding.
 * Vertex does NOT support responseMimeType: application/json together with googleSearch.
 */
export const geminiGenerateJsonWithGrounding = async (opts) => {
  const ai = getVertexAI();
  const mergedSystem = opts.systemInstruction
    ? `${JSON_ONLY_SYSTEM_INSTRUCTION}\n${opts.systemInstruction}`
    : JSON_ONLY_SYSTEM_INSTRUCTION;

  try {
    const response = await ai.models.generateContent({
      model: opts.model ?? VERTEX_ANALYSIS_MODEL,
      contents: opts.userPrompt,
      config: {
        temperature: opts.temperature ?? 0.3,
        maxOutputTokens: opts.maxOutputTokens ?? 8192,
        systemInstruction: mergedSystem,
        tools: [{ googleSearch: {} }],
      },
    });
    const text = response.text;
    if (!text?.trim()) {
      throw new Error("Empty grounded JSON from Vertex Gemini");
    }
    return safeJsonParse(stripMarkdownJson(text));
  } catch (err) {
    console.warn(
      "[Vertex Gemini] Grounded JSON failed, falling back to standard JSON:",
      err.message,
    );
    return geminiGenerateJson(opts);
  }
};

/**
 * Streaming version of geminiGenerateContent
 * Returns an async generator that yields text chunks as they arrive
 */
export const geminiGenerateContentStream = async function* ({
  userPrompt,
  systemInstruction,
  model = VERTEX_TEXT_MODEL,
  temperature = 0.6,
  maxOutputTokens = 2048,
}) {
  const ai = getVertexAI();

  const config = {
    temperature,
    maxOutputTokens,
  };

  if (systemInstruction) {
    config.systemInstruction = systemInstruction;
  }

  try {
    const stream = await ai.models.generateContentStream({
      model,
      contents: userPrompt,
      config,
    });

    for await (const chunk of stream) {
      const text = chunk.text || "";
      if (text) {
        yield text; // Send each chunk to the caller
      }
    }
  } catch (err) {
    console.error("[geminiGenerateContentStream] Error:", err.message);
    // Yield a fallback message so the stream doesn't die silently
    yield "\n\n[Sorry, I encountered an issue while generating the response.]";
  }
};

/**
 * Groq-shaped helper for interview code: messages[] → single Gemini call.
 */
export const geminiChatCompletion = async ({
  messages,
  temperature = 0.3,
  max_tokens = 2048,
  response_format,
  model = VERTEX_TEXT_MODEL,
  stream = false, // ← Add this default
}) => {
  const systemInstruction = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n");
  const userPrompt = messages
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n\n");

  const useJson = response_format?.type === "json_object";

  if (useJson && !stream) {
    // Keep existing behavior for JSON (safe)
    const data = await geminiGenerateJson({
      userPrompt,
      systemInstruction: systemInstruction || undefined,
      temperature,
      maxOutputTokens: max_tokens,
      model,
    });
    return {
      choices: [{ message: { content: JSON.stringify(data) } }],
    };
  }

  if (stream) {
    // NEW STREAMING PATH
    return geminiGenerateContentStream({
      userPrompt,
      systemInstruction: systemInstruction || undefined,
      temperature,
      maxOutputTokens: max_tokens,
      model,
    });
  }

  // Normal non-streaming fallback
  const text = await geminiGenerateContent({
    userPrompt,
    systemInstruction: systemInstruction || undefined,
    temperature,
    maxOutputTokens: max_tokens,
    model,
  });
  return { choices: [{ message: { content: text } }] };
};

function extractAudioBytesFromResponse(response) {
  const part = response?.candidates?.[0]?.content?.parts?.[0];
  if (part?.inlineData?.data) {
    return {
      buffer: Buffer.from(part.inlineData.data, "base64"),
      mimeType: part.inlineData.mimeType || "",
    };
  }
  if (response?.data && typeof response.data === "string") {
    return { buffer: Buffer.from(response.data, "base64"), mimeType: "" };
  }
  throw new Error("TTS response contained no audio inline data");
}

/** Wrap raw PCM (LINEAR16) from Vertex TTS as a playable WAV for browsers. */
function pcm16ToWav(pcmBuffer, sampleRate = 24000, channels = 1) {
  const bitsPerSample = 16;
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/** Remove TTS markup tags so synthesis is faster and cleaner. */
export const stripTtsMarkup = (text) =>
  String(text || "")
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

/**
 * TTS via Vertex Gemini TTS (default gemini-2.5-flash-tts — low latency).
 * Vertex returns LINEAR16 PCM — we wrap as WAV.
 */
export const convertTextToSpeech = async (text) => {
  const input = stripTtsMarkup(text).substring(0, 2000);
  if (!input) {
    throw new Error("Text is required for TTS");
  }

  const ai = getVertexAI();
  const ttsModels = [
    VERTEX_TTS_MODEL,
    "gemini-2.5-flash-tts",
    "gemini-3.1-flash-tts-preview",
  ].filter((m, i, arr) => m && arr.indexOf(m) === i);
  const baseConfig = {
    responseModalities: ["AUDIO"],
    speechConfig: {
      languageCode: "en-US",
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: "Kore",
        },
      },
    },
  };

  let response;
  let lastErr;
  for (const ttsModel of ttsModels) {
    try {
      response = await ai.models.generateContent({
        model: ttsModel,
        contents: input,
        config: baseConfig,
      });
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`[Vertex TTS] ${ttsModel} failed:`, err.message);
    }
  }
  if (!response) {
    throw lastErr || new Error("All TTS models failed");
  }

  const { buffer, mimeType } = extractAudioBytesFromResponse(response);

  if (mimeType.includes("mp3") || mimeType.includes("mpeg")) {
    return buffer;
  }

  // Default Vertex output: audio/l16; rate=24000; channels=1
  let sampleRate = 24000;
  const rateMatch = mimeType.match(/rate=(\d+)/);
  if (rateMatch) sampleRate = parseInt(rateMatch[1], 10);

  return pcm16ToWav(buffer, sampleRate, 1);
};

/** MIME type to send with convertTextToSpeech output */
export const TTS_OUTPUT_MIME = "audio/wav";

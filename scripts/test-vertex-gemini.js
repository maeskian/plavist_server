/**
 * Quick Vertex AI smoke test (text JSON + TTS).
 * Run from plavist_sever: node scripts/test-vertex-gemini.js
 */
import dotenv from "dotenv";
dotenv.config();

import {
  VERTEX_PROJECT,
  VERTEX_LOCATION,
  VERTEX_FAST_MODEL,
  VERTEX_TEXT_MODEL,
  VERTEX_ANALYSIS_MODEL,
  VERTEX_TTS_MODEL,
  geminiGenerateJson,
  convertTextToSpeech,
} from "../src/services/vertexGemini.service.js";
import fs from "fs";

async function main() {
  console.log("Project:", VERTEX_PROJECT);
  console.log("Location:", VERTEX_LOCATION);
  console.log("Fast model:", VERTEX_FAST_MODEL);
  console.log("Text model:", VERTEX_TEXT_MODEL);
  console.log("Analysis model:", VERTEX_ANALYSIS_MODEL);
  console.log("TTS model:", VERTEX_TTS_MODEL);
  console.log("---");

  const t0 = Date.now();
  const json = await geminiGenerateJson({
    model: VERTEX_FAST_MODEL,
    systemInstruction: "Return only JSON.",
    userPrompt:
      'Return {"ok":true,"message":"Vertex Gemini text works"} as JSON.',
    temperature: 0,
    maxOutputTokens: 64,
  });
  console.log("Fast JSON:", json, `(${Date.now() - t0}ms)`);

  const audio = await convertTextToSpeech(
    "Hello [short pause] this is a Plavist interview test [enthusiasm].",
  );
  const outPath = "/tmp/plavist-tts-test.wav";
  fs.writeFileSync(outPath, audio);
  console.log("TTS OK — wrote", outPath, `(${audio.length} bytes, WAV)`);
  console.log("\nAll Vertex checks passed.");
}

main().catch((err) => {
  console.error("\nVertex test FAILED:", err.message);
  console.error(
    "\nFix: enable Vertex AI API, set GOOGLE_CLOUD_PROJECT, then run:\n  gcloud auth application-default login\n  # or set GOOGLE_APPLICATION_CREDENTIALS to a service account JSON\n",
  );
  process.exit(1);
});

import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  vertexai: true,
  project: "plavist-mvp",
  location: "us-central1",
});

async function tryConfig(label, config) {
  try {
    const r = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: "Say cheerfully: Hello from Plavist.",
      config,
    });
    const p = r.candidates?.[0]?.content?.parts?.[0];
    console.log(label, "OK", p?.inlineData?.mimeType, p?.inlineData?.data?.length);
    return true;
  } catch (e) {
    console.log(label, "FAIL", e.message?.slice(0, 300));
    return false;
  }
}

await tryConfig("modalities only", {
  responseModalities: ["AUDIO"],
  speechConfig: {
    voiceConfig: {
      prebuiltVoiceConfig: { voiceName: "Kore" },
    },
  },
});

await tryConfig("mime mp3", {
  responseMimeType: "audio/mp3",
  responseModalities: ["AUDIO"],
  speechConfig: {
    languageCode: "en-US",
    voiceConfig: {
      prebuiltVoiceConfig: { voiceName: "Kore" },
    },
  },
});

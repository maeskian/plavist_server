import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

async function run() {
  const ai = new GoogleGenAI({
    vertexai: true,
    project: process.env.GCP_PROJECT_ID,
    location: process.env.GCP_LOCATION || "us-central1",
  });

  try {
    console.log(`Using Project: ${process.env.GCP_PROJECT_ID}`);

    // UPDATE: Changed gemini-1.5-flash to gemini-2.5-flash
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Give me one hard interview question for a Node.js developer regarding event loops.",
            },
          ],
        },
      ],
    });

    console.log("\n--- AI Interviewer Question ---");
    console.log(response.text);
  } catch (error) {
    console.error("\n--- Connection Error ---");
    // Detailed error for troubleshooting
    console.error(error);
  }
}

run();

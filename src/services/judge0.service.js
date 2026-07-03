import axios from "axios";

const JUDGE0_BASE = "https://judge0-ce.p.rapidapi.com";
const RAPIDAPI_KEY = process.env.JUDGE0_RAPIDAPI_KEY;

// Judge0 language IDs — add more as needed
export const LANGUAGE_MAP = {
  javascript: 63, // Node.js 12.14.0
  python: 71,     // Python 3.8.1
  java: 62,       // Java 13.0.1
  cpp: 54,        // C++ (GCC 9.2.0)
  c: 50,          // C (GCC 9.2.0)
  typescript: 74, // TypeScript 3.7.4
  go: 60,         // Go 1.13.5
  ruby: 72,       // Ruby 2.7.0
};

const JUDGE0_HEADERS = {
  "X-RapidAPI-Key": RAPIDAPI_KEY,
  "X-RapidAPI-Host": "judge0-ce.p.rapidapi.com",
  "Content-Type": "application/json",
};

/**
 * Submits code to Judge0 and polls until result is ready.
 * Returns the raw Judge0 result object.
 */
export async function runOnJudge0(code, languageId, stdin = "") {
  if (!RAPIDAPI_KEY) {
    throw new Error("JUDGE0_RAPIDAPI_KEY is not set in environment variables");
  }

  // Step 1: Submit
  const submitRes = await axios.post(
    `${JUDGE0_BASE}/submissions?base64_encoded=false&wait=false`,
    { source_code: code, language_id: languageId, stdin },
    { headers: JUDGE0_HEADERS },
  );

  const submissionToken = submitRes.data.token;
  if (!submissionToken) {
    throw new Error("Judge0 did not return a submission token");
  }

  // Step 2: Poll — status id 1=In Queue, 2=Processing, 3+=Done
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 1000));

    const pollRes = await axios.get(
      `${JUDGE0_BASE}/submissions/${submissionToken}?base64_encoded=false`,
      { headers: JUDGE0_HEADERS },
    );

    const result = pollRes.data;
    if (result.status?.id > 2) return result;
  }

  throw new Error("Judge0 execution timed out after 12 seconds");
}

/**
 * Runs code against a single test case and returns a structured result.
 */
export async function runTestCase(code, languageId, testCase) {
  try {
    const result = await runOnJudge0(code, languageId, testCase.input ?? "");
    const actualOutput = (result.stdout ?? "").trim();
    const expectedOutput = (testCase.expectedOutput ?? "").trim();
    const passed = result.status?.id === 3 && actualOutput === expectedOutput;

    return {
      passed,
      input: testCase.input ?? "",
      expectedOutput: testCase.expectedOutput ?? "",
      actualOutput,
      description: testCase.description ?? "",
      error: result.stderr || result.compile_output || null,
    };
  } catch (err) {
    return {
      passed: false,
      input: testCase.input ?? "",
      expectedOutput: testCase.expectedOutput ?? "",
      actualOutput: "",
      description: testCase.description ?? "",
      error: err.message || "Execution failed",
    };
  }
}

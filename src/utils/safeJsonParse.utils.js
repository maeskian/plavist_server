/** Extract first balanced JSON object or array from prose-wrapped LLM output. */
function extractBalancedJson(text) {
  const startObj = text.indexOf("{");
  const startArr = text.indexOf("[");
  let start = -1;
  if (startObj === -1) start = startArr;
  else if (startArr === -1) start = startObj;
  else start = Math.min(startObj, startArr);

  if (start === -1) return null;

  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (c === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (c === open) depth++;
    if (c === close) {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }

  return null;
}

/** Repair control characters inside JSON string values. */
function repairJsonControlChars(cleaned) {
  let inString = false;
  let escaped = false;
  let out = "";
  for (let i = 0; i < cleaned.length; i++) {
    const c = cleaned[i];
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
  return out;
}

function stripTrailingCommas(json) {
  return json.replace(/,\s*([}\]])/g, "$1");
}

/** Last-resort: pull string/number/object fields from malformed JSON-like text. */
export function extractLooseJsonFields(raw) {
  const text = String(raw || "");
  const result = {};

  const stringFieldRe = /"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:\s*"((?:\\.|[^"\\])*)"/g;
  let match;
  while ((match = stringFieldRe.exec(text)) !== null) {
    result[match[1]] = match[2]
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }

  const numberFieldRe = /"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:\s*(-?\d+(?:\.\d+)?)/g;
  while ((match = numberFieldRe.exec(text)) !== null) {
    if (!(match[1] in result)) {
      result[match[1]] = Number(match[2]);
    }
  }

  // Nested aiResumeToJobAnalysis { "aiScore": 72, ... }
  const nestedMatch = text.match(/"aiResumeToJobAnalysis"\s*:\s*\{([^{}]*)\}/);
  if (nestedMatch) {
    const inner = nestedMatch[1];
    const nested = {};
    let innerMatch;
    const innerNumRe = /"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:\s*(-?\d+(?:\.\d+)?)/g;
    while ((innerMatch = innerNumRe.exec(inner)) !== null) {
      nested[innerMatch[1]] = Number(innerMatch[2]);
    }
    if (Object.keys(nested).length > 0) {
      result.aiResumeToJobAnalysis = nested;
    }
  }

  const extractQuotedArray = (fieldName) => {
    const match = text.match(
      new RegExp(`"${fieldName}"\\s*:\\s*\\[([\\s\\S]*?)\\]`),
    );
    if (!match || result[fieldName]) return;
    const items = [...match[1].matchAll(/"((?:\\.|[^"\\])*)"/g)]
      .map((m) =>
        m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\").toLowerCase().trim(),
      )
      .filter(Boolean);
    if (items.length) result[fieldName] = items;
  };

  // Resume analysis + profile parse skill arrays
  extractQuotedArray("extractedSkills");
  extractQuotedArray("skills");

  // Mentor / coaching report arrays (string lists)
  extractQuotedArray("highlights");
  extractQuotedArray("practicePrompts");
  extractQuotedArray("interviewTips");

  // Recover nested objects via balanced braces
  const nestedObjRe = /"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:\s*\{/g;
  while ((match = nestedObjRe.exec(text)) !== null) {
    const key = match[1];
    if (result[key] && typeof result[key] === "object") continue;
    const startIdx = match.index + match[0].length - 1;
    const balanced = extractBalancedJson(text.slice(startIdx));
    if (!balanced) continue;
    const parsed = tryParseJson(balanced);
    if (parsed && typeof parsed === "object") {
      result[key] = parsed;
    }
  }

  // Recover arrays of objects / mixed arrays via balanced brackets
  const arrayFieldRe = /"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:\s*\[/g;
  while ((match = arrayFieldRe.exec(text)) !== null) {
    const key = match[1];
    if (Array.isArray(result[key]) && result[key].length > 0) continue;
    const startIdx = match.index + match[0].length - 1;
    const balanced = extractBalancedJson(text.slice(startIdx));
    if (!balanced) continue;
    const parsed = tryParseJson(balanced);
    if (Array.isArray(parsed)) {
      result[key] = parsed;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

function tryParseJson(candidate) {
  try {
    return JSON.parse(candidate);
  } catch {
    try {
      return JSON.parse(repairJsonControlChars(candidate));
    } catch {
      try {
        return JSON.parse(stripTrailingCommas(candidate));
      } catch {
        try {
          return JSON.parse(
            stripTrailingCommas(repairJsonControlChars(candidate)),
          );
        } catch {
          return null;
        }
      }
    }
  }
}

/** Decode HTML entities that some Vertex API response wrappers inject. */
function decodeHtmlEntities(str) {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'");
}

/** Parse JSON from LLM output; repair common formatting issues. */
export function safeJsonParse(raw) {
  const cleaned = decodeHtmlEntities(String(raw || ""))
    .replace(/```json\n?/gi, "")
    .replace(/```\n?/g, "")
    .trim();

  const attempts = [cleaned];
  const balanced = extractBalancedJson(cleaned);
  if (balanced && balanced !== cleaned) {
    attempts.push(balanced);
  }

  for (const attempt of attempts) {
    const parsed = tryParseJson(attempt);
    if (parsed !== null) return parsed;
  }

  const loose = extractLooseJsonFields(cleaned);
  if (loose) return loose;

  throw new SyntaxError("Could not parse JSON from model output");
}

/** Debug helper — log raw model output when parsing fails. */
export function logJsonParseFailure(label, raw, err) {
  const text = String(raw || "");
  console.error(`[${label}] JSON parse failed: ${err?.message || err}`);
  console.error(
    `[${label}] Raw length=${text.length} snippet:`,
    text.slice(0, 600).replace(/\s+/g, " "),
  );
}

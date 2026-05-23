/** Extract first JSON object or array from prose-wrapped LLM output. */
function extractJsonSubstring(text) {
  const startObj = text.indexOf("{");
  const startArr = text.indexOf("[");
  let start = -1;
  if (startObj === -1) start = startArr;
  else if (startArr === -1) start = startObj;
  else start = Math.min(startObj, startArr);

  if (start === -1) return null;

  const open = text[start];
  const close = open === "{" ? "}" : "]";
  const end = text.lastIndexOf(close);
  if (end <= start) return null;
  return text.slice(start, end + 1);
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

/** Parse JSON from LLM output; repair common control-character issues inside strings. */
export function safeJsonParse(raw) {
  const cleaned = String(raw || "")
    .replace(/```json\n?/gi, "")
    .replace(/```\n?/g, "")
    .trim();

  const attempts = [cleaned];
  const extracted = extractJsonSubstring(cleaned);
  if (extracted && extracted !== cleaned) {
    attempts.push(extracted);
  }

  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      try {
        return JSON.parse(repairJsonControlChars(attempt));
      } catch {
        // try next attempt
      }
    }
  }

  throw new SyntaxError("Could not parse JSON from model output");
}

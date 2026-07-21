// Strips server control tags from live interview AI transcript text.
const ANY_CONTROL_TAG_RE =
  /\[(CODE_REVIEW_COMING|CODE_REVIEW_READY|CODE_REVIEW_FAILED|CODE_REVIEW_CLEARED|KEEP_GOING|TIME|TIME_STATUS|STAGE_CODE|STAGE_VERBAL|START|RESUME)\]/gi;

const CONTROL_TAG_PREFIX_RE =
  /^\[(CODE_REVIEW_COMING|CODE_REVIEW_READY|CODE_REVIEW_FAILED|CODE_REVIEW_CLEARED|KEEP_GOING|TIME|TIME_STATUS|STAGE_CODE|STAGE_VERBAL|START|RESUME)\]\s*/i;

export const stripControlTags = (text = "") => {
  let out = String(text).replace(ANY_CONTROL_TAG_RE, "").trim();
  out = out.replace(/\s{2,}/g, " ").trim();
  return out;
};

export const isUsableSpokenText = (text = "") => {
  const cleaned = stripControlTags(text);
  if (!cleaned) return false;
  if (CONTROL_TAG_PREFIX_RE.test(text.trim()) && cleaned.length < 8) return false;
  return true;
};

const COLLEGES_API_BASE =
  process.env.COLLEGES_API_BASE || "https://colleges-api-india.fly.dev";

/**
 * Search Indian colleges via AISHE data API (proxied to avoid CORS).
 * @param {string} keyword
 * @returns {Promise<Array<{ id: string, name: string, university: string, type: string, state: string, district: string }>>}
 */
export async function searchCollegesIndia(keyword) {
  const q = String(keyword || "").trim();
  if (!q || q.length < 2) return [];

  const res = await fetch(`${COLLEGES_API_BASE}/colleges/search`, {
    method: "POST",
    headers: { Keyword: q },
  });

  if (!res.ok) {
    throw new Error(`Colleges API error: ${res.status}`);
  }

  const rows = await res.json();
  if (!Array.isArray(rows)) return [];

  return rows.map((row) => ({
    id: String(row[0] ?? ""),
    name: String(row[2] ?? "").trim(),
    university: String(row[1] ?? "").trim(),
    type: String(row[3] ?? "").trim(),
    state: String(row[4] ?? "").trim(),
    district: String(row[5] ?? "").trim(),
  }));
}

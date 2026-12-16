import "server-only";
import { finalizeDrafts, plusDays, timeIn, dateIn } from "./core";

const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.6-flash";
// HQ_GEMINI_API only exists so the end-to-end tests can point the app at a fake Gemini.
const BASE = () => process.env.HQ_GEMINI_API || "https://generativelanguage.googleapis.com/v1beta";
export const MAX_TEXT = 4000;

const schema = (cfg) => ({
  type: "OBJECT",
  properties: {
    tasks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          area: { type: "STRING", enum: [...Object.keys(cfg.areas), "none"] },
          type: { type: "STRING" },
          proj: { type: "STRING" },
          course: { type: "STRING" },
          due: { type: "STRING", description: "YYYY-MM-DD or empty" },
          time: { type: "STRING", description: "HH:MM 24h or empty" },
          duration_min: { type: "INTEGER" },
          priority: { type: "STRING", enum: ["P0", "P1", "P2"] },
          assumptions: { type: "STRING" },
        },
        required: ["title", "area", "priority"],
      },
    },
  },
  required: ["tasks"],
});

function systemPrompt(cfg, today, now) {
  const wd = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const list = (o) => Object.entries(o || {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : v.description || v.title || v.name || ""}`).join("\n");
  const areas = Object.entries(cfg.areas).map(([k, a]) => `${k}: ${a.option}${a.description ? ` (${a.description})` : ""}`).join("\n");
  return `You turn the user's plain-language notes (in any language) into HQ tasks.
Now is ${today} ${now} (${wd}) in ${cfg.timezone}. Resolve relative dates ("Friday", "next week", "내일") against it.
Times after midnight said as "tonight" or "오늘 밤" (e.g. "tonight 1AM", "새벽 2시") fall on the NEXT calendar date:
at ${today} ${now}, "tonight 1:00AM" means due ${plusDays(today, 1)}, time 01:00.
Whenever a clock time is given, always fill due as well.

Areas (key: meaning; only these):
${areas}
If a task clearly fits none of them, use area "none".

Types (key: meaning):
${list(cfg.types) || "none"}
Projects (proj key): ${Object.keys(cfg.projects || {}).join(", ") || "none"}
Courses (course key):
${list(cfg.courses) || "none"}

Rules:
- One entry per separate task. Title: short, imperative, specific; keep the user's language.
- due: the deadline or the day it happens, YYYY-MM-DD; empty if none.
- time/duration_min only if a clock time was said (duration 0 if unknown).
- priority: P0 = blocking or exam/deadline within 2 days; P1 = this week; otherwise P2.
- Never invent experimental details. Never estimate hours.
- Use only the keys listed above for type/proj/course; leave them empty if unsure.
- The user may type shortcuts: "p0"/"p1"/"p2" (priority) and "#<area key>" (area). Obey them and leave them out of the title.
- assumptions: one short line on anything you guessed.`;
}

export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY);

/**
 * Without Gemini: the whole text is one task. Shortcuts (#area, p0-p2) and simple times and day words
 * ("2pm", "tomorrow") still work; the area defaults to the first one.
 */
export function parsePlain(cfg, text) {
  const today = dateIn(cfg.timezone);
  const now = timeIn(cfg.timezone);
  const line = String(text).split("\n")[0].trim();
  const drafts = finalizeDrafts([{ title: line, area: Object.keys(cfg.areas)[0], priority: cfg.default_priority }], { text: line, cfg, today, now });
  // The words that became the date and time don't belong in the title ("Call Sam tomorrow 3pm" → "Call Sam").
  for (const d of drafts) {
    const t = d.title
      .replace(/\b(?:on |at |by )?(?:the )?(?:day after tomorrow|tomorrow|today|tonight)\b/gi, " ")
      .replace(/\b(?:at |by )?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)(?=\s|$|[.,;])/gi, " ")
      .replace(/(?:^|\s)(?:at |by )?(?:[01]?\d|2[0-3]):[0-5]\d(?=\s|$|[.,;])/g, " ")
      .replace(/(?:새벽|오전|오후|저녁|밤)?\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분|\s*반)?/g, " ")
      .replace(/(?:^|\s)(?:모레|내일|오늘)(?=\s|$)/g, " ")
      .replace(/\s{2,}/g, " ").trim();
    if (t) d.title = t;
  }
  return { drafts, raw: "" };
}

/** Parse free text into task drafts. Returns {drafts, raw}. */
export async function parseTasks(cfg, text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return parsePlain(cfg, text);
  const today = dateIn(cfg.timezone);
  const now = timeIn(cfg.timezone);
  const r = await fetch(`${BASE()}/models/${encodeURIComponent(MODEL())}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt(cfg, today, now) }] },
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: schema(cfg), temperature: 0.2 },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  }).catch((e) => { throw new Error(`Gemini didn't answer (${e.name === "TimeoutError" ? "timed out after 30 s" : e.message}).`); });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    const msg = j.error?.message || r.statusText;
    if (r.status === 429) throw new Error("Gemini's rate limit was hit. Wait a minute and try again.");
    if (r.status === 400 || r.status === 404) throw new Error(`Gemini rejected the request: ${msg} (check GEMINI_MODEL).`);
    if (r.status === 401 || r.status === 403) throw new Error("Gemini refused the API key (check GEMINI_API_KEY).");
    throw new Error(`Gemini ${r.status}: ${msg}`);
  }
  const j = await r.json();
  const raw = j.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!raw) throw new Error(`Gemini returned nothing${j.promptFeedback?.blockReason ? ` (blocked: ${j.promptFeedback.blockReason})` : ""}.`);
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("Gemini's answer wasn't valid JSON. Try again or rephrase."); }
  return { drafts: finalizeDrafts(data.tasks, { text, cfg, today, now }), raw };
}

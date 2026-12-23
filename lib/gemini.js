import "server-only";
import { finalizeDrafts, finalizeChanges, parseCommands, plusDays, timeIn, dateIn } from "./core";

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
          estimate: { type: "NUMBER", description: "hours the task takes, only if the user said a duration" },
          priority: { type: "STRING", enum: ["P0", "P1", "P2"] },
          assumptions: { type: "STRING" },
        },
        required: ["title", "area", "priority"],
      },
    },
    changes: {
      type: "ARRAY",
      description: "Changes to tasks already on the board, by their #number",
      items: {
        type: "OBJECT",
        properties: {
          number: { type: "INTEGER" },
          status: { type: "STRING", description: `one of ${cfg.statuses.join(", ")}, or empty` },
          due: { type: "STRING", description: "YYYY-MM-DD or empty" },
          time: { type: "STRING", description: "HH:MM 24h or empty" },
          estimate: { type: "NUMBER", description: "hours, only if the user said it" },
          priority: { type: "STRING", description: `${cfg.priorities.join(", ")} or empty` },
          sprint: { type: "STRING", description: "this, next, none, or empty" },
        },
        required: ["number"],
      },
    },
  },
  required: ["tasks", "changes"],
});

/** The board as Gemini sees it: open tasks and ones finished in the last week, one line each. */
function boardLines(items, today) {
  const week = plusDays(today, -7);
  return (items || [])
    .filter((it) => it.number && it.area && (!it.done || (it.closedAt || "").slice(0, 10) >= week))
    .sort((a, b) => Number(a.done) - Number(b.done) || (b.number || 0) - (a.number || 0))
    .slice(0, 120)
    .map((it) => `#${it.number} [${it.done ? "Done" : it.status || "Todo"}] ${it.title}` +
      [it.due && `due ${it.due}${it.meta?.time ? ` ${it.meta.time}` : ""}`, it.estimate != null && `est ${it.estimate}h`, it.priority,
        it.sprint && `sprint ${it.sprint.title}`].filter(Boolean).map((x) => `, ${x}`).join(""))
    .join("\n");
}

function systemPrompt(cfg, today, now, board) {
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
- Never invent experimental details.
- estimate: hours of work, ONLY when the user said a duration ("2h", "1.5 hours", "90 min", "2시간"); 0 otherwise. Never guess one. Leave the duration out of the title.
- Use only the keys listed above for type/proj/course; leave them empty if unsure.
- The user may type shortcuts: "p0"/"p1"/"p2" (priority) and "#<area key>" (area). Obey them and leave them out of the title.
- assumptions: one short line on anything you guessed.

Tasks already on the board (number, status, title, details):
${board || "(none)"}

Changes to existing tasks:
- When the user talks about a task that is already on the board (finished it, it's in review, started it, move it to
  another day, change its estimate or priority, put it in this/next week's sprint or back in the backlog), put an
  entry in "changes" with that task's number. Do NOT add it again as a new task.
- "this", "that", "the exam one" etc. mean the board task that fits best. If none fits clearly, leave it out.
- status: one of ${cfg.statuses.join(", ")}. Finished → ${cfg.status_roles.done}; started → ${cfg.status_roles.doing}${cfg.status_roles.waiting ? `; waiting/in review → ${cfg.status_roles.waiting}` : ""}.
- Fill only the fields the user changed; leave the rest empty. sprint: "this" (this week), "next" (next week), "none" (backlog).
- A message can have both new tasks and changes.`;
}

export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY);

/**
 * Without Gemini: each line is one task. Shortcuts (#area, p0-p2) and simple times and day words
 * ("2pm", "tomorrow") still work; the area defaults to the first one.
 */
export function parsePlain(cfg, text) {
  const today = dateIn(cfg.timezone);
  const now = timeIn(cfg.timezone);
  const drafts = String(text).split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 20)
    .flatMap((line) => finalizeDrafts([{ title: line, area: Object.keys(cfg.areas)[0], priority: cfg.default_priority }], { text: line, cfg, today, now }));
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

/**
 * Free text → new task drafts and changes to existing tasks. Returns {drafts, changes, raw}.
 * Lines like "#22 done" are handled here without AI; the rest goes to Gemini, or becomes tasks without it.
 * board = { items, iterations } (the current board).
 */
export async function parseTasks(cfg, text, board = { items: [], iterations: [] }) {
  const today = dateIn(cfg.timezone);
  const now = timeIn(cfg.timezone);
  const ctx = { cfg, iterations: board.iterations, today };
  const cmd = parseCommands(text, cfg, today);
  const own = finalizeChanges(cmd.changes, board.items, ctx);
  text = cmd.rest.join("\n").trim();
  if (!text) return { drafts: [], changes: own, raw: "" };
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ...parsePlain(cfg, text), changes: own };
  const r = await fetch(`${BASE()}/models/${encodeURIComponent(MODEL())}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt(cfg, today, now, boardLines(board.items, today)) }] },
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
  return {
    drafts: finalizeDrafts(data.tasks, { text, cfg, today, now }),
    changes: finalizeChanges([...cmd.changes, ...(data.changes || [])], board.items, ctx),
    raw,
  };
}

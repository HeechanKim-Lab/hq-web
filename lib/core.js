// Pure logic shared by the server code and the unit tests (web/tests/*.test.mjs).
// No network, no Next.js, no config import: everything it needs is passed in.

// ------------------------------------------------------------------ dates and times
export const ISO_DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function plusDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" for `date` in time zone `tz`. */
export function dateIn(tz, date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(date);
}

/** "HH:MM" (24h) for `date` in time zone `tz`. */
export function timeIn(tz, date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** Monday of the week containing `iso`. */
export function mondayOf(iso) {
  const dow = (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;
  return plusDays(iso, -dow);
}

/** Accepts "2026-12-17", "2026-12-17T01:00", "2026-12-7"; returns a valid ISO date or "". */
export function normDate(s) {
  const m = String(s || "").match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return "";
  const iso = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if (!ISO_DATE.test(iso)) return "";
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : ""; // rejects Feb 30
}

/** Accepts "01:00", "1:00", "1:00 AM", "2:15 p.m.", "T01:00"; returns "HH:MM" or "". */
export function normTime(s) {
  const m = String(s || "").match(/(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?/i);
  if (!m) return "";
  let h = Number(m[1]);
  const min = Number(m[2]);
  const ap = (m[3] || "").toLowerCase()[0];
  if (ap && (h < 1 || h > 12)) return "";
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (h > 23 || min > 59) return "";
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** English times without minutes ("2pm", "11 a.m.") and Korean times ("새벽 2시", "오후 3시 반"). */
export function timeFromText(text) {
  const s = String(text || "");
  const en = normTime(s.replace(/(^|[^:\d])(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)/i, "$1$2:00 $3"));
  return en || koreanTime(s);
}

export function koreanTime(s) {
  const m = String(s).match(/(새벽|오전|오후|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/);
  if (!m) return "";
  let h = Number(m[2]);
  const min = m[3] ? Number(m[3]) : m[4] ? 30 : 0;
  const part = m[1];
  if ((part === "오후" || part === "저녁" || (part === "밤" && h >= 6)) && h < 12) h += 12;
  if ((part === "새벽" || part === "오전") && h === 12) h = 0;
  if (h > 23 || min > 59) return "";
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Day words in the text → date, or "" ("tonight" is left to the time rule). */
export function dayWord(s, today) {
  const t = String(s || "").toLowerCase();
  if (/day after tomorrow|모레/.test(t)) return plusDays(today, 2);
  if (/tomorrow|내일/.test(t)) return plusDays(today, 1);
  if (/today|오늘/.test(t)) return today;
  return "";
}

// ------------------------------------------------------------------ prompt box drafts
/**
 * Clean up Gemini's task list. Anything it got wrong or left out is fixed here, deterministically.
 * ctx = { text, cfg, today, now }  (today "YYYY-MM-DD", now "HH:MM", both in HQ's time zone)
 */
/** Typed shortcuts that always win over Gemini: "p0"/"p1"/"p2" for priority, "#<area key>" (e.g. "#work") for area. */
export function quickTokens(text, cfg) {
  const s = String(text || "");
  const p = s.match(/(?:^|\s)!?[pP]([0-2])(?=\s|$|[.,;])/);
  const a = s.match(/(?:^|\s)#([\w-]+)/g)?.map((x) => x.trim().slice(1).toLowerCase()).find((k) => Object.hasOwn(cfg.areas, k));
  const strip = (title) => String(title || "")
    .replace(/(^|\s)!?[pP][0-2](?=\s|$|[.,;])/g, "$1")
    .replace(/(^|\s)#([\w-]+)/g, (m, sp, k) => (Object.hasOwn(cfg.areas, k.toLowerCase()) ? sp : m))
    .replace(/\s{2,}/g, " ").trim();
  return { priority: p ? `P${p[1]}` : "", area: a || "", strip };
}

export function finalizeDrafts(tasks, { text, cfg, today, now }) {
  const list = Array.isArray(tasks) ? tasks : [];
  const single = list.length === 1;
  const q = quickTokens(text, cfg);
  return list.map((t) => {
    t = { ...(t || {}) };
    if (single) {
      if (q.priority) t.priority = q.priority;
      if (q.area) t.area = q.area;
      t.title = q.strip(t.title);
    }
    let due = normDate(t.due);
    let time = normTime(t.time) || (String(t.due || "").includes("T") ? normTime(t.due) : "");
    if (single) {
      if (!time) time = timeFromText(text);
      if (!due) due = dayWord(text, today);
    }
    // A time with no date: today, or tomorrow if that time has already passed.
    if (time && !due) due = time > now ? today : plusDays(today, 1);
    const pick = (table, k) => (k && table && Object.prototype.hasOwnProperty.call(table, k) ? k : "");
    return {
      title: String(t.title || "").trim().slice(0, 256),
      area: pick(cfg.areas, t.area) || "none",
      type: pick(cfg.types, t.type),
      proj: pick(cfg.projects, t.proj),
      course: pick(cfg.courses, t.course),
      due,
      time,
      duration_min: time && Number.isFinite(t.duration_min) && t.duration_min > 0 ? Math.min(Math.round(t.duration_min), 24 * 60) : 0,
      priority: ["P0", "P1", "P2"].includes(t.priority) ? t.priority : cfg.default_priority || "P2",
      assumptions: String(t.assumptions || "").slice(0, 300),
    };
  }).filter((t) => t.title);
}

// ------------------------------------------------------------------ issue body metadata (same as hq.py)
export const META_RE = /\n?<!-- hq: (\{.*?\}) -->\s*$/s;

export function getMeta(body) {
  const m = String(body || "").match(META_RE);
  if (!m) return {};
  try {
    const v = JSON.parse(m[1]);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

/** Python's json.dumps(meta, ensure_ascii=False) for a flat object, so the CLI and the app write identical bodies. */
function pyJson(obj) {
  return `{${Object.entries(obj).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ")}}`;
}

export function setMeta(body, meta) {
  const base = String(body || "").replace(META_RE, "").trimEnd();
  const clean = Object.fromEntries(Object.entries(meta || {}).filter(([, v]) => v != null && v !== ""));
  if (!Object.keys(clean).length) return base;
  return `${base ? `${base}\n\n` : ""}<!-- hq: ${pyJson(clean)} -->`;
}

// ------------------------------------------------------------------ board items
/** A GitHub project item node → the flat task the UI uses. Null for deleted-issue placeholders. */
export function normalizeItem(n, cfg) {
  if (!n || n.isArchived || !n.content?.__typename) return null;
  const c = n.content;
  const fv = {};
  for (const v of n.fieldValues?.nodes || []) {
    if (!v?.field?.name) continue;
    const t = v.__typename || "";
    fv[v.field.name] = t.endsWith("DateValue") ? v.date
      : t.endsWith("NumberValue") ? v.number
      : t.endsWith("SingleSelectValue") ? v.name
      : t.endsWith("IterationValue") ? { id: v.iterationId, title: v.title, startDate: v.startDate, duration: v.duration }
      : null;
  }
  const labels = (c.labels?.nodes || []).map((l) => l.name);
  const optionToArea = Object.fromEntries(Object.entries(cfg.areas).map(([k, a]) => [a.option, k]));
  let area = optionToArea[fv.Area] || null;
  if (!area) for (const l of labels) if (l.startsWith("area:") && Object.hasOwn(cfg.areas, l.slice(5))) area = l.slice(5);
  const status = fv.Status || null;
  return {
    id: n.id,
    issueId: c.__typename === "Issue" ? c.id : null,
    number: c.number ?? null,
    title: c.title || "(untitled)",
    url: c.url || null,
    done: c.state === "CLOSED" || status === cfg.status_roles.done,
    closedAt: c.closedAt || null,
    labels,
    area,
    status,
    priority: fv.Priority || null,
    start: fv.Start || null,
    due: fv.Due || null,
    estimate: typeof fv.Estimate === "number" ? fv.Estimate : null,
    spent: typeof fv.Spent === "number" ? fv.Spent : null,
    sprint: fv[cfg.sprint.field] || null,
    meta: getMeta(c.body),
  };
}

export function sprintFor(iterations, iso) {
  if (!iso) return null;
  return (iterations || []).find((it) => it.startDate <= iso && iso < plusDays(it.startDate, it.duration)) || null;
}

const byDue = (a, b) =>
  (a.due || "9999").localeCompare(b.due || "9999") ||
  (a.priority || "P9").localeCompare(b.priority || "P9") ||
  (a.number || 0) - (b.number || 0);

/** Board columns: open tasks by status, plus tasks closed in the last `doneDays` days. */
export function boardColumns(items, { statuses, doneStatus, todoStatus, area, today, doneDays = 14 }) {
  const since = plusDays(today, -doneDays);
  const shown = items.filter((it) => (!area || it.area === area) && (!it.done || (it.closedAt || "").slice(0, 10) >= since));
  return statuses.map((s) => ({
    status: s,
    items: shown.filter((it) => (it.done ? doneStatus : it.status || todoStatus) === s)
      .sort(s === doneStatus ? (a, b) => (b.closedAt || "").localeCompare(a.closedAt || "") : byDue),
  }));
}

const hours = (list) => Math.round(list.reduce((s, it) => s + (Number(it.estimate) || 0), 0) * 100) / 100;

/** Everything the Sprint tab shows, for sprint `sprintId` (default: the one containing today). */
export function sprintView(items, iterations, { sprintId, today, areas }) {
  const its = iterations || [];
  const current = sprintFor(its, today);
  const sprint = its.find((i) => i.id === sprintId) || current || null;
  if (!sprint) return { sprint: null, current };
  const k = its.findIndex((i) => i.id === sprint.id);
  const prev = its[k - 1] || null;
  const next = its[k + 1] || null;
  const inSprint = items.filter((it) => it.sprint?.id === sprint.id && it.area);
  const open = inSprint.filter((it) => !it.done).sort(byDue);
  const done = inSprint.filter((it) => it.done).sort(byDue);
  const candidates = items
    .filter((it) => !it.done && it.area && it.sprint?.id !== sprint.id && (!it.sprint || it.sprint.startDate < sprint.startDate))
    .sort(byDue);
  const byArea = Object.keys(areas).map((a) => {
    const l = inSprint.filter((it) => it.area === a);
    return { area: a, count: l.length, planned: hours(l), done: hours(l.filter((it) => it.done)) };
  });
  return {
    sprint,
    current,
    prev,
    next,
    end: plusDays(sprint.startDate, sprint.duration - 1),
    isCurrent: sprint.id === current?.id,
    inSprint,
    open,
    done,
    planned: hours(inSprint),
    finished: hours(done),
    prevFinished: prev ? hours(items.filter((it) => it.sprint?.id === prev.id && it.done)) : null,
    missingEstimate: open.filter((it) => it.estimate == null).length,
    candidates,
    byArea,
  };
}

// ------------------------------------------------------------------ input validation for server actions
export function parseHours(v) {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 200) throw new Error("Estimate must be between 0 and 200 hours.");
  return Math.round(n * 4) / 4; // quarter hours
}

/** Validates drafts coming back from the browser before anything is written to GitHub. */
export function validateDraft(d, cfg) {
  const title = String(d?.title || "").trim();
  if (!title) throw new Error("A task needs a title.");
  if (title.length > 256) throw new Error("Title is too long (256 characters max).");
  if (typeof d?.area !== "string" || !Object.hasOwn(cfg.areas, d.area)) throw new Error(`Area must be one of ${Object.keys(cfg.areas).join(", ")}.`);
  if (d.due && !normDate(d.due)) throw new Error(`"${d.due}" isn't a valid date.`);
  if (d.time && !HM.test(d.time)) throw new Error(`"${d.time}" isn't a valid time.`);
  if (d.priority && !cfg.priorities.includes(d.priority)) throw new Error(`Priority must be ${cfg.priorities.join(", ")}.`);
  const ok = (table, k) => (typeof k === "string" && k && table && Object.hasOwn(table, k) ? k : "");
  return {
    title,
    area: d.area,
    type: ok(cfg.types, d.type),
    proj: ok(cfg.projects, d.proj),
    course: ok(cfg.courses, d.course),
    due: d.due ? normDate(d.due) : "",
    time: d.time || "",
    duration_min: d.time && Number(d.duration_min) > 0 ? Math.min(Math.round(Number(d.duration_min)), 1440) : 0,
    priority: d.priority || cfg.default_priority || "P2",
  };
}

/** Month grid for the Calendar tab: weeks of 7 cells, null for padding. weekStart 0 = Sunday (default), 1 = Monday. */
export function monthGrid(ym, weekStart = 0) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym || "");
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  const first = `${ym}-01`;
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() - weekStart + 7) % 7;
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${ym}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const prev = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  return { cells, prev, next, first };
}

/** Short, relative due label for cards: {text, tone} where tone is "overdue" | "soon" | "". */
export function dueLabel(due, today, done = false) {
  if (!due) return { text: "", tone: "" };
  const days = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5);
  const d = new Date(`${due}T12:00:00Z`);
  const wd = d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
  const md = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (done) return { text: md, tone: "" };
  if (days < 0) return { text: days === -1 ? "Yesterday" : `${-days} days late`, tone: "overdue" };
  if (days === 0) return { text: "Today", tone: "soon" };
  if (days === 1) return { text: "Tomorrow", tone: "soon" };
  if (days < 7) return { text: wd, tone: "" };
  return { text: md, tone: "" };
}

/** ISO week number of an ISO date (Monday-start weeks; matches the "W51" sprint titles). */
export function isoWeek(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
}

// ------------------------------------------------------------------ time tracking
// Stored in the issue's hidden metadata (same block hq.py uses):
//   timer: "2026-12-17T01:20:00.000Z"  while a timer runs
//   log:   {"2026-12-17": 1.5, ...}     hours per day (Seoul dates)
// The board's "Spent" field holds the total, so GitHub views and Insights can use it too.
export const MAX_SESSION_H = 12; // a timer left running overnight is capped, not counted as 30 hours

export function spentFromLog(log) {
  return Math.round(Object.values(log || {}).reduce((s, h) => s + (Number(h) || 0), 0) * 100) / 100;
}

/** Stop a running timer: returns {meta, hours, capped}. Hours go to the Seoul date the timer started. */
export function stopTimer(meta, nowMs, tz) {
  const m = { ...(meta || {}) };
  if (!m.timer) return { meta: m, hours: 0, capped: false };
  const started = Date.parse(m.timer);
  let hours = Number.isFinite(started) ? Math.max(0, (nowMs - started) / 3600e3) : 0;
  const capped = hours > MAX_SESSION_H;
  if (capped) hours = MAX_SESSION_H;
  hours = Math.round(hours * 100) / 100;
  delete m.timer;
  if (hours > 0) {
    const day = dateIn(tz, new Date(Number.isFinite(started) ? started : nowMs));
    m.log = { ...(m.log || {}), [day]: Math.round(((Number(m.log?.[day]) || 0) + hours) * 100) / 100 };
  }
  return { meta: m, hours, capped };
}

/** Add hours by hand (e.g. "I worked 1.5 h on this today"). Negative values correct mistakes. */
export function logTime(meta, day, hours) {
  const m = { ...(meta || {}) };
  const h = Math.round((Number(m.log?.[day]) || 0) * 100 + Math.round(hours * 100)) / 100;
  const log = { ...(m.log || {}) };
  if (h > 0) log[day] = h; else delete log[day];
  if (Object.keys(log).length) m.log = log; else delete m.log;
  return m;
}

// ------------------------------------------------------------------ burn-up
/**
 * Burn-up for one sprint, one point per day:
 *   scope  = planned hours (estimates of tasks in the sprint; today's value, GitHub keeps no history)
 *   done   = estimates of tasks finished by that day (by close date)
 *   spent  = hours actually logged by that day (time tracking)
 * Days after today are null for done/spent.
 */
export function burnup(items, sprint, today, tz) {
  const days = Array.from({ length: sprint.duration }, (_, i) => plusDays(sprint.startDate, i));
  const inSprint = items.filter((it) => it.sprint?.id === sprint.id && it.area);
  const scope = hours(inSprint);
  const closedDay = (it) => (it.closedAt ? dateIn(tz, new Date(it.closedAt)) : today);
  const points = days.map((d) => {
    const future = d > today;
    const done = future ? null : hours(inSprint.filter((it) => it.done && closedDay(it) <= d));
    const spent = future ? null : Math.round(inSprint.reduce((s, it) =>
      s + Object.entries(it.meta?.log || {}).reduce((a, [day, h]) => a + (day >= sprint.startDate && day <= d ? Number(h) || 0 : 0), 0), 0) * 100) / 100;
    return { day: d, scope, done, spent };
  });
  return { days, scope, points };
}

// ------------------------------------------------------------------ WIP limits
/** {count, limit, over, full} for a column; limit null/0 means "no limit". */
export function wip(count, limit) {
  const l = Number(limit) || 0;
  return { count, limit: l || null, over: !!l && count > l, full: !!l && count === l };
}

// ------------------------------------------------------------------ Today planner
export const DAY_START = "07:00";
export const DAY_END = "24:00";

export function minutes(hm) {
  const [h, m] = String(hm).split(":").map(Number);
  return h * 60 + m;
}
export function hm(min) {
  const m = Math.max(0, Math.min(24 * 60, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Default block length for a task put on the timeline: its own duration, else its estimate, else 1 h. */
/**
 * A block's length on Today (and its event's length in the calendar feeds). The Estimate wins, so Today and
 * Sprint always show the same number; a separate length is only used without one, or for a multi-day
 * estimate (over 10 h).
 */
export function blockMinutes(it) {
  const est = Number(it.estimate);
  if (est > 0 && est <= 10) return Math.max(15, Math.round((est * 60) / 15) * 15);
  if (Number(it.meta?.duration_min) > 0) return Math.min(Number(it.meta.duration_min), 12 * 60);
  return 60;
}

/**
 * What the Today tab shows.
 *  scheduled: open or done tasks due today with a time (blocks on the timeline)
 *  queue:     open tasks to plan today: overdue, due today without a time, in progress, or in this week's sprint
 */
export function todayPlan(items, today, currentSprintId) {
  const withArea = items.filter((it) => it.area);
  const scheduled = withArea.filter((it) => it.due === today && it.meta?.time)
    .map((it) => ({ ...it, startMin: minutes(it.meta.time), endMin: minutes(it.meta.time) + blockMinutes(it) }))
    .sort((a, b) => a.startMin - b.startMin);
  const scheduledIds = new Set(scheduled.map((s) => s.id));
  const rank = (it) => (it.due && it.due < today ? 0 : it.due === today ? 1 : it.meta?.timer ? 2 : it.status === "In progress" ? 3 : 4);
  const queue = withArea.filter((it) => !it.done && !scheduledIds.has(it.id) && (
    (it.due && it.due <= today) || it.status === "In progress" || it.meta?.timer || (currentSprintId && it.sprint?.id === currentSprintId)))
    .sort((a, b) => rank(a) - rank(b) || byDue(a, b));
  return { scheduled, queue };
}

/** Lay out overlapping blocks side by side: adds {col, cols} to each (like a day view in a calendar app). */
export function layoutBlocks(blocks) {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out = [];
  let group = [], groupEnd = -1;
  const flush = () => {
    const cols = [];
    for (const b of group) {
      let c = cols.findIndex((end) => end <= b.startMin);
      if (c === -1) { c = cols.length; cols.push(0); }
      cols[c] = b.endMin;
      b.col = c;
    }
    for (const b of group) { b.cols = cols.length; out.push(b); }
    group = [];
  };
  for (const b0 of sorted) {
    const b = { ...b0 };
    if (group.length && b.startMin >= groupEnd) { flush(); groupEnd = -1; }
    group.push(b);
    groupEnd = Math.max(groupEnd, b.endMin);
  }
  if (group.length) flush();
  return out;
}

/**
 * WIP limits per area. `spec` is a number (same limit for every area) or {wet: 3, dry: 2, ...}.
 * Returns one entry per area: {area, count, limit, over, full}. Empty when the column has no limit.
 */
export function wipByArea(items, spec, areas) {
  if (spec == null || spec === 0) return [];
  return Object.keys(areas).map((a) => {
    const limit = typeof spec === "object" ? spec[a] : spec;
    return { area: a, ...wip(items.filter((it) => it.area === a).length, limit) };
  }).filter((w) => w.limit);
}

/**
 * What a column's WIP counter shows, from hq.config.json "wip_limits":
 *   a number  → one limit for the whole column (default, like a classic kanban board): {mode: "total", count, limit, over, full, mix}
 *   an object → a limit per area, e.g. {"wet": 2, "dry": 1, "study": 2}: {mode: "area", areas: [...]}
 * `mix` is how many cards of each area are in the column, for the small coloured dots.
 */
export function wipView(items, spec, areas) {
  if (spec == null || spec === 0 || spec === "") return null;
  if (typeof spec === "object") return { mode: "area", areas: wipByArea(items, spec, areas) };
  const mix = Object.keys(areas).map((a) => ({ area: a, count: items.filter((it) => it.area === a).length })).filter((m) => m.count);
  return { mode: "total", ...wip(items.length, spec), mix };
}

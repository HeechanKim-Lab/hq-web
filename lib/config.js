// HQ's settings live in the user's own data repo as hq.config.json, the same file the hq CLI (hq.py) uses.
// This module holds the defaults for a new board, checks a config read from GitHub, and turns it into
// what the rest of the app expects. It has no server-only imports so the tests can load it.

/** GitHub's single-select colours, which also name HQ's area colours. */
export const COLORS = ["GREEN", "BLUE", "PURPLE", "ORANGE", "RED", "PINK", "YELLOW", "GRAY"];
const LABEL_COLOR = { GREEN: "2da44e", BLUE: "0969da", PURPLE: "8250df", ORANGE: "d4691e", RED: "cf222e", PINK: "bf3989", YELLOW: "bf8700", GRAY: "6e7781" };
export const AREA_KEY = /^[a-z][a-z0-9-]{0,19}$/;
export const MAX_AREAS = 8;

export function makeArea(name, color = "GRAY", description = "", emoji = "•") {
  const c = COLORS.includes(color) ? color : "GRAY";
  return { option: name, color: c, emoji, label_color: LABEL_COLOR[c], description };
}

/** A new board's settings. Users change areas in setup, the rest in Settings or in the file. */
export const DEFAULTS = Object.freeze({
  project_title: "HQ",
  timezone: "UTC",
  week_start: 0, // 0 = Sunday, 1 = Monday (calendar grid only; sprints always start on their own start date)
  areas: {
    work: makeArea("Work", "BLUE", "Job, projects, research", "💼"),
    study: makeArea("Study", "PURPLE", "Classes, exams, reading", "📚"),
    life: makeArea("Life", "GREEN", "Health, home, people, errands", "🌱"),
  },
  statuses: ["Todo", "In progress", "In review", "Done"],
  status_roles: { todo: "Todo", doing: "In progress", waiting: "In review", done: "Done" },
  priorities: ["P0", "P1", "P2"],
  default_priority: "P2",
  types: {},
  projects: {},
  courses: {},
  sprint: { field: "Sprint", start: "", length_days: 7, count: 52 },
  calendar: { name: "HQ · tasks", file_prefix: "hq", show_done_days: 14, alarm_minutes_timed: 30, alarm_allday_hour: 9 },
  wip_limits: { "In progress": 3 },
  apple_calendars: [],
});

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

function validTz(tz) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * A config file's JSON → a complete, checked config. Unknown keys are kept (hq.py has more).
 * Throws an Error that says which key is wrong, so a typo in the file gives a clear message.
 */
export function normalizeConfig(raw, { owner, repo } = {}) {
  if (!isObj(raw)) throw new Error("hq.config.json must hold a JSON object.");
  const c = { ...structuredClone(DEFAULTS), ...raw };
  for (const k of ["sprint", "calendar"]) c[k] = { ...DEFAULTS[k], ...(isObj(raw[k]) ? raw[k] : {}) };
  if (owner) c.owner = owner;
  if (repo) c.repo = repo;

  if (!isObj(c.areas) || !Object.keys(c.areas).length) throw new Error("hq.config.json: \"areas\" needs at least one area.");
  const keys = Object.keys(c.areas);
  if (keys.length > MAX_AREAS) throw new Error(`hq.config.json: at most ${MAX_AREAS} areas.`);
  for (const k of keys) {
    if (!AREA_KEY.test(k)) throw new Error(`hq.config.json: area key "${k}" must be lower-case letters, digits or "-" (max 20).`);
    const a = c.areas[k];
    if (!isObj(a) || typeof a.option !== "string" || !a.option.trim()) throw new Error(`hq.config.json: area "${k}" needs an "option" name.`);
    c.areas[k] = { ...makeArea(a.option, a.color, a.description || "", a.emoji || "•"), ...a, color: COLORS.includes(a.color) ? a.color : "GRAY" };
  }
  if (!Array.isArray(c.statuses) || c.statuses.length < 2 || !c.statuses.every((s) => typeof s === "string" && s))
    throw new Error("hq.config.json: \"statuses\" must list at least two status names.");
  if (!isObj(c.status_roles)) throw new Error("hq.config.json: \"status_roles\" is missing.");
  for (const r of ["todo", "doing", "done"])
    if (!c.statuses.includes(c.status_roles[r])) throw new Error(`hq.config.json: status_roles.${r} must be one of the statuses.`);
  if (c.status_roles.waiting && !c.statuses.includes(c.status_roles.waiting)) delete c.status_roles.waiting;
  if (!Array.isArray(c.priorities) || !c.priorities.length) c.priorities = [...DEFAULTS.priorities];
  if (!c.priorities.includes(c.default_priority)) c.default_priority = c.priorities[c.priorities.length - 1];
  if (!validTz(c.timezone)) throw new Error(`hq.config.json: "${c.timezone}" isn't a time zone name (e.g. Asia/Seoul).`);
  c.week_start = Number(c.week_start) === 1 ? 1 : 0;
  c.apple_calendars = Array.isArray(c.apple_calendars) ? c.apple_calendars.filter((u) => typeof u === "string").slice(0, 10) : [];
  for (const k of ["types", "projects", "courses"]) if (!isObj(c[k])) c[k] = {};
  if (c.wip_limits != null && !isObj(c.wip_limits)) c.wip_limits = {};
  return c;
}

/** The data repo for a signed-in user: HQ_REPO ("owner/name") if set, otherwise <login>/<HQ_REPO_NAME or "hq">. */
export function repoFor(login, env = process.env) {
  const fixed = (env.HQ_REPO || "").trim();
  if (fixed) {
    const m = fixed.match(/^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/);
    if (!m) throw new Error(`HQ_REPO must look like owner/name, not "${fixed}".`);
    return { owner: m[1], repo: m[2] };
  }
  const name = (env.HQ_REPO_NAME || "hq").trim();
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) throw new Error(`HQ_REPO_NAME "${name}" isn't a valid repository name.`);
  return { owner: login, repo: name };
}

/** CSS for the configured areas: every area key becomes a class that carries its colour. */
export function areaCss(areas) {
  return Object.entries(areas)
    .filter(([k]) => AREA_KEY.test(k))
    .map(([k, a]) => {
      const c = `var(--c-${(COLORS.includes(a.color) ? a.color : "GRAY").toLowerCase()})`;
      return `.a-${k}.a-${k}{--c:${c};--t:color-mix(in srgb,${c} 14%,var(--surface))}`; // doubled class: wins over element defaults
    })
    .join("\n");
}

/** One sprint title per start date, like hq.py: "W51 · Dec 14". */
export function sprintTitle(startISO) {
  const d = new Date(`${startISO}T12:00:00Z`);
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const wk = Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  return `W${String(wk).padStart(2, "0")} · ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
}

/** Areas typed in the setup form → config areas. [{name, color}] → { key: area }. */
export function areasFromForm(rows) {
  const out = {};
  for (const [i, r] of rows.entries()) {
    const name = String(r.name || "").trim().slice(0, 40);
    if (!name) continue;
    let key = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20);
    if (!AREA_KEY.test(key) || out[key]) key = `area${i + 1}`;
    out[key] = makeArea(name, COLORS.includes(r.color) ? r.color : "GRAY", String(r.description || "").slice(0, 100));
  }
  if (!Object.keys(out).length) throw new Error("Name at least one area.");
  if (Object.keys(out).length > MAX_AREAS) throw new Error(`At most ${MAX_AREAS} areas.`);
  return out;
}


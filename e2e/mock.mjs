// Fake GitHub (REST + GraphQL), fake Gemini and a fake published calendar, for the end-to-end tests.
// Keeps state in memory. Two accounts:
//   ada  (token "test-token")  an existing board set up by the hq CLI: areas wet/dry/study, project #3, seeded tasks
//   bea  (token "fresh-token") nothing yet: no repo, no project. The setup flow creates everything.
import http from "node:http";
import { createHash } from "node:crypto";

const USERS = { "test-token": "ada", "fresh-token": "bea" };
// Dates are relative to today in Seoul (ada's time zone), so the suite works on any day.
const DAY = 864e5;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
const add = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const mon = add(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
const isoWeek = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY + 1) / 7); };
const md = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const its = [-1, 0, 1, 2].map((k) => { const s = add(mon, 7 * k); return { id: `w${k + 1}`, title: `W${String(isoWeek(s)).padStart(2, "0")} · ${md(s)}`, startDate: s, duration: 7 }; });
const [wPrev, wCur, , wNext2] = its.map((i) => i.id);

let delay = 0;
export const state = { issues: {}, items: {}, dispatches: 0, log: [], repos: {}, projects: {} };
const byId = {}; // field id -> field (all projects)
let nextIssue = 100, nextItem = 1, nextField = 1, nextProject = 10, nextOpt = 1;

const sha = (s) => createHash("sha1").update(s).digest("hex");
function putFile(repo, path, text) {
  repo.files[path] = { content: Buffer.from(text).toString("base64"), sha: sha(text), text };
}
function makeRepo(owner, name, priv = true) {
  const r = { owner, name, private: priv, node_id: `R_${owner}_${name}`, files: {}, labels: [] };
  state.repos[`${owner}/${name}`] = r;
  return r;
}
function addField(p, name, type, options, iter) {
  const id = name === "Spent" && p.owner === "ada" ? "F_spent" : `F_${nextField++}`;
  let f;
  if (type === "SINGLE_SELECT") f = { __typename: "ProjectV2SingleSelectField", id, name, dataType: type, options: options.map((o) => ({ id: `o${nextOpt++}`, name: o.name })) };
  else if (type === "ITERATION") f = { __typename: "ProjectV2IterationField", id, name, dataType: type, configuration: { completedIterations: [], iterations: iter.iterations.map((x, i) => ({ id: `${id}_i${i}`, ...x })) } };
  else f = { __typename: "ProjectV2Field", id, name, dataType: type };
  p.fields[name] = f;
  byId[id] = f;
  return f;
}
function makeProject(owner, title, number = nextProject++) {
  const p = { id: `PVT_${owner}_${number}`, owner, number, title, fields: {} };
  (state.projects[owner] ||= []).push(p);
  addField(p, "Status", "SINGLE_SELECT", ["Todo", "In Progress", "Done"].map((name) => ({ name }))); // GitHub's defaults
  return p;
}
const projectById = (id) => Object.values(state.projects).flat().find((p) => p.id === id);

// ---------------------------------------------------------------- ada: an existing hq CLI board
const adaRepo = makeRepo("ada", "hq");
putFile(adaRepo, "hq.config.json", JSON.stringify({
  owner: "ada", repo: "hq", project_title: "HQ", project_number: 3, timezone: "Asia/Seoul",
  areas: {
    wet: { option: "Wet lab", color: "GREEN", emoji: "🧪", label_color: "2da44e", description: "Bench work" },
    dry: { option: "Dry lab", color: "BLUE", emoji: "💻", label_color: "0969da", description: "Analysis" },
    study: { option: "Study", color: "PURPLE", emoji: "📚", label_color: "8250df", description: "Classes, exams, papers" },
  },
  statuses: ["Todo", "In progress", "In review", "Done"],
  status_roles: { todo: "Todo", doing: "In progress", waiting: "In review", done: "Done" },
  priorities: ["P0", "P1", "P2"], default_priority: "P2",
  projects: { wetlab: { repo: "plant-lab", area: "wet" } }, courses: { swe: "Software Engineering" }, types: { reading: "Paper", exam: "Exam" },
  sprint: { field: "Sprint", start: its[0].startDate, length_days: 7, count: 4 },
  calendar: { name: "HQ · tasks", file_prefix: "hq", gist_id: "g123", show_done_days: 14 },
  wip_limits: { "In progress": 3, "In review": 2 },
}, null, 2));
const adaProject = { id: "PVT_1", owner: "ada", number: 3, title: "HQ", fields: {} };
state.projects.ada = [adaProject];
for (const [name, opts, id] of [["Status", ["Todo", "In progress", "In review", "Done"], "F_status"], ["Area", ["Wet lab", "Dry lab", "Study", "Other"], "F_area"], ["Priority", ["P0", "P1", "P2"], "F_prio"]]) {
  const f = addField(adaProject, name, "SINGLE_SELECT", opts.map((n) => ({ name: n })));
  delete byId[f.id];
  f.id = id;
  byId[id] = f;
}
for (const [name, type] of [["Start", "DATE"], ["Due", "DATE"], ["Estimate", "NUMBER"]]) addField(adaProject, name, type);
adaProject.fields.Sprint = { __typename: "ProjectV2IterationField", id: "F_sprint", name: "Sprint", dataType: "ITERATION", configuration: { iterations: its.slice(1), completedIterations: its.slice(0, 1) } };
byId.F_sprint = adaProject.fields.Sprint;

function addIssue(repo, title, labels, body = "", extra = {}) {
  const n = nextIssue++;
  state.issues[n] = { number: n, id: `I_${n}`, node_id: `I_${n}`, repo: `${repo.owner}/${repo.name}`, title, labels, body, state: "OPEN", closedAt: null, ...extra };
  return state.issues[n];
}
function addItem(project, issueNumber, values = {}) {
  const id = `PVTI_${nextItem++}`;
  state.items[id] = { id, project: project.id, issue: issueNumber, values, archived: false };
  return state.items[id];
}
const seed = [
  ["qPCR: UPF2 on F1 cDNA", "wet", { Status: "Todo", Area: "Wet lab", Priority: "P1", Due: add(mon, 4), Estimate: 3, Sprint: wCur }, { time: "14:00" }],
  ["RNA extraction F2 lines", "wet", { Status: "In progress", Area: "Wet lab", Priority: "P2", Start: add(mon, 1), Due: add(mon, 3), Sprint: wCur }, { timer: new Date(Date.now() - 90 * 60e3).toISOString() }],
  ["LinDA on ITS2 counts", "dry", { Status: "Done", Area: "Dry lab", Priority: "P2", Due: add(mon, 1), Estimate: 2, Sprint: wCur }, null, { state: "CLOSED", closedAt: new Date(Date.now() - 60e3).toISOString() } /* the most recent Done card, whatever the time of day */],
  ["Algorithm HW 5", "study", { Status: "Todo", Area: "Study", Priority: "P0", Due: add(mon, 3), Estimate: 3, Sprint: wCur }],
  ["Order TURBO DNase", "wet", { Status: "Todo", Area: "Wet lab", Priority: "P1", Due: add(mon, -5), Sprint: wPrev }],
  ["Re-run QIIME2 denoising", "dry", { Status: "Todo", Area: "Dry lab", Priority: "P2" }],
  ["Plant physiology final", "study", { Status: "Todo", Area: "Study", Priority: "P1", Start: add(mon, 7), Due: add(mon, 16), Sprint: wNext2 }],
  ...[1, 2, 3, 4, 5, 6].map((k) => [`Finished thing ${k}`, "study", { Status: "Done", Area: "Study", Priority: "P2" }, null,
    { state: "CLOSED", closedAt: new Date(Date.now() - k * 3600e3).toISOString() }]),
];
for (const [title, area, v, meta, extra] of seed) {
  const iss = addIssue(adaRepo, title, [`area:${area}`], meta ? `<!-- hq: ${JSON.stringify(meta)} -->` : "", extra);
  addItem(adaProject, iss.number, v);
}
state.items.PVTI_dead = { id: "PVTI_dead", project: "PVT_1", issue: null, values: { Status: "Todo" }, archived: false }; // a deleted-issue placeholder

// ---------------------------------------------------------------- GraphQL
function iterationOf(f, id) {
  const c = f.configuration;
  return [...c.completedIterations, ...c.iterations].find((i) => i.id === id);
}
function fieldValueNodes(p, values) {
  return Object.entries(values).map(([name, v]) => {
    const f = p.fields[name];
    if (f.__typename === "ProjectV2SingleSelectField") return { __typename: "ProjectV2ItemFieldSingleSelectValue", name: v, field: { name } };
    if (f.__typename === "ProjectV2IterationField") { const it = iterationOf(f, v); return { __typename: "ProjectV2ItemFieldIterationValue", iterationId: v, title: it.title, startDate: it.startDate, duration: it.duration, field: { name } }; }
    if (f.dataType === "DATE") return { __typename: "ProjectV2ItemFieldDateValue", date: v, field: { name } };
    return { __typename: "ProjectV2ItemFieldNumberValue", number: v, field: { name } };
  });
}
function itemNode(p, it) {
  const iss = it.issue ? state.issues[it.issue] : null;
  return {
    id: it.id, isArchived: it.archived,
    content: iss ? { __typename: "Issue", id: iss.id, number: iss.number, title: iss.title, url: `https://github.com/${iss.repo}/issues/${iss.number}`, state: iss.state, body: iss.body, closedAt: iss.closedAt, labels: { nodes: iss.labels.map((name) => ({ name })) } } : null,
    fieldValues: { nodes: fieldValueNodes(p, it.values) },
  };
}
const projectOf = (login, owner, number) => (owner === login ? (state.projects[owner] || []).find((p) => p.number === number) : null);
const projectJson = (p) => ({ id: p.id, url: `https://github.com/users/${p.owner}/projects/${p.number}`, fields: { nodes: Object.values(p.fields) } });

function gql(login, q, v) {
  if (q.includes("organization(")) return { __error: "organizations aren't faked" };
  if (q.includes("projectsV2(first: 50)")) {
    if (v.owner !== login) return { user: null };
    return { user: { id: `U_${login}`, projectsV2: { nodes: (state.projects[login] || []).map((p) => ({ id: p.id, number: p.number, title: p.title, url: projectJson(p).url })) } } };
  }
  if (q.includes("createProjectV2(")) {
    const p = makeProject(login, v.title);
    state.log.push(["newproject", login, p.number]);
    return { createProjectV2: { projectV2: { id: p.id, number: p.number, url: projectJson(p).url } } };
  }
  if (q.includes("linkProjectV2ToRepository")) return { linkProjectV2ToRepository: { repository: { id: v.repo } } };
  if (q.includes("items(first: 1)")) {
    const p = projectOf(login, v.owner, v.number);
    return { user: { projectV2: p ? { ...projectJson(p), items: { totalCount: Object.values(state.items).filter((i) => i.project === p.id).length } } : null } };
  }
  if (q.includes("fields(first: 50)")) {
    const p = projectOf(login, v.owner, v.number);
    return { user: { projectV2: p ? projectJson(p) : null } };
  }
  if (q.includes("items(first: 100")) {
    const p = projectOf(login, v.owner, v.number);
    return { user: { projectV2: { items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: Object.values(state.items).filter((i) => i.project === p.id).map((i) => itemNode(p, i)) } } } };
  }
  if (q.includes("addProjectV2ItemById")) {
    const n = Number(v.content.slice(2));
    if (state.issues[n].title.includes("FAILFIELD")) return { __error: "Field update exploded" };
    return { addProjectV2ItemById: { item: { id: addItem(projectById(v.project), n).id } } };
  }
  if (q.includes("updateProjectV2ItemFieldValue")) {
    const it = state.items[v.item]; const f = byId[v.field];
    const val = v.value.singleSelectOptionId ? f.options.find((o) => o.id === v.value.singleSelectOptionId).name : v.value.iterationId ?? v.value.date ?? v.value.number ?? v.value.text;
    it.values[f.name] = val; state.log.push(["set", v.item, f.name, val]);
    return { updateProjectV2ItemFieldValue: { projectV2Item: { id: v.item } } };
  }
  if (q.includes("createProjectV2Field")) {
    const p = projectById(v.project);
    if (p.fields[v.name]) return { __error: `Name has already been taken: ${v.name}` };
    const f = addField(p, v.name, v.type || "NUMBER", v.options || [], v.iter);
    state.log.push(["newfield", v.name]);
    return { createProjectV2Field: { projectV2Field: { id: f.id, name: f.name, dataType: f.dataType } } };
  }
  if (q.includes("updateProjectV2Field(")) {
    const f = byId[v.field];
    f.options = v.options.map((o) => ({ id: `o${nextOpt++}`, name: o.name }));
    state.log.push(["options", f.name, f.options.map((o) => o.name)]);
    return { updateProjectV2Field: { projectV2Field: { id: f.id, name: f.name } } };
  }
  if (q.includes("clearProjectV2ItemFieldValue")) {
    delete state.items[v.item].values[byId[v.field].name]; state.log.push(["clear", v.item, byId[v.field].name]);
    return { clearProjectV2ItemFieldValue: { projectV2Item: { id: v.item } } };
  }
  return { __error: `unknown query ${q.slice(0, 60)}` };
}

// ---------------------------------------------------------------- Gemini + calendar
function gemini(text, system = "") {
  if (text.includes("ratelimit")) return [429, { error: { message: "Resource exhausted" } }];
  const tasks = [];
  const changes = [];
  // "TURBO arrived": the TURBO task is finished (a change, by its number from the board list) plus one new task.
  if (/TURBO arrived/i.test(text)) {
    const n = Object.values(state.issues).find((i) => i.title.includes("TURBO"))?.number;
    if (!system.includes(`#${n} [`)) return [200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ tasks: [{ title: "BOARD LIST MISSING", area: "wet", priority: "P2" }], changes: [] }) }] } }] }];
    changes.push({ number: n, status: "Done" }, { number: 99999, status: "Done" });
    tasks.push({ title: "Plate the transformants", area: "wet", priority: "P2" });
  }
  if (/SWE exam/i.test(text)) tasks.push({ title: "Prepare for SWE exam", area: "study", type: "reading", course: "swe", due: "", time: "", priority: "P0" });
  if (/milk/i.test(text)) tasks.push({ title: "Buy milk", area: "none", priority: "P2" });
  // One task per line, and (like a real model sometimes does) no estimates even though each line says one.
  if (/Research_Gap/.test(text)) for (const l of text.split("\n")) tasks.push({ title: `Read ${l.split(" by ")[0].replace(/^Read(ing)?\s+/i, "")}`, area: "study", priority: "P2" });
  if (/FAILFIELD/.test(text)) tasks.push({ title: "FAILFIELD task", area: "dry", priority: "P2", due: add(today, 3) });
  if (/qPCR friday/i.test(text)) tasks.push({ title: "qPCR plate", area: "wet", proj: "wetlab", due: add(today, 2), time: "2:00 PM", priority: "P1" });
  return [200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ tasks, changes }) }] } }] }];
}

// A fake published calendar: a timed event today 12:00-13:00 Seoul, and an all-day event today.
function appleIcs() {
  const d = today.replaceAll("-", "");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple Inc.//macOS//EN",
    "BEGIN:VEVENT", "UID:lunch", "SUMMARY:Lunch with Minji", `DTSTART:${d}T030000Z`, `DTEND:${d}T040000Z`, "END:VEVENT",
    "BEGIN:VEVENT", "UID:bday", "SUMMARY:Mom's birthday", `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${add(today, 1).replaceAll("-", "")}`, "END:VEVENT",
    "END:VCALENDAR"].join("\r\n");
}

// ---------------------------------------------------------------- REST
const send = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(obj === null ? "" : JSON.stringify(obj)); };
const repoJson = (r) => ({ name: r.name, full_name: `${r.owner}/${r.name}`, private: r.private, node_id: r.node_id, default_branch: "main", owner: { login: r.owner, type: "User", node_id: `U_${r.owner}` } });

function rest(login, req, url, j, res) {
  let m;
  const p = url.pathname;
  if (req.method === "GET" && p === "/user") return send(res, 200, { login });
  if (req.method === "POST" && p === "/user/repos") {
    if (state.repos[`${login}/${j.name}`]) return send(res, 422, { message: "name already exists on this account" });
    const r = makeRepo(login, j.name, j.private !== false);
    state.log.push(["newrepo", `${login}/${j.name}`, r.private]);
    return send(res, 201, repoJson(r));
  }
  if (!(m = p.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/))) return send(res, 404, { message: "Not Found" });
  const r = state.repos[`${m[1]}/${m[2]}`];
  if (!r || r.owner !== login) return send(res, 404, { message: "Not Found" });
  const sub = m[3] || "";
  if (req.method === "GET" && sub === "") return send(res, 200, repoJson(r));
  if (sub === "/contents/hq.config.json") {
    const f = r.files["hq.config.json"];
    if (req.method === "GET") return f ? send(res, 200, { content: f.content, sha: f.sha, encoding: "base64" }) : send(res, 404, { message: "Not Found" });
    if (req.method === "PUT") {
      if ((f && j.sha !== f.sha) || (!f && j.sha)) return send(res, 409, { message: "does not match" });
      putFile(r, "hq.config.json", Buffer.from(j.content, "base64").toString("utf8"));
      state.log.push(["config", `${r.owner}/${r.name}`, j.message]);
      return send(res, f ? 200 : 201, { content: { sha: r.files["hq.config.json"].sha } });
    }
  }
  if (sub.startsWith("/labels")) {
    if (req.method === "GET") return send(res, 200, r.labels);
    if (req.method === "POST") { r.labels.push({ name: j.name, color: j.color, description: j.description }); return send(res, 201, r.labels.at(-1)); }
  }
  if (req.method === "POST" && sub === "/issues") {
    const iss = addIssue(r, j.title, j.labels || [], j.body || ""); state.log.push(["issue", iss.number, j]);
    return send(res, 201, { ...iss, html_url: `https://github.com/${iss.repo}/issues/${iss.number}` });
  }
  if ((m = sub.match(/^\/issues\/(\d+)$/))) {
    const iss = state.issues[m[1]];
    if (!iss || iss.repo !== `${r.owner}/${r.name}`) return send(res, 404, { message: "Not Found" });
    if (req.method === "GET") return send(res, 200, iss);
    if (req.method === "PATCH") {
      if (j.state) { iss.state = j.state === "closed" ? "CLOSED" : "OPEN"; iss.closedAt = j.state === "closed" ? new Date().toISOString() : null; }
      if (typeof j.body === "string") iss.body = j.body;
      state.log.push(["patch", iss.number, j]); return send(res, 200, iss);
    }
  }
  if (req.method === "POST" && sub === "/actions/workflows/calendar.yml/dispatches") { state.dispatches++; return send(res, 204, null); }
  send(res, 404, { message: "Not Found" });
}

export function start(port) {
  return http.createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const j = body ? JSON.parse(body) : {};
    const url = new URL(req.url, "http://x");
    if (url.pathname.startsWith("/gemini/")) {
      if (req.headers["x-goog-api-key"] !== "test-gemini") return send(res, 403, { error: { message: "bad key" } });
      const [code, out] = gemini(j.contents?.[0]?.parts?.[0]?.text || "", j.systemInstruction?.parts?.[0]?.text || ""); return send(res, code, out);
    }
    if (url.pathname === "/__state") return send(res, 200, state);
    if (url.pathname === "/__delay") { delay = Number(url.searchParams.get("ms") || 0); return send(res, 200, { delay }); }
    if (url.pathname === "/apple.ics") { res.writeHead(200, { "content-type": "text/calendar" }); return res.end(appleIcs()); }
    if (url.pathname === "/redirect.ics") { res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" }); return res.end(); }
    const login = USERS[(req.headers.authorization || "").replace(/^Bearer /, "")];
    if (!login) return send(res, 401, { message: "Bad credentials" });
    if (delay) await new Promise((r) => setTimeout(r, delay)); // a slow GitHub, for latency tests
    if (url.pathname === "/graphql") {
      const d = gql(login, j.query, j.variables || {});
      if (d.__error) return send(res, 200, { data: null, errors: [{ message: d.__error }] });
      return send(res, 200, { data: d });
    }
    rest(login, req, url, j, res);
  }).listen(port, "127.0.0.1");
}

if (process.argv[1].endsWith("mock.mjs")) start(Number(process.argv[2] || 4010));

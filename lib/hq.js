import "server-only";
import { gh, gql, GitHubError, ownerField } from "./github";
import { DEMO, demoData } from "./demo";
import { normalizeItem, setMeta, getMeta, sprintFor, stopTimer, spentFromLog, logTime, dateIn, plusDays } from "./core";

// The board: a GitHub Project (v2) plus issues in the user's data repo. Same labels, fields and
// issue-body metadata as the hq CLI (hq.py), so both can be used on one board.
// Every function takes ctx = { token, cfg } (cfg from lib/repo-config).

export { GitHubError };
export const todayISO = (cfg) => dateIn(cfg.timezone || "UTC");
export const addDays = plusDays;

const FIELDS = `fields(first: 50) { nodes {
  __typename
  ... on ProjectV2Field { id name dataType }
  ... on ProjectV2SingleSelectField { id name dataType options { id name } }
  ... on ProjectV2IterationField { id name dataType configuration {
    iterations { id title startDate duration } completedIterations { id title startDate duration } } }
} }`;

const qProject = (cfg) => `query($owner: String!, $number: Int!) {
  ${ownerField(cfg)}(login: $owner) { projectV2(number: $number) { id url ${FIELDS} } } }`;

const qItems = (cfg) => `query($owner: String!, $number: Int!, $after: String) {
  ${ownerField(cfg)}(login: $owner) { projectV2(number: $number) { items(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id isArchived
      content { __typename
        ... on Issue { id number title url state body closedAt labels(first: 30) { nodes { name } } }
        ... on DraftIssue { id title body } }
      fieldValues(first: 30) { nodes { __typename
        ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { name } } }
        ... on ProjectV2ItemFieldNumberValue { number field { ... on ProjectV2FieldCommon { name } } }
        ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
        ... on ProjectV2ItemFieldIterationValue { title startDate duration iterationId field { ... on ProjectV2FieldCommon { name } } }
      } } } } } } }`;

const M_ADD = `mutation($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: {projectId: $project, contentId: $content}) { item { id } } }`;
const M_SET = `mutation($project: ID!, $item: ID!, $field: ID!, $value: ProjectV2FieldValue!) {
  updateProjectV2ItemFieldValue(input: {projectId: $project, itemId: $item, fieldId: $field, value: $value}) { projectV2Item { id } } }`;
const M_NEW_FIELD = `mutation($project: ID!, $name: String!) {
  createProjectV2Field(input: {projectId: $project, name: $name, dataType: NUMBER}) { projectV2Field { ... on ProjectV2Field { id name dataType } } } }`;
const M_CLEAR = `mutation($project: ID!, $item: ID!, $field: ID!) {
  clearProjectV2ItemFieldValue(input: {projectId: $project, itemId: $item, fieldId: $field}) { projectV2Item { id } } }`;

export async function getProject({ token, cfg }) {
  const p = (await gql(token, qProject(cfg), { owner: cfg.owner, number: cfg.project_number }))[ownerField(cfg)]?.projectV2;
  if (!p) throw new GitHubError(`Project #${cfg.project_number} of ${cfg.owner} wasn't found. Check project_number in hq.config.json, or run setup again.`, 404);
  const fields = Object.fromEntries(p.fields.nodes.filter(Boolean).map((f) => [f.name, f]));
  const sf = fields[cfg.sprint.field];
  const iterations = sf
    ? [...(sf.configuration?.completedIterations || []), ...(sf.configuration?.iterations || [])].sort((a, b) =>
        a.startDate.localeCompare(b.startDate))
    : [];
  return { id: p.id, url: p.url, fields, iterations };
}

export async function getItems({ token, cfg }) {
  const out = [];
  let after = null;
  for (let page = 0; page < 50; page++) { // 5,000 items max: a safety stop, not a real limit
    const d = (await gql(token, qItems(cfg), { owner: cfg.owner, number: cfg.project_number, after }))[ownerField(cfg)].projectV2.items;
    out.push(...d.nodes);
    if (!d.pageInfo.hasNextPage) break;
    after = d.pageInfo.endCursor;
  }
  return out.map((n) => normalizeItem(n, cfg)).filter(Boolean);
}

// Short cache so switching tabs doesn't re-read the whole board from GitHub each time.
// `since` is the time of your last change (a cookie set by the server actions): an entry older than
// that is never used, so your own edits show immediately even when the server has several instances.
const TTL_MS = 20_000;
const cache = new Map(); // token -> { t, data: Promise<{project, items}> }

export function invalidate(token) {
  cache.delete(token);
}

/** Board + iterations in one call, for pages. */
export async function loadAll(ctx, since = 0) {
  if (DEMO) {
    const ms = Number(process.env.HQ_DEMO_DELAY || 0); // simulate GitHub latency in demo mode
    if (ms) await new Promise((r) => setTimeout(r, ms));
    return demoData(ctx.cfg);
  }
  const hit = cache.get(ctx.token);
  if (hit && Date.now() - hit.t < TTL_MS && hit.t >= since) return hit.data;
  const data = Promise.all([getProject(ctx), getItems(ctx)]).then(([project, items]) => ({ project, items }));
  cache.set(ctx.token, { t: Date.now(), data });
  data.catch(() => cache.delete(ctx.token));
  return data;
}

async function setField({ token }, project, itemId, name, value) {
  const f = project.fields[name];
  if (!f) throw new Error(`The board has no '${name}' field. Open Settings and press "Repair board".`);
  if (value == null || value === "") {
    await gql(token, M_CLEAR, { project: project.id, item: itemId, field: f.id });
    return;
  }
  let v;
  if (f.__typename === "ProjectV2SingleSelectField") {
    const o = f.options.find((o) => o.name.toLowerCase() === String(value).toLowerCase());
    if (!o) throw new Error(`'${value}' is not an option of ${name}. Open Settings and press "Repair board".`);
    v = { singleSelectOptionId: o.id };
  } else if (f.__typename === "ProjectV2IterationField") {
    if (!project.iterations.some((i) => i.id === value)) throw new Error("That sprint doesn't exist on the board.");
    v = { iterationId: value };
  } else if (f.dataType === "DATE") v = { date: value };
  else if (f.dataType === "NUMBER") v = { number: Number(value) };
  else v = { text: String(value) };
  await gql(token, M_SET, { project: project.id, item: itemId, field: f.id, value: v });
}

/**
 * For boards that also use the hq CLI's gist feeds: ask its calendar workflow to rebuild them.
 * Only when hq.config.json has calendar.gist_id. Never fails the caller.
 */
export async function refreshCalendar({ token, cfg }) {
  if (!cfg.calendar?.gist_id) return;
  try {
    await gh(token, "POST", `/repos/${cfg.owner}/${cfg.repo}/actions/workflows/calendar.yml/dispatches`, { ref: "main" });
  } catch (e) {
    console.error("calendar refresh failed:", e.message);
  }
}

// ------------------------------------------------------------------ writes
const issuePath = (cfg, n) => `/repos/${cfg.owner}/${cfg.repo}/issues/${n}`;

/**
 * Same result as `hq add`: issue with labels + body metadata, project item, fields, sprint from the due date.
 * `t` must already be validated (core.validateDraft).
 */
export async function addTask(ctx, t, { refresh = true } = {}) {
  const { token, cfg } = ctx;
  const labels = [`area:${t.area}`];
  if (t.type) labels.push(`type:${t.type}`);
  if (t.proj) labels.push(`proj:${t.proj}`);
  if (t.course) labels.push(`course:${t.course}`);
  const body = setMeta("", { time: t.time || null, duration_min: t.duration_min || null });
  const iss = await gh(token, "POST", `/repos/${cfg.owner}/${cfg.repo}/issues`, { title: t.title, body, labels });
  try {
    const project = await getProject(ctx);
    const itemId = (await gql(token, M_ADD, { project: project.id, content: iss.node_id })).addProjectV2ItemById.item.id;
    await setField(ctx, project, itemId, "Status", cfg.status_roles.todo);
    await setField(ctx, project, itemId, "Area", cfg.areas[t.area].option);
    await setField(ctx, project, itemId, "Priority", t.priority || cfg.default_priority);
    if (t.estimate) await setField(ctx, project, itemId, "Estimate", t.estimate);
    if (t.due) {
      await setField(ctx, project, itemId, "Due", t.due);
      const sp = sprintFor(project.iterations, t.due);
      if (sp) await setField(ctx, project, itemId, cfg.sprint.field, sp.id);
    }
  } catch (e) {
    // The issue exists; say which one so it can be fixed instead of silently duplicated.
    throw new Error(`#${iss.number} was created, but its board fields weren't all set (${e.message}). Open it on GitHub to finish.`);
  }
  if (refresh) await refreshCalendar(ctx);
  return { number: iss.number, url: iss.html_url };
}

export async function setStatus(ctx, itemId, issueNumber, status) {
  const project = await getProject(ctx);
  await setField(ctx, project, itemId, "Status", status);
  if (issueNumber) {
    // Keep the issue state in step (the project's own workflows can do this too, but not instantly).
    const closed = status === ctx.cfg.status_roles.done;
    await gh(ctx.token, "PATCH", issuePath(ctx.cfg, issueNumber),
      closed ? { state: "closed", state_reason: "completed" } : { state: "open" });
  }
  await refreshCalendar(ctx);
}

/** Sets the Estimate. A task on the Today timeline then takes that length too (same number in Today and Sprint). */
export async function setEstimate(ctx, itemId, hours, issueNumber = null) {
  await setField(ctx, await getProject(ctx), itemId, "Estimate", hours);
  if (issueNumber && hours > 0 && hours <= 10) {
    let hadTime = false;
    await updateMeta(ctx, issueNumber, (m) => {
      hadTime = Boolean(m.time);
      return m.duration_min ? { ...m, duration_min: null } : m;
    });
    if (hadTime) await refreshCalendar(ctx); // its calendar event changes length
  }
}

export async function setPriority(ctx, itemId, priority) {
  await setField(ctx, await getProject(ctx), itemId, "Priority", priority);
}

export async function setSprint(ctx, itemId, iterationId) {
  await setField(ctx, await getProject(ctx), itemId, ctx.cfg.sprint.field, iterationId || null);
}

export async function setDue(ctx, itemId, due) {
  const project = await getProject(ctx);
  await setField(ctx, project, itemId, "Due", due || null);
  const sp = sprintFor(project.iterations, due);
  if (sp) await setField(ctx, project, itemId, ctx.cfg.sprint.field, sp.id);
  await refreshCalendar(ctx);
}

// ------------------------------------------------------------------ time tracking + scheduling
/** Read-modify-write the hidden metadata of an issue body. */
async function updateMeta({ token, cfg }, number, fn) {
  const iss = await gh(token, "GET", issuePath(cfg, number));
  const meta = fn(getMeta(iss.body));
  await gh(token, "PATCH", issuePath(cfg, number), { body: setMeta(iss.body || "", meta) });
  return meta;
}

/** The board's "Spent" number field (hours actually worked). Created the first time it's needed. */
async function spentField({ token }, project) {
  if (project.fields.Spent) return project;
  const f = (await gql(token, M_NEW_FIELD, { project: project.id, name: "Spent" })).createProjectV2Field.projectV2Field;
  return { ...project, fields: { ...project.fields, Spent: { __typename: "ProjectV2Field", ...f } } };
}

/** Start a timer on a task. Any other running timer is stopped first (one thing at a time). */
export async function startTimer(ctx, item, others = [], at = Date.now()) {
  if (!item.number) throw new Error("Timers work on issues, not draft items.");
  const project = getProject(ctx); // read once, shared; the writes below go to different issues, so they run together
  const todo = !item.status || item.status === ctx.cfg.status_roles.todo;
  await Promise.all([
    ...others.filter((o) => o.number && o.id !== item.id).map((o) => stopTimerFor(ctx, o, project, at)),
    updateMeta(ctx, item.number, (m) => ({ ...m, timer: new Date(at).toISOString() })),
    todo ? project.then((p) => setField(ctx, p, item.id, "Status", ctx.cfg.status_roles.doing)) : null,
  ]);
}

/** Stop the timer; adds the time to the day's log and updates the Spent field. Returns {hours, capped}. */
export async function stopTimerFor(ctx, item, projectP = null, at = Date.now()) {
  if (!item.number) return { hours: 0, capped: false };
  let result = { hours: 0, capped: false };
  const [meta, p] = await Promise.all([
    updateMeta(ctx, item.number, (m) => {
      result = stopTimer(m, at, ctx.cfg.timezone);
      return result.meta;
    }),
    projectP || getProject(ctx),
  ]);
  const project = await spentField(ctx, p);
  await setField(ctx, project, item.id, "Spent", spentFromLog(meta.log) || null);
  return { hours: result.hours, capped: result.capped };
}

/** Add (or with a negative number, remove) hours for today by hand. */
export async function addTime(ctx, item, hours) {
  if (!item.number) throw new Error("Time can only be logged on issues.");
  const meta = await updateMeta(ctx, item.number, (m) => logTime(m, todayISO(ctx.cfg), hours));
  const project = await spentField(ctx, await getProject(ctx));
  await setField(ctx, project, item.id, "Spent", spentFromLog(meta.log) || null);
}

/**
 * Put a task on the Today timeline (or take it off with time = ""). Calendar feeds show it as a timed block.
 * Length: estimateH sets the task's Estimate (the block follows it); durationMin > 0 stores a separate length;
 * durationMin 0 drops a separate length so the block follows the Estimate; nothing keeps what's there.
 */
export async function schedule(ctx, item, { due, time, durationMin, estimateH }) {
  if (!item.number) throw new Error("Only issues can be scheduled.");
  await updateMeta(ctx, item.number, (m) => {
    let dur = m.duration_min || null;
    if (estimateH != null || durationMin === 0) dur = null;
    else if (durationMin > 0) dur = durationMin;
    return { ...m, time: time || null, duration_min: time ? dur : null };
  });
  if (estimateH != null) await setField(ctx, await getProject(ctx), item.id, "Estimate", estimateH);
  if (due && due !== item.due) {
    const project = await getProject(ctx);
    await setField(ctx, project, item.id, "Due", due);
    const sp = sprintFor(project.iterations, due);
    if (sp) await setField(ctx, project, item.id, ctx.cfg.sprint.field, sp.id);
  }
  await refreshCalendar(ctx);
}

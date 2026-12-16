import "server-only";
import { gh, gql, GitHubError } from "./github";
import { writeConfig, forgetConfig } from "./repo-config";
import { sprintTitle, normalizeConfig, DEFAULTS } from "./config";
export { areasFromForm } from "./config";
import { mondayOf, plusDays, dateIn } from "./core";

// First-run setup and "Repair board": the web version of `hq setup`. Every step checks what's there
// first, so running it twice changes nothing. Returns a log of what it did, for the page to show.

const Q_OWNER_PROJECTS = (kind) => `query($owner: String!) {
  ${kind}(login: $owner) { id projectsV2(first: 50) { nodes { id number title url } } } }`;
const Q_FIELDS = (kind) => `query($owner: String!, $number: Int!) {
  ${kind}(login: $owner) { projectV2(number: $number) { id url items(first: 1) { totalCount }
    fields(first: 50) { nodes { __typename
      ... on ProjectV2Field { id name dataType }
      ... on ProjectV2SingleSelectField { id name dataType options { id name } }
      ... on ProjectV2IterationField { id name dataType } } } } } }`;
const M_CREATE_PROJECT = `mutation($owner: ID!, $title: String!, $repo: ID) {
  createProjectV2(input: {ownerId: $owner, title: $title, repositoryId: $repo}) { projectV2 { id number url } } }`;
const M_LINK_REPO = `mutation($project: ID!, $repo: ID!) {
  linkProjectV2ToRepository(input: {projectId: $project, repositoryId: $repo}) { repository { id } } }`;
const M_CREATE_FIELD = `mutation($project: ID!, $name: String!, $type: ProjectV2CustomFieldType!,
    $options: [ProjectV2SingleSelectFieldOptionInput!], $iter: ProjectV2IterationFieldConfigurationInput) {
  createProjectV2Field(input: {projectId: $project, name: $name, dataType: $type, singleSelectOptions: $options, iterationConfiguration: $iter}) {
    projectV2Field { ... on ProjectV2FieldCommon { id name } } } }`;
const M_UPDATE_FIELD = `mutation($field: ID!, $options: [ProjectV2SingleSelectFieldOptionInput!]) {
  updateProjectV2Field(input: {fieldId: $field, singleSelectOptions: $options}) { projectV2Field { ... on ProjectV2FieldCommon { id name } } } }`;

const STATUS_COLORS = { Todo: "BLUE", "In progress": "YELLOW", "In review": "PURPLE", Waiting: "ORANGE", Done: "GREEN" };
const PRIORITY = { P0: ["RED", "Urgent / blocking, or a deadline within 2 days"], P1: ["ORANGE", "This week"], P2: ["GRAY", "Whenever"] };

function labelsWanted(cfg) {
  const out = [];
  for (const [k, a] of Object.entries(cfg.areas)) out.push([`area:${k}`, a.label_color, a.description || a.option]);
  for (const [k, p] of Object.entries(cfg.projects || {})) out.push([`proj:${k}`, "c5def5", `Work for ${p.repo || k}`]);
  for (const [k, c] of Object.entries(cfg.courses || {})) out.push([`course:${k}`, "d8b9ff", typeof c === "string" ? c : c.name || k]);
  for (const [k, d] of Object.entries(cfg.types || {})) out.push([`type:${k}`, "ededed", String(d)]);
  return out;
}

/**
 * Creates whatever is missing: the private repo, hq.config.json, labels, the project and its fields.
 * `fresh` = settings for a new config ({areas, timezone, week_start}); ignored when the repo already has one.
 */
export async function setupBoard(token, login, where, fresh) {
  const log = [];
  const say = (s) => log.push(s);

  // 1. Repository
  let repo;
  try {
    repo = await gh(token, "GET", `/repos/${where.owner}/${where.repo}`);
  } catch (e) {
    if (e.status !== 404) throw e;
    if (where.owner.toLowerCase() !== login.toLowerCase())
      throw new Error(`${where.owner}/${where.repo} doesn't exist or you can't see it. Create it on GitHub first.`);
    repo = await gh(token, "POST", "/user/repos", { name: where.repo, private: true, has_wiki: false, description: "Tasks and sprints for HQ" });
    say(`Created the private repository ${repo.full_name}.`);
  }
  const at = { owner: repo.owner.login, repo: repo.name };
  if (!repo.private) say(`Note: ${repo.full_name} is public, so anyone can read your tasks. You can make it private in its Settings.`);

  // 2. hq.config.json (kept if it's there: hq CLI users already have one)
  let raw = await writeConfig(token, at, (cur) => {
    if (Object.keys(cur).length) return cur;
    const start = mondayOf(dateIn(fresh?.timezone || "UTC"));
    return {
      ...structuredClone(DEFAULTS),
      owner: at.owner,
      repo: at.repo,
      timezone: fresh?.timezone || "UTC",
      week_start: fresh?.week_start === 1 ? 1 : 0,
      areas: fresh?.areas || structuredClone(DEFAULTS.areas),
      sprint: { ...DEFAULTS.sprint, start },
    };
  }, "HQ: settings");
  let cfg = normalizeConfig(raw, at);
  say("Settings are in hq.config.json.");

  // 3. Labels
  const have = new Map((await gh(token, "GET", `/repos/${at.owner}/${at.repo}/labels?per_page=100`)).map((l) => [l.name, l]));
  let made = 0;
  for (const [name, color, description] of labelsWanted(cfg)) {
    if (have.has(name)) continue;
    await gh(token, "POST", `/repos/${at.owner}/${at.repo}/labels`, { name, color, description: description.slice(0, 100) });
    made++;
  }
  if (made) say(`Added ${made} label${made > 1 ? "s" : ""}.`);

  // 4. Project
  const kind = repo.owner.type === "Organization" ? "organization" : "user";
  const owner = (await gql(token, Q_OWNER_PROJECTS(kind), { owner: at.owner }))[kind];
  let number = Number.isInteger(cfg.project_number) ? cfg.project_number : null;
  let created = false;
  if (number && !owner.projectsV2.nodes.some((p) => p.number === number)) {
    say(`Project #${number} from hq.config.json wasn't found, so a new one is made.`);
    number = null;
  }
  if (!number) {
    const same = owner.projectsV2.nodes.find((p) => p.title === cfg.project_title);
    if (same) {
      number = same.number;
      say(`Using your existing project "${same.title}" (#${number}).`);
    } else {
      const p = (await gql(token, M_CREATE_PROJECT, { owner: owner.id, title: cfg.project_title, repo: repo.node_id })).createProjectV2.projectV2;
      number = p.number;
      created = true;
      say(`Created the project "${cfg.project_title}" (#${number}).`);
    }
    raw = await writeConfig(token, at, (cur) => ({ ...cur, project_number: number }), "HQ: link the project");
    cfg = normalizeConfig(raw, at);
  }
  const proj = (await gql(token, Q_FIELDS(kind), { owner: at.owner, number }))[kind].projectV2;
  try {
    await gql(token, M_LINK_REPO, { project: proj.id, repo: repo.node_id });
  } catch {
    // already linked
  }

  // 5. Fields
  const fields = Object.fromEntries(proj.fields.nodes.filter(Boolean).map((f) => [f.name, f]));
  const st = fields.Status;
  const stNames = (st?.options || []).map((o) => o.name);
  if (st && stNames.join("|") !== cfg.statuses.join("|")) {
    if (created || proj.items.totalCount === 0) {
      await gql(token, M_UPDATE_FIELD, { field: st.id, options: cfg.statuses.map((n) => ({ name: n, color: STATUS_COLORS[n] || "GRAY", description: "" })) });
      say(`Status columns: ${cfg.statuses.join(", ")}.`);
    } else {
      const missing = cfg.statuses.filter((n) => !stNames.includes(n));
      if (missing.length) say(`Your board's Status field lacks ${missing.join(", ")}. Add ${missing.length > 1 ? "them" : "it"} in the project's settings on GitHub.`);
    }
  }
  const wanted = [
    ["Area", "SINGLE_SELECT", Object.values(cfg.areas).map((a) => ({ name: a.option, color: a.color, description: a.description || "" }))],
    ["Priority", "SINGLE_SELECT", cfg.priorities.map((p) => ({ name: p, color: PRIORITY[p]?.[0] || "GRAY", description: PRIORITY[p]?.[1] || "" }))],
    ["Start", "DATE"], ["Due", "DATE"], ["Estimate", "NUMBER"], ["Spent", "NUMBER"],
  ];
  for (const [name, type, options] of wanted) {
    if (fields[name]) continue;
    await gql(token, M_CREATE_FIELD, { project: proj.id, name, type, options: options || null, iter: null });
    say(`Added the ${name} field.`);
  }
  const area = fields.Area;
  if (area) {
    const missing = Object.values(cfg.areas).map((a) => a.option).filter((n) => !area.options.some((o) => o.name === n));
    if (missing.length) say(`Your board's Area field lacks ${missing.join(", ")}. Add ${missing.length > 1 ? "them" : "it"} in the project's settings on GitHub.`);
  }
  const sc = cfg.sprint;
  if (!fields[sc.field]) {
    const start = /^\d{4}-\d{2}-\d{2}$/.test(sc.start || "") ? sc.start : mondayOf(dateIn(cfg.timezone));
    const len = Math.min(Math.max(Number(sc.length_days) || 7, 1), 28);
    const count = Math.min(Math.max(Number(sc.count) || 52, 1), 100);
    const iterations = Array.from({ length: count }, (_, k) => {
      const s = plusDays(start, len * k);
      return { startDate: s, duration: len, title: sprintTitle(s) };
    });
    await gql(token, M_CREATE_FIELD, { project: proj.id, name: sc.field, type: "ITERATION", options: null, iter: { startDate: start, duration: len, iterations } });
    say(`Added ${count} ${len}-day sprints starting ${start}.`);
  }
  forgetConfig(token);
  if (log.length <= 1) say("Everything was already in place.");
  return { log, url: proj.url };
}

export { GitHubError };

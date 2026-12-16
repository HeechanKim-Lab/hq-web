// Unit tests for lib/config.js: defaults, checking a hq.config.json, area colours, setup form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeConfig, repoFor, areaCss, sprintTitle, areasFromForm, DEFAULTS } from "../lib/config.js";
import { quickTokens, validateDraft, normalizeItem } from "../lib/core.js";

test("a new config gets complete defaults", () => {
  const c = normalizeConfig({ areas: DEFAULTS.areas }, { owner: "ada", repo: "hq" });
  assert.deepEqual(Object.keys(c.areas), ["work", "study", "life"]);
  assert.equal(c.owner, "ada");
  assert.equal(c.default_priority, "P2");
  assert.equal(c.status_roles.done, "Done");
  assert.equal(c.week_start, 0);
  assert.deepEqual(c.apple_calendars, []);
  assert.equal(c.sprint.field, "Sprint");
  assert.equal(c.calendar.file_prefix, "hq");
  assert.ok(!Object.isFrozen(c.areas), "a copy, not the frozen defaults");
});

test("an hq CLI config (extra keys, its own areas) is read as it is", () => {
  const raw = {
    owner: "someone", repo: "hq", project_title: "HQ", project_number: 3, timezone: "Asia/Seoul",
    areas: {
      wet: { option: "Wet lab", color: "GREEN", emoji: "🧪", label_color: "2da44e", description: "Bench work" },
      dry: { option: "Dry lab", color: "BLUE", emoji: "💻", label_color: "0969da", description: "Analysis" },
    },
    statuses: ["Todo", "In progress", "In review", "Done"],
    status_roles: { todo: "Todo", doing: "In progress", waiting: "In review", done: "Done" },
    priorities: ["P0", "P1", "P2"], default_priority: "P2", default_estimate_h: 1,
    projects: { wetlab: { repo: "x", area: "wet" } }, courses: { swe: "Software Engineering" }, types: { exam: "Exam" },
    sprint: { field: "Sprint", start: "2026-10-26", length_days: 7, count: 40 },
    classes: [], calendar: { name: "HQ · tasks", file_prefix: "hq", gist_id: "abc", show_done_days: 14 },
    wip_limits: { "In progress": 3, "In review": 2 },
  };
  const c = normalizeConfig(raw, { owner: "someone", repo: "hq" });
  assert.equal(c.project_number, 3);
  assert.equal(c.areas.wet.emoji, "🧪");
  assert.equal(c.calendar.gist_id, "abc");
  assert.equal(c.default_estimate_h, 1, "unknown keys are kept");
  assert.equal(c.sprint.count, 40);
});

test("config errors say which key is wrong", () => {
  const base = { areas: DEFAULTS.areas };
  assert.throws(() => normalizeConfig([]), /JSON object/);
  assert.throws(() => normalizeConfig({ areas: {} }), /at least one area/);
  assert.throws(() => normalizeConfig({ areas: { "Bad Key": { option: "x" } } }), /lower-case/);
  assert.throws(() => normalizeConfig({ areas: { a: {} } }), /option/);
  assert.throws(() => normalizeConfig({ ...base, timezone: "Mars/Olympus" }), /time zone/);
  assert.throws(() => normalizeConfig({ ...base, status_roles: { todo: "Todo", doing: "Nope", done: "Done" } }), /status_roles.doing/);
  const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`a${i}`, { option: `A${i}` }]));
  assert.throws(() => normalizeConfig({ areas: many }), /at most 8/);
  // bad colours fall back to grey, a missing "waiting" role is fine
  const c = normalizeConfig({ ...base, areas: { x: { option: "X", color: "TEAL" } }, status_roles: { todo: "Todo", doing: "In progress", done: "Done", waiting: "Gone" } });
  assert.equal(c.areas.x.color, "GRAY");
  assert.equal(c.status_roles.waiting, undefined);
});

test("which repo holds a user's board", () => {
  assert.deepEqual(repoFor("Ada", {}), { owner: "Ada", repo: "hq" });
  assert.deepEqual(repoFor("Ada", { HQ_REPO_NAME: "tasks" }), { owner: "Ada", repo: "tasks" });
  assert.deepEqual(repoFor("Ada", { HQ_REPO: "lab-org/board" }), { owner: "lab-org", repo: "board" });
  assert.throws(() => repoFor("Ada", { HQ_REPO: "no-slash" }), /owner\/name/);
  assert.throws(() => repoFor("Ada", { HQ_REPO_NAME: "../etc" }), /valid repository/);
});

test("area colours become CSS classes; odd keys are left out", () => {
  const css = areaCss({ work: { color: "BLUE" }, life: { color: "TEAL" }, "x}body{": { color: "RED" } });
  assert.match(css, /\.a-work\.a-work\{--c:var\(--c-blue\)/);
  assert.match(css, /\.a-life\.a-life\{--c:var\(--c-gray\)/);
  assert.doesNotMatch(css, /body/);
});

test("setup form → areas with safe keys", () => {
  const a = areasFromForm([
    { name: "Deep Work", color: "BLUE" }, { name: "", color: "RED" }, { name: "공부", color: "PURPLE" },
    { name: "Café", color: "PINK", description: "coffee" }, { name: "deep work!", color: "GREEN" }, { name: "9 to 5", color: "BOGUS" },
  ]);
  assert.deepEqual(Object.keys(a), ["deep-work", "area3", "cafe", "area5", "area6"]);
  assert.equal(a.area3.option, "공부");
  assert.equal(a.cafe.description, "coffee");
  assert.equal(a.area6.color, "GRAY");
  assert.equal(a["deep-work"].label_color, "0969da");
  assert.throws(() => areasFromForm([{ name: " " }]), /at least one/);
});

test("sprint titles match the hq CLI's", () => {
  assert.equal(sprintTitle("2026-12-14"), "W51 · Dec 14");
  assert.equal(sprintTitle("2027-01-04"), "W01 · Jan 4");
});

test("custom areas work in shortcuts, validation and items, and object keys can't sneak in", () => {
  const cfg = normalizeConfig({ areas: DEFAULTS.areas });
  const q = quickTokens("gym 6pm #life p1", cfg);
  assert.equal(q.area, "life");
  assert.equal(q.strip("gym 6pm #life p1"), "gym 6pm");
  assert.equal(quickTokens("#constructor x", cfg).area, "");
  assert.equal(quickTokens("x #hashtag", cfg).strip("x #hashtag"), "x #hashtag", "unknown tags stay in the title");
  assert.throws(() => validateDraft({ title: "x", area: "constructor" }, cfg), /Area/);
  assert.throws(() => validateDraft({ title: "x", area: "__proto__" }, cfg), /Area/);
  assert.equal(validateDraft({ title: "x", area: "work", type: "toString" }, cfg).type, "");
  const it = normalizeItem({ id: "I", content: { __typename: "Issue", id: "X", number: 1, title: "t", labels: { nodes: [{ name: "area:constructor" }] } }, fieldValues: { nodes: [] } }, cfg);
  assert.equal(it.area, null);
});

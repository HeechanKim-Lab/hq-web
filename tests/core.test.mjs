// Unit tests for lib/core.js.  Run:  npm test   (node --test, no extra packages)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  plusDays, mondayOf, normDate, normTime, timeFromText, koreanTime, dayWord, finalizeDrafts,
  getMeta, setMeta, normalizeItem, sprintFor, boardColumns, sprintView, parseHours, validateDraft, monthGrid,
} from "../lib/core.js";

const CFG = {
  areas: { wet: { option: "Wet lab" }, dry: { option: "Dry lab" }, study: { option: "Study" } },
  types: { experiment: "", analysis: "", reading: "", exam: "" },
  projects: { wetlab: {}, microbiome: {} },
  courses: { swe: {}, algorithm: {} },
  statuses: ["Todo", "In progress", "In review", "Done"],
  status_roles: { todo: "Todo", doing: "In progress", waiting: "In review", done: "Done" },
  priorities: ["P0", "P1", "P2"],
  default_priority: "P2",
  sprint: { field: "Sprint" },
};

test("dates", () => {
  assert.equal(plusDays("2026-12-31", 1), "2027-01-01");
  assert.equal(plusDays("2027-03-01", -1), "2027-02-28");
  assert.equal(mondayOf("2026-12-16"), "2026-12-14"); // Wed → Mon
  assert.equal(mondayOf("2026-12-20"), "2026-12-14"); // Sun → Mon before
  assert.equal(normDate("2026-12-17T01:00"), "2026-12-17");
  assert.equal(normDate("2026-12-7"), "2026-12-07");
  assert.equal(normDate("2027-02-30"), "");
  assert.equal(normDate("2026-13-01"), "");
  assert.equal(normDate(""), "");
  assert.equal(normDate(null), "");
});

test("times", () => {
  assert.equal(normTime("1:00 AM"), "01:00");
  assert.equal(normTime("12:30am"), "00:30");
  assert.equal(normTime("12:05 PM"), "12:05");
  assert.equal(normTime("2:15 p.m."), "14:15");
  assert.equal(normTime("13:30"), "13:30");
  assert.equal(normTime("2026-12-17T01:00"), "01:00");
  assert.equal(normTime("25:00"), "");
  assert.equal(normTime("13:00 pm"), "");
  assert.equal(timeFromText("due tonight 1:00AM"), "01:00");
  assert.equal(timeFromText("read it 2pm tomorrow"), "14:00");
  assert.equal(timeFromText("meeting 2:30pm"), "14:30"); // not 02:30
  assert.equal(timeFromText("no time here"), "");
  assert.equal(koreanTime("새벽 2시까지"), "02:00");
  assert.equal(koreanTime("오후 3시 반"), "15:30");
  assert.equal(koreanTime("밤 11시"), "23:00");
  assert.equal(koreanTime("오전 12시"), "00:00");
  assert.equal(koreanTime("10시 15분"), "10:15");
});

test("day words", () => {
  const t = "2026-12-16";
  assert.equal(dayWord("do it tomorrow", t), "2026-12-17");
  assert.equal(dayWord("내일 오후", t), "2026-12-17");
  assert.equal(dayWord("모레까지", t), "2026-12-18");
  assert.equal(dayWord("day after tomorrow", t), "2026-12-18");
  assert.equal(dayWord("오늘 중으로", t), t);
  assert.equal(dayWord("tonight", t), "");
});

test("finalizeDrafts: the 'tonight 1:00AM' case Gemini missed", () => {
  const ctx = { text: "SWE exam preparation due tonight 1:00AM from now on.", cfg: CFG, today: "2026-12-16", now: "23:16" };
  const [d] = finalizeDrafts([{ title: "Prepare for SWE exam", area: "study", type: "reading", course: "swe", due: "", time: "", priority: "P0" }], ctx);
  assert.equal(d.due, "2026-12-17");
  assert.equal(d.time, "01:00");
  assert.equal(d.course, "swe");
  assert.equal(d.priority, "P0");
});

test("finalizeDrafts: cleans unknown keys, bad values, non-HQ items", () => {
  const ctx = { text: "two things", cfg: CFG, today: "2026-12-16", now: "10:00" };
  const out = finalizeDrafts([
    { title: "  Buy milk ", area: "errands", priority: "P9" },
    { title: "qPCR", area: "wet", type: "nonsense", proj: "wetlab", course: "x", due: "2026-02-30", time: "9:00", duration_min: 99999 },
    { title: "", area: "dry" },
    null,
  ], ctx);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].title, out[0].area, out[0].priority], ["Buy milk", "none", "P2"]);
  assert.equal(out[1].type, "");
  assert.equal(out[1].proj, "wetlab");
  assert.equal(out[1].course, "");
  assert.equal(out[1].time, "09:00");
  assert.equal(out[1].due, "2026-12-17"); // invalid date dropped; 09:00 has passed at 10:00 → tomorrow
});

test("finalizeDrafts: time already passed goes to tomorrow; multi-task doesn't read the raw text", () => {
  const ctx = { text: "a 3pm, b tomorrow", cfg: CFG, today: "2026-12-16", now: "16:00" };
  const out = finalizeDrafts([{ title: "a", area: "study", time: "15:00" }, { title: "b", area: "study" }], ctx);
  assert.equal(out[0].due, "2026-12-17");
  assert.equal(out[1].due, ""); // no fallback guessing across several tasks
});

test("meta matches hq.py byte for byte", () => {
  assert.equal(setMeta("", { time: "14:00", duration_min: 90 }), '<!-- hq: {"time": "14:00", "duration_min": 90} -->');
  assert.equal(setMeta("Notes", { time: "14:00" }), 'Notes\n\n<!-- hq: {"time": "14:00"} -->');
  const b = setMeta("Notes", { time: "14:00", location: "실험실 3층" });
  assert.match(b, /실험실 3층/); // ensure_ascii=False
  assert.deepEqual(getMeta(b), { time: "14:00", location: "실험실 3층" });
  assert.equal(setMeta(b, {}), "Notes");
  assert.equal(setMeta(setMeta(b, { time: "15:00" }), { time: "15:00" }).match(/<!-- hq:/g).length, 1);
  assert.deepEqual(getMeta("<!-- hq: not json -->"), {});
  assert.deepEqual(getMeta("<!-- hq: [1,2] -->"), {});
  assert.deepEqual(getMeta(null), {});
});

const node = (over = {}) => ({
  id: "PVTI_1", isArchived: false,
  content: { __typename: "Issue", id: "I_1", number: 9, title: "Watch SVD video", url: "u", state: "OPEN", body: "", closedAt: null,
    labels: { nodes: [{ name: "area:study" }] } },
  fieldValues: { nodes: [
    { __typename: "ProjectV2ItemFieldSingleSelectValue", name: "Todo", field: { name: "Status" } },
    { __typename: "ProjectV2ItemFieldNumberValue", number: 1, field: { name: "Estimate" } },
    { __typename: "ProjectV2ItemFieldDateValue", date: "2026-12-18", field: { name: "Due" } },
    { __typename: "ProjectV2ItemFieldIterationValue", iterationId: "it1", title: "W51", startDate: "2026-12-14", duration: 7, field: { name: "Sprint" } },
    {},
  ] },
  ...over,
});

test("normalizeItem", () => {
  const it = normalizeItem(node(), CFG);
  assert.equal(it.area, "study"); // from label when the Area field is empty
  assert.equal(it.status, "Todo");
  assert.equal(it.estimate, 1);
  assert.equal(it.due, "2026-12-18");
  assert.equal(it.sprint.id, "it1");
  assert.equal(it.done, false);
  assert.equal(normalizeItem(node({ content: null }), CFG), null, "deleted issue placeholder is skipped");
  assert.equal(normalizeItem(node({ isArchived: true }), CFG), null);
  const closed = normalizeItem(node({ content: { ...node().content, state: "CLOSED" } }), CFG);
  assert.equal(closed.done, true);
  const draft = normalizeItem(node({ content: { __typename: "DraftIssue", id: "D", title: "draft", body: "" } }), CFG);
  assert.equal(draft.number, null);
  assert.equal(draft.issueId, null);
});

const ITS = [
  { id: "w50", title: "W50", startDate: "2026-12-07", duration: 7 },
  { id: "w51", title: "W51", startDate: "2026-12-14", duration: 7 },
  { id: "w52", title: "W52", startDate: "2026-12-21", duration: 7 },
];
const T = (o) => ({ id: o.id, title: o.id, area: "study", done: false, status: "Todo", priority: "P2", due: null, estimate: null, sprint: null, ...o });

test("sprintFor", () => {
  assert.equal(sprintFor(ITS, "2026-12-14").id, "w51");
  assert.equal(sprintFor(ITS, "2026-12-20").id, "w51");
  assert.equal(sprintFor(ITS, "2026-12-21").id, "w52");
  assert.equal(sprintFor(ITS, "2027-03-01"), null);
  assert.equal(sprintFor(ITS, null), null);
});

test("sprintView", () => {
  const items = [
    T({ id: "a", sprint: ITS[1], estimate: 3, due: "2026-12-18" }),
    T({ id: "b", sprint: ITS[1], estimate: 2, done: true, status: "Done", area: "dry" }),
    T({ id: "c", sprint: ITS[1] }), // no estimate
    T({ id: "d", sprint: ITS[0] }), // leftover from last week
    T({ id: "e" }), // backlog
    T({ id: "f", sprint: ITS[2] }), // next week: not a candidate
    T({ id: "g", sprint: ITS[0], done: true, estimate: 4 }),
    T({ id: "h", sprint: ITS[1], area: null }), // no area: ignored
  ];
  const v = sprintView(items, ITS, { today: "2026-12-16", areas: CFG.areas });
  assert.equal(v.sprint.id, "w51");
  assert.equal(v.isCurrent, true);
  assert.equal(v.end, "2026-12-20");
  assert.deepEqual(v.inSprint.map((i) => i.id).sort(), ["a", "b", "c"]);
  assert.equal(v.planned, 5);
  assert.equal(v.finished, 2);
  assert.equal(v.prevFinished, 4);
  assert.equal(v.missingEstimate, 1);
  assert.deepEqual(v.candidates.map((i) => i.id).sort(), ["d", "e"]);
  assert.deepEqual(v.byArea.find((x) => x.area === "dry"), { area: "dry", count: 1, planned: 2, done: 2 });
  assert.equal(sprintView(items, ITS, { sprintId: "w52", today: "2026-12-16", areas: CFG.areas }).isCurrent, false);
  assert.equal(sprintView(items, [], { today: "2026-12-16", areas: CFG.areas }).sprint, null);
});

test("boardColumns", () => {
  const items = [
    T({ id: "a", due: "2026-12-20" }),
    T({ id: "b", due: "2026-12-17", priority: "P0" }),
    T({ id: "c", status: null }),
    T({ id: "d", done: true, status: "Done", closedAt: "2026-12-15T00:00:00Z" }),
    T({ id: "e", done: true, status: "Done", closedAt: "2026-11-01T00:00:00Z" }), // too old
    T({ id: "f", status: "In progress", area: "wet" }),
  ];
  const cols = boardColumns(items, { statuses: CFG.statuses, doneStatus: "Done", todoStatus: "Todo", today: "2026-12-16" });
  assert.deepEqual(cols[0].items.map((i) => i.id), ["b", "a", "c"]);
  assert.deepEqual(cols[3].items.map((i) => i.id), ["d"]);
  const wet = boardColumns(items, { statuses: CFG.statuses, doneStatus: "Done", todoStatus: "Todo", today: "2026-12-16", area: "wet" });
  assert.deepEqual(wet.flatMap((c) => c.items.map((i) => i.id)), ["f"]);
});

test("validation", () => {
  assert.equal(parseHours(""), null);
  assert.equal(parseHours("1.3"), 1.25);
  assert.throws(() => parseHours("-1"));
  assert.throws(() => parseHours("abc"));
  assert.throws(() => parseHours("1000"));
  const ok = validateDraft({ title: " qPCR ", area: "wet", due: "2026-12-18", time: "14:00", priority: "P1", proj: "wetlab", course: "nope" }, CFG);
  assert.deepEqual([ok.title, ok.proj, ok.course], ["qPCR", "wetlab", ""]);
  assert.throws(() => validateDraft({ title: "", area: "wet" }, CFG), /title/);
  assert.throws(() => validateDraft({ title: "x", area: "other" }, CFG), /Area/);
  assert.throws(() => validateDraft({ title: "x", area: "wet", due: "2026-02-31" }, CFG), /date/);
  assert.throws(() => validateDraft({ title: "x", area: "wet", time: "9am" }, CFG), /time/);
  assert.throws(() => validateDraft({ title: "x", area: "wet", priority: "P5" }, CFG), /Priority/);
});

test("monthGrid", () => {
  const g = monthGrid("2026-12"); // Sunday first: Dec 1 2026 is a Tuesday → two blanks
  assert.equal(g.cells.length % 7, 0);
  assert.deepEqual(g.cells.slice(0, 3), [null, null, "2026-12-01"]);
  assert.equal(g.cells.indexOf("2026-12-17") % 7, 4); // Thursday column
  const m = monthGrid("2026-12", 1); // Monday first
  assert.deepEqual(m.cells.slice(0, 2), [null, "2026-12-01"]);
  assert.equal(monthGrid("2026-11").cells[0], "2026-11-01"); // Nov 1 2026 is a Sunday: no blanks
  assert.equal(g.prev, "2026-11");
  assert.equal(g.next, "2027-01");
  assert.equal(monthGrid("2026-13"), null);
  assert.equal(monthGrid("garbage"), null);
});

test("dueLabel", async () => {
  const { dueLabel } = await import("../lib/core.js");
  const t = "2026-12-16"; // Wednesday
  assert.deepEqual(dueLabel("2026-12-16", t), { text: "Today", tone: "soon" });
  assert.deepEqual(dueLabel("2026-12-17", t), { text: "Tomorrow", tone: "soon" });
  assert.deepEqual(dueLabel("2026-12-15", t), { text: "Yesterday", tone: "overdue" });
  assert.deepEqual(dueLabel("2026-12-11", t), { text: "5 days late", tone: "overdue" });
  assert.deepEqual(dueLabel("2026-12-19", t), { text: "Sat", tone: "" });
  assert.deepEqual(dueLabel("2027-01-04", t), { text: "Jan 4", tone: "" });
  assert.deepEqual(dueLabel("2026-12-11", t, true), { text: "Dec 11", tone: "" });
  assert.deepEqual(dueLabel(null, t), { text: "", tone: "" });
});

test("isoWeek", async () => {
  const { isoWeek } = await import("../lib/core.js");
  assert.equal(isoWeek("2026-12-16"), 51);
  assert.equal(isoWeek("2026-10-26"), 44); // config's sprint start "W44 · Oct 26"
  assert.equal(isoWeek("2027-01-01"), 53); // Fri Jan 1 2027 belongs to 2026-W53
  assert.equal(isoWeek("2027-01-04"), 1);
});

test("quick tokens override Gemini (single task)", async () => {
  const { quickTokens, finalizeDrafts } = await import("../lib/core.js");
  const q = quickTokens("read RUBY paper #study p1 friday", CFG);
  assert.equal(q.priority, "P1");
  assert.equal(q.area, "study");
  assert.equal(q.strip("Read RUBY paper #study p1"), "Read RUBY paper");
  assert.deepEqual([quickTokens("map p53 pathway", CFG).priority, quickTokens("#other thing", CFG).area], ["", ""]); // p53 isn't a priority
  const [d] = finalizeDrafts([{ title: "qPCR plate p0", area: "study", priority: "P2" }],
    { text: "qPCR plate p0 #wet", cfg: CFG, today: "2026-12-16", now: "10:00" });
  assert.deepEqual([d.title, d.area, d.priority], ["qPCR plate", "wet", "P0"]);
});

test("timer and time log", async () => {
  const { stopTimer, logTime, spentFromLog, MAX_SESSION_H } = await import("../lib/core.js");
  const start = Date.parse("2026-12-17T00:30:00Z"); // 09:30 in Seoul
  let r = stopTimer({ time: "14:00", timer: new Date(start).toISOString() }, start + 90 * 60e3, "Asia/Seoul");
  assert.equal(r.hours, 1.5);
  assert.deepEqual(r.meta, { time: "14:00", log: { "2026-12-17": 1.5 }, work: [["2026-12-17T00:30:00Z", "2026-12-17T02:00:00Z"]] });
  r = stopTimer({ ...r.meta, timer: new Date(start).toISOString() }, start + 30 * 60e3, "Asia/Seoul");
  assert.deepEqual(r.meta.log, { "2026-12-17": 2 });
  const late = Date.parse("2026-12-16T16:00:00Z"); // 01:00 on the 17th in Seoul → logged on the 17th
  assert.deepEqual(stopTimer({ timer: new Date(late).toISOString() }, late + 3600e3, "Asia/Seoul").meta.log, { "2026-12-17": 1 });
  const forgot = stopTimer({ timer: new Date(start).toISOString() }, start + 30 * 3600e3, "Asia/Seoul");
  assert.equal(forgot.hours, MAX_SESSION_H); assert.equal(forgot.capped, true);
  assert.deepEqual(stopTimer({}, start, "Asia/Seoul"), { meta: {}, hours: 0, capped: false });
  let m = logTime({}, "2026-12-17", 1.25);
  m = logTime(m, "2026-12-16", 0.5);
  assert.equal(spentFromLog(m.log), 1.75);
  m = logTime(m, "2026-12-16", -0.5);
  assert.deepEqual(m, { log: { "2026-12-17": 1.25 } });
  assert.deepEqual(logTime(m, "2026-12-17", -5), {});
});

test("burnup", async () => {
  const { burnup } = await import("../lib/core.js");
  const sp = { id: "w51", startDate: "2026-12-14", duration: 7 };
  const items = [
    T({ id: "a", sprint: sp, estimate: 3, done: true, closedAt: "2026-12-15T03:00:00Z", meta: { log: { "2026-12-14": 1, "2026-12-15": 2.5 } } }),
    T({ id: "b", sprint: sp, estimate: 2, done: true, closedAt: "2026-12-16T16:30:00Z", meta: {} }), // 01:30 on the 17th in Seoul
    T({ id: "c", sprint: sp, estimate: 4, meta: { log: { "2026-12-16": 1, "2026-12-01": 9 } } }),     // log outside the sprint ignored
    T({ id: "d", sprint: ITS[0], estimate: 8, done: true, closedAt: "2026-12-15T00:00:00Z" }),         // other sprint
  ];
  const b = burnup(items, sp, "2026-12-17", "Asia/Seoul");
  assert.equal(b.scope, 9);
  assert.deepEqual(b.points.map((p) => p.done), [0, 3, 3, 5, null, null, null]);
  assert.deepEqual(b.points.map((p) => p.spent), [1, 3.5, 4.5, 4.5, null, null, null]);
});

test("wip", async () => {
  const { wip } = await import("../lib/core.js");
  assert.deepEqual(wip(2, 3), { count: 2, limit: 3, over: false, full: false });
  assert.deepEqual(wip(3, 3), { count: 3, limit: 3, over: false, full: true });
  assert.deepEqual(wip(4, 3), { count: 4, limit: 3, over: true, full: false });
  assert.deepEqual(wip(9, undefined), { count: 9, limit: null, over: false, full: false });
});

test("today planner", async () => {
  const { todayPlan, layoutBlocks, blockMinutes, hm, minutes } = await import("../lib/core.js");
  const sp = ITS[1];
  const items = [
    T({ id: "late", due: "2026-12-15" }),
    T({ id: "nine", due: "2026-12-17", meta: { time: "09:00", duration_min: 90 } }),
    T({ id: "ten", due: "2026-12-17", estimate: 2, meta: { time: "10:00" } }),
    T({ id: "today", due: "2026-12-17" }),
    T({ id: "doing", status: "In progress" }),
    T({ id: "sprint", sprint: sp, due: "2026-12-19" }),
    T({ id: "later", due: "2026-12-30" }),
    T({ id: "done", due: "2026-12-16", done: true }),
  ];
  const p = todayPlan(items, "2026-12-17", sp.id);
  assert.deepEqual(p.scheduled.map((s) => [s.id, hm(s.startMin), hm(s.endMin)]), [["nine", "09:00", "10:30"], ["ten", "10:00", "12:00"]]);
  assert.deepEqual(p.queue.map((i) => i.id), ["late", "today", "doing", "sprint"]);
  const lay = layoutBlocks(p.scheduled);
  assert.deepEqual(lay.map((b) => [b.id, b.col, b.cols]), [["nine", 0, 2], ["ten", 1, 2]]);
  const solo = layoutBlocks([{ id: "x", startMin: 600, endMin: 660 }, { id: "y", startMin: 660, endMin: 720 }]);
  assert.deepEqual(solo.map((b) => b.cols), [1, 1]);
  assert.equal(blockMinutes(T({ estimate: 0.3 })), 15);
  assert.equal(blockMinutes(T({})), 60);
  // the Estimate wins over an older stored length, so Today and Sprint agree
  assert.equal(blockMinutes(T({ estimate: 1, meta: { duration_min: 120 } })), 60);
  assert.equal(blockMinutes(T({ estimate: 12, meta: { duration_min: 120 } })), 120);
  assert.equal(blockMinutes(T({ meta: { duration_min: 45 } })), 45);
  assert.equal(minutes("13:45"), 825);
  assert.equal(hm(1440), "24:00");
});

test("wip per area", async () => {
  const { wipByArea } = await import("../lib/core.js");
  const items = [T({ area: "wet" }), T({ area: "wet" }), T({ area: "wet" }), T({ area: "wet" }), T({ area: "dry" })];
  assert.deepEqual(wipByArea(items, 3, CFG.areas).map((w) => [w.area, w.count, w.limit, w.over, w.full]),
    [["wet", 4, 3, true, false], ["dry", 1, 3, false, false], ["study", 0, 3, false, false]]);
  assert.deepEqual(wipByArea(items, { wet: 5, study: 1 }, CFG.areas).map((w) => [w.area, w.limit]), [["wet", 5], ["study", 1]]);
  assert.deepEqual(wipByArea(items, undefined, CFG.areas), []);
});

test("wipView: number = whole column, object = per area", async () => {
  const { wipView } = await import("../lib/core.js");
  const items = [T({ area: "wet" }), T({ area: "wet" }), T({ area: "dry" }), T({ area: "dry" })];
  const t = wipView(items, 3, CFG.areas);
  assert.deepEqual([t.mode, t.count, t.limit, t.over], ["total", 4, 3, true]);
  assert.deepEqual(t.mix, [{ area: "wet", count: 2 }, { area: "dry", count: 2 }]);
  const a = wipView(items, { wet: 2, dry: 1 }, CFG.areas);
  assert.equal(a.mode, "area");
  assert.deepEqual(a.areas.map((w) => [w.area, w.count, w.limit, w.over]), [["wet", 2, 2, false], ["dry", 2, 1, true]]);
  assert.equal(wipView(items, undefined, CFG.areas), null);
});

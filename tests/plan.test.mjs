// Unit tests for sprint/Today suggestions, estimate accuracy and task-box changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateAccuracy, suggestSprint, suggestToday, parseCommands, finalizeChanges, statusFromWord, dueWord } from "../lib/core.js";

const cfg = {
  statuses: ["Todo", "In progress", "In review", "Done"],
  status_roles: { todo: "Todo", doing: "In progress", waiting: "In review", done: "Done" },
  priorities: ["P0", "P1", "P2"],
  areas: { work: { option: "Work" }, life: { option: "Life" } },
};
const T = (o) => ({ id: `I${o.number}`, title: `Task ${o.number}`, area: "work", status: "Todo", priority: "P2", due: null, done: false, estimate: null, spent: null, sprint: null, meta: {}, ...o });
const TODAY = "2026-12-18"; // a Friday

test("estimate accuracy uses finished tasks that have both numbers", () => {
  assert.equal(estimateAccuracy([T({ number: 1 })]), null);
  const a = estimateAccuracy([T({ number: 1, done: true, estimate: 3, spent: 2.4 }), T({ number: 2, done: true, estimate: 1.5, spent: 1.5 }),
    T({ number: 3, done: true, estimate: 2 }), T({ number: 4, estimate: 2, spent: 5 })]);
  assert.equal(a.n, 2);
  assert.equal(a.estimate, 4.5);
  assert.equal(a.spent, 3.9);
  assert.ok(Math.abs(a.ratio - 3.9 / 4.5) < 1e-9);
});

test("sprint suggestions: urgent first and always, the rest by priority until the week is full", () => {
  const view = {
    planned: 6, end: "2026-12-20",
    candidates: [
      T({ number: 1, priority: "P2", estimate: 2 }),
      T({ number: 2, priority: "P1", estimate: 3 }),
      T({ number: 3, due: "2026-12-10", estimate: 4 }),            // overdue
      T({ number: 4, due: "2026-12-19", estimate: 1 }),            // due this sprint
      T({ number: 5, priority: "P0" }),                            // no estimate: counted as 1 h
      T({ number: 6, priority: "P1", estimate: 1, sprint: { id: "w0", title: "W50 · Dec 7" } }),
    ],
  };
  const s = suggestSprint(view, { capacity: 10, today: TODAY });
  assert.equal(s.room, 4);
  const n = s.picks.map((p) => p.item.number);
  assert.deepEqual(n.slice(0, 3).sort(), [3, 4, 5]);           // the musts
  assert.ok(n.indexOf(3) < n.indexOf(1) || !n.includes(1));
  const p3 = s.picks.find((p) => p.item.number === 3);
  assert.deepEqual(p3.reasons, ["overdue"]);
  assert.equal(s.picks.find((p) => p.item.number === 5).guessed, true);
  assert.ok(s.picks.find((p) => p.item.number === 4).reasons.includes("due Sat"));
  // 4 h of room: musts (4 + 1 + 1 = 6) already overflow, so no optional task is added, and the overflow is marked
  assert.ok(!n.includes(1) && !n.includes(2));
  assert.ok(s.picks.some((p) => p.over));
  // with lots of room, P1 leftovers come before P2
  const big = suggestSprint(view, { capacity: 30, today: TODAY }).picks.map((p) => p.item.number);
  assert.ok(big.indexOf(6) < big.indexOf(1) && big.indexOf(2) < big.indexOf(1), big.join());
  assert.match(suggestSprint({ planned: 0, end: "2026-12-20", candidates: [T({ number: 9, estimate: 1 })] }, { capacity: 5, today: TODAY }).picks[0].reasons[0], /fits the 5 h left/);
});

test("Today suggestions fill free gaps from now on, most urgent first", () => {
  const queue = [
    T({ number: 1, estimate: 1 }),                       // this sprint
    T({ number: 2, due: TODAY, estimate: 2 }),           // due today
    T({ number: 3, due: "2026-12-15", estimate: 0.5 }),  // overdue
    T({ number: 4, estimate: 12 }),                      // multi-day estimate: a 1 h block
    T({ number: 5, done: true, estimate: 1 }),
  ];
  const busy = [{ startMin: 14 * 60, endMin: 15 * 60 }, { startMin: 9 * 60, endMin: 10 * 60 }];
  const s = suggestToday(queue, busy, { nowMin: 13 * 60 + 2, today: TODAY });
  const at = Object.fromEntries(s.map((x) => [x.item.number, [x.startMin, x.lenMin, x.reason]]));
  assert.deepEqual(at[3], [13 * 60 + 15, 30, "overdue"]);
  assert.deepEqual(at[2], [15 * 60, 120, "due today"]);        // 13:45 + 2 h would hit 14:00
  assert.deepEqual(at[1], [17 * 60, 60, "this sprint"]);   // 13:45 and 15:00 are taken
  assert.deepEqual(at[4], [18 * 60, 60, "this sprint"]);   // a 12 h estimate gets a 1 h block
  assert.ok(!(5 in at));
  for (const x of s) for (const b of busy) assert.ok(x.startMin >= b.endMin || x.startMin + x.lenMin <= b.startMin, `clash ${x.item.number}`);
  for (const a of s) for (const b of s) if (a !== b) assert.ok(a.startMin >= b.startMin + b.lenMin || b.startMin >= a.startMin + a.lenMin, "overlap");
  assert.deepEqual(suggestToday(queue, [], { nowMin: 23 * 60 + 50, today: TODAY }), []);
});

test("status words and due words", () => {
  assert.equal(statusFromWord("done", cfg), "Done");
  assert.equal(statusFromWord("In Review", cfg), "In review");
  assert.equal(statusFromWord("review", cfg), "In review");
  assert.equal(statusFromWord("start", cfg), "In progress");
  assert.equal(statusFromWord("완료", cfg), "Done");
  assert.equal(statusFromWord("banana", cfg), "");
  assert.equal(dueWord("fri", TODAY), TODAY);
  assert.equal(dueWord("mon", TODAY), "2026-12-21");
  assert.equal(dueWord("tomorrow", TODAY), "2026-12-19");
  assert.equal(dueWord("12/20", TODAY), "2026-12-20");
  assert.equal(dueWord("1/5", TODAY), "2027-01-05");
  assert.equal(dueWord("2026-12-31", TODAY), "2026-12-31");
  assert.equal(dueWord("soon", TODAY), "");
});

test("plain commands: '#22 done' changes a task, other lines are new tasks", () => {
  const r = parseCommands("#22 done\nin review #23\n#24 3h due mon\nBuy milk\n#25 banana bread\n#26", cfg, TODAY);
  assert.deepEqual(r.changes, [
    { number: 22, status: "Done" },
    { number: 23, status: "In review" },
    { number: 24, estimate: 3, due: "2026-12-21" },
  ]);
  assert.deepEqual(r.rest, ["Buy milk", "#25 banana bread", "#26"]);
});

test("changes are checked against the board: unknown, impossible and no-op changes are dropped", () => {
  const items = [T({ number: 22, status: "In progress", estimate: 2, sprint: { id: "w1", title: "W51 · Dec 14" } }), T({ number: 23, done: true }), T({ number: 24 })];
  const its = [{ id: "w1", title: "W51 · Dec 14", startDate: "2026-12-14", duration: 7 }, { id: "w2", title: "W52 · Dec 21", startDate: "2026-12-21", duration: 7 }];
  const out = finalizeChanges([
    { number: 22, status: "done", estimate: 2 },          // estimate unchanged: only status kept
    { number: 23, status: "Done" },                       // already done: dropped
    { number: 99, status: "Done" },                       // not on the board
    { number: 24, due: "2026-02-30", priority: "P7", estimate: -1, sprint: "next", time: "2:30 PM" },
    { number: 22, status: "Todo" },                       // the same task twice: first wins
  ], items, { cfg, iterations: its, today: TODAY });
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].to, { status: "Done" });
  assert.equal(out[0].from.status, "In progress");
  assert.equal(out[0].title, "Task 22");
  assert.deepEqual(out[1].to, { time: "14:30", sprint: { id: "w2", title: "W52 · Dec 21" } });
  assert.deepEqual(finalizeChanges([{ number: 22, sprint: "none" }], items, { cfg, iterations: its, today: TODAY })[0].to, { sprint: { id: "", title: "Backlog" } });
  assert.deepEqual(finalizeChanges("nope", items, { cfg, iterations: its, today: TODAY }), []);
});

test("estimates said in a note: '2h', '90 min', '1h 30m', '2시간'; Korean clock times are not durations", async () => {
  const { estimateFromText, finalizeDrafts } = await import("../lib/core.js");
  assert.equal(estimateFromText("qPCR Fri 2pm 2h"), 2);
  assert.equal(estimateFromText("read paper 90 min"), 1.5);
  assert.equal(estimateFromText("analysis 1h 30m"), 1.5);
  assert.equal(estimateFromText("1.5 hours of reading"), 1.5);
  assert.equal(estimateFromText("실험 정리 2시간"), 2);
  assert.equal(estimateFromText("오후 2시 30분 미팅"), null);
  assert.equal(estimateFromText("meet at 14:30 tomorrow 2pm"), null);
  assert.equal(estimateFromText("P2 #work"), null);
  const c = { areas: { work: { option: "Work" } }, types: {}, projects: {}, courses: {}, default_priority: "P2", priorities: ["P0", "P1", "P2"] };
  const [d] = finalizeDrafts([{ title: "qPCR plate 2h", area: "work", priority: "P2" }], { text: "qPCR plate 2h", cfg: c, today: "2026-12-23", now: "10:00" });
  assert.equal(d.estimate, 2);
  assert.equal(d.title, "qPCR plate");
  const two = finalizeDrafts([{ title: "A", area: "work", estimate: 3 }, { title: "B", area: "work" }], { text: "A 3h and B 2h", cfg: c, today: "2026-12-23", now: "10:00" });
  assert.deepEqual(two.map((x) => x.estimate), [3, null], "with several tasks only Gemini's per-task estimate counts");
  // several tasks, one per line: each line's own duration, even when Gemini gives none
  const note = "Read Research_Gap_Novelty_Manual_KR.docx by PI, study, 2h\nResearch_Gap_50_Prompts_KR.docx by PI, study, 1.5h\nChatGPT_Claude_Research_Manual_wholeprocess.docx by PI, study, 90 min";
  const three = finalizeDrafts([
    { title: "Read Research Gap Novelty Manual KR by PI", area: "work" },
    { title: "Read Research_Gap_50_Prompts_KR.docx 1.5h", area: "work" },
    { title: "Read ChatGPT Claude Research Manual", area: "work" },
  ], { text: note, cfg: c, today: "2026-12-23", now: "10:00" });
  assert.deepEqual(three.map((x) => x.estimate), [2, 1.5, 1.5]);
  assert.equal(three[1].title, "Read Research_Gap_50_Prompts_KR.docx", "the duration is taken out of the title");
  // lines out of order or merged: matched by words, and a line claimed by two tasks is left alone
  const mixed = finalizeDrafts([{ title: "Prompts list", area: "work" }, { title: "Novelty manual", area: "work" }],
    { text: "novelty manual 3h\nthen\nprompts list 1h", cfg: c, today: "2026-12-23", now: "10:00" });
  assert.deepEqual(mixed.map((x) => x.estimate), [1, 3]);
});
test("worked time: timer sessions are kept, and shown per day in the right time zone", async () => {
  const { stopTimer, workedOn, workedByDay } = await import("../lib/core.js");
  const r = stopTimer({ timer: "2026-12-30T05:10:00.000Z" }, Date.parse("2026-12-30T06:40:00Z"), "Asia/Seoul");
  assert.deepEqual(r.meta.work, [["2026-12-30T05:10:00Z", "2026-12-30T06:40:00Z"]]);
  assert.equal(r.meta.log["2026-12-30"], 1.5);
  const capped = stopTimer({ timer: "2026-12-29T00:00:00Z" }, Date.parse("2026-12-30T06:00:00Z"), "Asia/Seoul");
  assert.deepEqual(capped.meta.work, [["2026-12-29T00:00:00Z", "2026-12-29T12:00:00Z"]], "a forgotten timer is cut at 12 h");
  assert.equal(stopTimer({ timer: "2026-12-30T05:10:00Z" }, Date.parse("2026-12-30T05:10:20Z"), "Asia/Seoul").meta.work, undefined, "under a minute: not a session");
  const items = [
    { id: "A", title: "Read", area: "study", meta: { work: [["2026-12-30T05:10:00Z", "2026-12-30T06:40:00Z"], ["2026-12-29T14:30:00Z", "2026-12-29T16:00:00Z"]], log: { "2026-12-30": 3 } } },
    { id: "B", title: "Write", area: "study", meta: { timer: "2026-12-30T07:00:00Z", log: { "2026-12-30": 0.5, "2026-12-29": 1 } } },
  ];
  const w = workedOn(items, "2026-12-30", "Asia/Seoul", Date.parse("2026-12-30T07:30:00Z"));
  assert.deepEqual(w.map((x) => [x.id, x.startMin, x.endMin, x.running]), [
    ["A", 0, 60, false],                  // 23:30–01:00 Seoul, cut at midnight
    ["A", 14 * 60 + 10, 15 * 60 + 40, false],
    ["B", 16 * 60, 16 * 60 + 30, true],   // running: up to now
  ]);
  assert.deepEqual(workedOn(items, "2026-12-29", "Asia/Seoul", Date.parse("2026-12-30T07:30:00Z")).map((x) => [x.startMin, x.endMin]), [[23 * 60 + 30, 24 * 60]]);
  assert.deepEqual(workedByDay(items), { "2026-12-30": 3.5, "2026-12-29": 1 });
});

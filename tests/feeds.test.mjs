// Unit tests for lib/feeds.js: calendar feeds that Apple/Google/Outlook can subscribe to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIcs, fold, zonedToUtc, feedFile } from "../lib/feeds.js";
import { normalizeConfig, DEFAULTS } from "../lib/config.js";

const cfg = normalizeConfig({ areas: DEFAULTS.areas, timezone: "Asia/Seoul" }, { owner: "Ada", repo: "hq" });
const item = (o) => ({ id: "I1", number: 1, title: "Task", url: "https://github.com/Ada/hq/issues/1", area: "work", status: "Todo",
  priority: "P2", due: "2026-12-18", start: null, done: false, closedAt: null, estimate: null, meta: {}, ...o });

test("wall-clock time → UTC, including daylight saving", () => {
  assert.equal(zonedToUtc("2026-12-18", "14:00", "Asia/Seoul").toISOString(), "2026-12-18T05:00:00.000Z");
  assert.equal(zonedToUtc("2026-07-01", "09:00", "America/New_York").toISOString(), "2026-07-01T13:00:00.000Z"); // EDT
  assert.equal(zonedToUtc("2026-12-01", "09:00", "America/New_York").toISOString(), "2026-12-01T14:00:00.000Z"); // EST
});

test("one area's feed: all-day and timed events, alarms, done and old items", () => {
  const items = [
    item({}),
    item({ id: "I2", number: 2, title: "Review, call; plan", meta: { time: "14:00", duration_min: 90 }, priority: "P0" }),
    item({ id: "I3", number: 3, title: "Old done", done: true, closedAt: "2026-10-01T00:00:00Z" }),
    item({ id: "I4", number: 4, title: "Recently done", done: true, closedAt: "2026-12-16T00:00:00Z" }),
    item({ id: "I5", number: 5, title: "Other area", area: "life" }),
    item({ id: "I6", number: 6, title: "No date", due: null }),
    item({ id: "I7", number: 7, title: "Estimate as length", meta: { time: "09:30" }, estimate: 2 }),
  ];
  const ics = buildIcs(items, cfg, "work", { today: "2026-12-17", now: new Date("2026-12-17T00:00:00Z") });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /X-WR-CALNAME:HQ · Work\r\n/);
  assert.match(ics, /UID:hq-hq-1@ada\r\nDTSTAMP:20261217T000000Z/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261218\r\nDTEND;VALUE=DATE:20261219\r\nTRANSP:TRANSPARENT/);
  assert.ok(ics.includes("SUMMARY:‼ 💼 Review\\, call\\; plan"), "escaped and flagged");
  assert.match(ics, /DTSTART:20261218T050000Z\r\nDTEND:20261218T063000Z/);
  assert.match(ics, /DTSTART:20261218T003000Z\r\nDTEND:20261218T023000Z/, "estimate (2 h) used as the length");
  assert.match(ics, /TRIGGER:-PT30M/);
  assert.match(ics, /TRIGGER:PT9H/);
  assert.match(ics, /SUMMARY:✓ 💼 Recently done/);
  assert.doesNotMatch(ics, /Old done|Other area|No date/);
  const done = ics.slice(ics.indexOf("Recently done"));
  assert.doesNotMatch(done.slice(0, done.indexOf("END:VEVENT")), /VALARM/, "no alarm on finished tasks");
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
});

test("long lines fold at 75 octets without splitting characters", () => {
  const s = `SUMMARY:${"가".repeat(40)}`;
  const f = fold(s);
  for (const part of f.split("\r\n")) assert.ok(Buffer.byteLength(part) <= 75);
  assert.equal(f.split("\r\n").map((p, i) => (i ? p.slice(1) : p)).join(""), s);
});

test("feed file names", () => {
  assert.equal(feedFile(cfg, "work"), "hq-work.ics");
});

test("worked sessions become their own events", () => {
  const items = [item({ id: "W", number: 7, title: "Thesis", due: null, meta: { work: [["2026-12-16T05:10:00Z", "2026-12-16T06:40:00Z"], ["2026-08-01T00:00:00Z", "2026-08-01T01:00:00Z"]] } })];
  const ics = buildIcs(items, cfg, "work", { today: "2026-12-17", now: new Date("2026-12-17T00:00:00Z") });
  assert.match(ics, /UID:hq-hq-7-work-20261216T051000Z@ada/);
  assert.match(ics, /SUMMARY:⏱ 💼 Thesis/);
  assert.match(ics, /DTSTART:20261216T051000Z\r\nDTEND:20261216T064000Z/);
  assert.match(ics, /DESCRIPTION:Worked 1.5 h \(timer\)/);
  assert.doesNotMatch(ics, /20260801/, "older than 60 days: left out");
  assert.doesNotMatch(buildIcs(items, cfg, "life", { today: "2026-12-17" }), /Thesis/);
});

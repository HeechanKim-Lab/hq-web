import { test } from "node:test";
import assert from "node:assert/strict";
import { eventsBetween, normalizeFeedUrl } from "../lib/ics.js";

// Shaped like an iCloud published calendar: VTIMEZONE, a weekly class with an exception and a moved
// occurrence, an all-day multi-day event, a UTC event, and a cancelled one.
const ICS = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Apple Inc.//macOS 15//EN", "X-WR-CALNAME:Personal",
  "BEGIN:VTIMEZONE", "TZID:Asia/Seoul", "BEGIN:STANDARD", "DTSTART:19880508T030000", "TZOFFSETFROM:+1000", "TZOFFSETTO:+0900", "TZNAME:KST", "END:STANDARD", "END:VTIMEZONE",
  "BEGIN:VEVENT", "UID:class-1", "SUMMARY:Gym", "DTSTART;TZID=Asia/Seoul:20261201T190000", "DTEND;TZID=Asia/Seoul:20261201T200000",
  "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231T145959Z", "EXDATE;TZID=Asia/Seoul:20261217T190000", "END:VEVENT",
  "BEGIN:VEVENT", "UID:class-1", "RECURRENCE-ID;TZID=Asia/Seoul:20261222T190000", "SUMMARY:Gym (moved)",
  "DTSTART;TZID=Asia/Seoul:20261222T210000", "DTEND;TZID=Asia/Seoul:20261222T220000", "END:VEVENT",
  "BEGIN:VEVENT", "UID:trip", "SUMMARY:Busan trip", "DTSTART;VALUE=DATE:20261219", "DTEND;VALUE=DATE:20261221", "END:VEVENT",
  "BEGIN:VEVENT", "UID:call", "SUMMARY:Call with Mom", "DTSTART:20261218T030000Z", "DTEND:20261218T033000Z", "LOCATION:Phone", "END:VEVENT",
  "BEGIN:VEVENT", "UID:gone", "SUMMARY:Cancelled thing", "STATUS:CANCELLED", "DTSTART:20261218T050000Z", "DTEND:20261218T060000Z", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

test("expands recurrence with EXDATE and moved occurrences, in Seoul time", () => {
  const ev = eventsBetween(ICS, "2026-12-14", "2026-12-24", "Asia/Seoul");
  const gym = ev.filter((e) => e.uid === "class-1");
  assert.deepEqual(gym.map((e) => `${e.date} ${e.start}-${e.end} ${e.title}`), [
    "2026-12-15 19:00-20:00 Gym",
    // 12-17 removed by EXDATE
    "2026-12-22 21:00-22:00 Gym (moved)",
    "2026-12-24 19:00-20:00 Gym",
  ]);
});

test("all-day multi-day events appear on each day (DTEND exclusive)", () => {
  const trip = eventsBetween(ICS, "2026-12-14", "2026-12-24", "Asia/Seoul").filter((e) => e.uid === "trip");
  assert.deepEqual(trip.map((e) => [e.date, e.allDay]), [["2026-12-19", true], ["2026-12-20", true]]);
});

test("UTC events convert to Seoul; cancelled events are dropped; location kept", () => {
  const ev = eventsBetween(ICS, "2026-12-18", "2026-12-18", "Asia/Seoul");
  assert.deepEqual(ev.map((e) => `${e.start} ${e.title} ${e.location}`), ["12:00 Call with Mom Phone"]);
});

test("range limits and bad input", () => {
  assert.equal(eventsBetween(ICS, "2027-01-05", "2027-01-31", "Asia/Seoul").length, 0); // UNTIL ended the class
  assert.throws(() => eventsBetween("not a calendar", "2026-12-01", "2026-12-31"), /valid calendar/);
});

test("feed URLs", () => {
  assert.equal(normalizeFeedUrl("webcal://p01-caldav.icloud.com/published/2/abc"), "https://p01-caldav.icloud.com/published/2/abc");
  assert.equal(normalizeFeedUrl("http://example.com/x.ics"), "");
  assert.equal(normalizeFeedUrl("nonsense"), "");
});

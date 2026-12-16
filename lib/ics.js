// Read an Apple (iCloud) calendar's public .ics feed into plain events, recurring events expanded.
// Pure: no network here (lib/apple.js fetches), so it's unit-tested with fixtures.
import ICAL from "ical.js";

/** "webcal://…" → "https://…". Only iCloud's published-calendar hosts are accepted (see apple.js). */
export function normalizeFeedUrl(u) {
  const s = String(u || "").trim().replace(/^webcal:\/\//i, "https://");
  try {
    const url = new URL(s);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function fmt(date, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * Events overlapping [fromISO, toISO] (inclusive dates), in time zone `tz`.
 * Returns [{uid, title, date, start, end, allDay, location}] with date "YYYY-MM-DD" and times "HH:MM" (or "" when all-day).
 * All-day events spanning several days are repeated on each day.
 */
export function eventsBetween(icsText, fromISO, toISO, tz = "UTC", { max = 2000 } = {}) {
  let comp;
  try {
    comp = new ICAL.Component(ICAL.parse(icsText));
  } catch {
    throw new Error("The Apple Calendar link didn't return a valid calendar.");
  }
  for (const vt of comp.getAllSubcomponents("vtimezone")) {
    try { ICAL.TimezoneService.register(vt); } catch { /* duplicate or broken zone: ignore */ }
  }
  const out = [];
  const rangeStart = Date.parse(`${fromISO}T00:00:00Z`) - 14 * 3600e3; // pad for time zones
  const rangeEnd = Date.parse(`${toISO}T23:59:59Z`) + 14 * 3600e3;
  const vevents = comp.getAllSubcomponents("vevent");
  const overrides = new Map(); // uid → recurrence-id overrides handled by ICAL.Event
  for (const ve of vevents) if (ve.hasProperty("recurrence-id")) {
    const uid = ve.getFirstPropertyValue("uid");
    if (!overrides.has(uid)) overrides.set(uid, []);
    overrides.get(uid).push(ve);
  }

  const push = (title, uid, location, startTime, endTime) => {
    const allDay = startTime.isDate;
    if (allDay) {
      // DTEND is exclusive for all-day events.
      let d = startTime.clone();
      const end = endTime ? endTime.clone() : startTime.clone();
      if (!endTime || end.compare(d) <= 0) { end.day = d.day + 1; end.normalize?.(); }
      for (let i = 0; i < 60 && d.compare(end) < 0; i++) {
        const iso = d.toString().slice(0, 10);
        if (iso >= fromISO && iso <= toISO) out.push({ uid, title, date: iso, start: "", end: "", allDay: true, location });
        d.adjust(1, 0, 0, 0);
      }
      return;
    }
    const s = startTime.toJSDate();
    const e = endTime ? endTime.toJSDate() : new Date(s.getTime() + 3600e3);
    if (e.getTime() < rangeStart || s.getTime() > rangeEnd) return;
    const a = fmt(s, tz), b = fmt(e, tz);
    if (a.date < fromISO || a.date > toISO) return;
    out.push({ uid, title, date: a.date, start: a.time, end: b.date === a.date ? b.time : "24:00", allDay: false, location });
  };

  for (const ve of vevents) {
    if (ve.hasProperty("recurrence-id")) continue; // handled through its master event
    const ev = new ICAL.Event(ve, { exceptions: overrides.get(ve.getFirstPropertyValue("uid")) || [] });
    const title = ev.summary || "(no title)";
    const loc = ev.location || "";
    if (String(ve.getFirstPropertyValue("status") || "").toUpperCase() === "CANCELLED") continue;
    if (!ev.isRecurring()) {
      push(title, ev.uid, loc, ev.startDate, ev.endDate);
      continue;
    }
    const it = ev.iterator();
    let next, n = 0;
    while ((next = it.next()) && n++ < max) {
      const startMs = next.toJSDate().getTime();
      if (startMs > rangeEnd) break;
      const det = ev.getOccurrenceDetails(next);
      push(det.item.summary || title, ev.uid, det.item.location || loc, det.startDate, det.endDate);
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || Number(y.allDay) - Number(x.allDay) || x.start.localeCompare(y.start));
}

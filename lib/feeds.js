// Calendar feeds (.ics), one per area, from the board's items: the JavaScript twin of hq.py's build_ics.
// Pure: tested in tests/feeds.test.mjs. Times are written in UTC, so no VTIMEZONE block is needed and
// daylight-saving changes come out right.
import { plusDays } from "./core.js";

const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold a content line at 75 octets (RFC 5545), never inside a UTF-8 character. */
export function fold(line) {
  const out = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, "utf8");
    if (size + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = ch;
      size = b;
    } else {
      cur += ch;
      size += b;
    }
  }
  out.push(cur);
  return out.join("\r\n ");
}

/** Wall-clock time in `tz` → a UTC Date. */
export function zonedToUtc(dateISO, hhmm, tz) {
  const [y, m, d] = dateISO.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const offsetAt = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms;
  };
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t); // second pass settles DST edges
  return new Date(t);
}

const stamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const ymd = (iso) => iso.replace(/-/g, "");

/** One area's feed. `items` are normalised board items; `today` is YYYY-MM-DD in cfg.timezone. */
export function buildIcs(items, cfg, area, { today, now = new Date() }) {
  const a = cfg.areas[area];
  const cal = cfg.calendar || {};
  const L = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//hq-web//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`HQ · ${a.option}`)}`, `X-WR-TIMEZONE:${cfg.timezone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  const dtstamp = stamp(now);
  const oldest = plusDays(today, -Number(cal.show_done_days ?? 14));
  const owner = String(cfg.owner || "hq").toLowerCase();
  for (const it of items) {
    const when = it.due || it.start;
    if (!when || it.area !== area) continue;
    if (it.done && it.closedAt && it.closedAt.slice(0, 10) < oldest) continue;
    let title = `${a.emoji || "•"} ${it.title}`;
    if (it.done) title = `✓ ${title}`;
    else if (it.priority === "P0") title = `‼ ${title}`;
    const est = typeof it.estimate === "number" ? it.estimate : null;
    const bits = [it.status, a.option, est != null ? `est ${est}h` : null, it.priority].filter(Boolean);
    const desc = bits.join(" · ") + (it.url ? `\n${it.url}` : "");
    L.push("BEGIN:VEVENT", `UID:hq-${cfg.repo || "draft"}-${it.number || it.id}@${owner}`, `DTSTAMP:${dtstamp}`,
      `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(desc)}`);
    if (it.url) L.push(`URL:${it.url}`);
    if (it.meta?.location) L.push(`LOCATION:${esc(it.meta.location)}`);
    let alarm;
    if (it.meta?.time && /^\d{2}:\d{2}$/.test(it.meta.time)) {
      const start = zonedToUtc(when, it.meta.time, cfg.timezone);
      const dur = est > 0 && est <= 10 ? Math.round(est * 60) : Number(it.meta.duration_min) || 60; // same rule as Today
      L.push(`DTSTART:${stamp(start)}`, `DTEND:${stamp(new Date(start.getTime() + dur * 60e3))}`);
      alarm = `-PT${Number(cal.alarm_minutes_timed ?? 30)}M`;
    } else {
      L.push(`DTSTART;VALUE=DATE:${ymd(when)}`, `DTEND;VALUE=DATE:${ymd(plusDays(when, 1))}`, "TRANSP:TRANSPARENT");
      alarm = `PT${Number(cal.alarm_allday_hour ?? 9)}H`;
    }
    if (!it.done) L.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(it.title)}`, `TRIGGER:${alarm}`, "END:VALARM");
    L.push("END:VEVENT");
  }
  // When you actually worked: one event per timer session (the last 60 days), so the calendar shows the
  // real time next to the plan.
  const since = Date.parse(`${plusDays(today, -60)}T00:00:00Z`);
  for (const it of items) {
    if (it.area !== area || !Array.isArray(it.meta?.work)) continue;
    for (const [a0, b0] of it.meta.work) {
      const s0 = Date.parse(a0), e0 = Date.parse(b0);
      if (!Number.isFinite(s0) || !Number.isFinite(e0) || e0 <= s0 || e0 < since) continue;
      const h = Math.round(((e0 - s0) / 3600e3) * 100) / 100;
      L.push("BEGIN:VEVENT", `UID:hq-${cfg.repo || "draft"}-${it.number || it.id}-work-${stamp(new Date(s0))}@${owner}`, `DTSTAMP:${dtstamp}`,
        `SUMMARY:${esc(`⏱ ${a.emoji || "•"} ${it.title}`)}`, `DESCRIPTION:${esc(`Worked ${h} h (timer)${it.url ? `\n${it.url}` : ""}`)}`,
        `DTSTART:${stamp(new Date(s0))}`, `DTEND:${stamp(new Date(e0))}`, "END:VEVENT");
    }
  }
  L.push("END:VCALENDAR");
  return `${L.map(fold).join("\r\n")}\r\n`;
}

/** File name of an area's feed: "hq-work.ics". */
export const feedFile = (cfg, area) => `${cfg.calendar?.file_prefix || "hq"}-${area}.ics`;

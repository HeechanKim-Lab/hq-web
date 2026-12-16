import "server-only";
import { eventsBetween, normalizeFeedUrl } from "./ics";

// Events from your own calendars, read-only, through their public or secret .ics links:
// Apple Calendar (iCloud "Public Calendar" link), Google Calendar ("Secret address in iCal format")
// or Outlook ("Publish a calendar" ICS link). Links come from Settings (hq.config.json
// "apple_calendars") and, for the server owner, the EXTRA_CALENDAR_ICS / APPLE_CALENDAR_ICS variable.
//
// The server fetches these links, so only the calendar providers' own hosts are allowed (a typo or a
// hostile link can't make it fetch anything else), and redirects are followed by hand to the same rule.
const TTL_MS = 5 * 60_000;
const MAX_BYTES = 5 * 1024 * 1024;
const cache = new Map(); // url -> { t, text }

const ALLOWED = [/\.icloud\.com$/i, /^calendar\.google\.com$/i, /^outlook\.(office365|office|live)\.com$/i];

export function allowedFeed(u) {
  const test = process.env.HQ_APPLE_TEST_HOST; // the end-to-end tests serve a fake calendar over plain http
  if (test && String(u || "").startsWith(test)) return String(u);
  const url = normalizeFeedUrl(u);
  if (!url) return "";
  const host = new URL(url).hostname;
  return ALLOWED.some((re) => re.test(host)) ? url : "";
}

function feeds(cfg) {
  const env = `${process.env.EXTRA_CALENDAR_ICS || ""} ${process.env.APPLE_CALENDAR_ICS || ""}`;
  const all = [...(cfg?.apple_calendars || []), ...env.split(/[\s,]+/)];
  return [...new Set(all.map(allowedFeed).filter(Boolean))];
}

export const appleConfigured = (cfg) => feeds(cfg).length > 0;

async function fetchText(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL_MS) return hit.text;
  let u = url;
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetch(u, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { Accept: "text/calendar" } });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      const next = allowedFeed(new URL(r.headers.get("location"), u).toString());
      if (!next) throw new Error("A calendar link redirected somewhere HQ won't follow.");
      u = next;
      continue;
    }
    if (!r.ok) throw new Error(`A calendar link answered ${r.status}. Is the calendar still shared?`);
    const len = Number(r.headers.get("content-length") || 0);
    if (len > MAX_BYTES) throw new Error("A linked calendar is too large to read.");
    const text = await r.text();
    if (text.length > MAX_BYTES) throw new Error("A linked calendar is too large to read.");
    cache.set(url, { t: Date.now(), text });
    return text;
  }
  throw new Error("A calendar link redirected too many times.");
}

/** {events, error}: never throws, so a broken link doesn't break the page. */
export async function appleEvents(cfg, fromISO, toISO) {
  const urls = feeds(cfg);
  if (!urls.length) return { events: [], error: "" };
  const events = [];
  const errors = [];
  await Promise.all(urls.map(async (u) => {
    try {
      events.push(...eventsBetween(await fetchText(u), fromISO, toISO, cfg.timezone));
    } catch (e) {
      errors.push(e.name === "TimeoutError" ? "A linked calendar didn't answer in time." : e.message);
    }
  }));
  events.sort((a, b) => a.date.localeCompare(b.date) || Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
  return { events, error: errors[0] || "" };
}

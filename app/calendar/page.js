import Link from "next/link";
import { loadBoard } from "@/lib/load";
import { todayISO } from "@/lib/hq";
import { monthGrid, workedByDay } from "@/lib/core";
import { AreaFilter } from "@/components/ui";
import { appleEvents, appleConfigured } from "@/lib/apple";
import { showApple } from "@/lib/prefs";
import AppleToggle from "@/components/AppleToggle";

export const dynamic = "force-dynamic";
export const metadata = { title: "Calendar" };

export default async function Calendar({ searchParams }) {
  let { m: mParam, area } = await searchParams;
  const { items, cfg } = await loadBoard();
  if (area && !Object.hasOwn(cfg.areas, area)) area = undefined;
  const today = todayISO(cfg);
  const ws = cfg.week_start; // 0 = Sunday first, 1 = Monday first
  const grid = monthGrid(mParam, ws) || monthGrid(today.slice(0, 7), ws);
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dows = [...DOW.slice(ws), ...DOW.slice(0, ws)];
  const ym = grid.first.slice(0, 7);
  const label = new Date(`${grid.first}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  const lastDay = grid.cells.filter(Boolean).at(-1);
  const appleOn = await showApple();
  const apple = area || !appleOn ? { events: [], error: "" } : await appleEvents(cfg, grid.first, lastDay);
  const appleByDay = {};
  for (const e of apple.events) (appleByDay[e.date] ||= []).push(e);
  // Hours actually worked each day (timer sessions and hours logged by hand), for the area shown.
  const worked = workedByDay(area ? items.filter((it) => it.area === area) : items);
  const byDay = {};
  for (const it of items) {
    if (!it.due || !it.area || !it.due.startsWith(ym) || (area && it.area !== area)) continue;
    (byDay[it.due] ||= []).push(it);
  }
  for (const k in byDay) byDay[k].sort((a, b) => (a.meta?.time || "99").localeCompare(b.meta?.time || "99") || Number(a.done) - Number(b.done));
  const q = (m) => `/calendar?${new URLSearchParams({ m, ...(area ? { area } : {}) })}`;

  return (
    <>
      <div className="page-head">
        <h1>{label}</h1>
        <nav className="month-nav" aria-label="Month">
          <Link href={q(grid.prev)} aria-label="Previous month">‹</Link>
          <Link href={area ? `/calendar?area=${area}` : "/calendar"}>Today</Link>
          <Link href={q(grid.next)} aria-label="Next month">›</Link>
        </nav>
        <AreaFilter path="/calendar" params={{ m: ym }} current={area} areas={cfg.areas} />
        {appleConfigured(cfg) && !area && <AppleToggle on={appleOn} />}
      </div>
      {apple.error && <p className="notice">{apple.error}</p>}
      <div className="month" role="grid" aria-label={label}>
        {dows.map((d) => <div key={d} className="dow" role="columnheader">{d}</div>)}
        {grid.cells.map((iso, i) => {
          const list = iso ? byDay[iso] || [] : [];
          const ap = iso ? appleByDay[iso] || [] : [];
          const room = Math.max(1, 4 - Math.min(ap.length, 2));
          return (
            <div key={i} role="gridcell" className={`day ${iso === today ? "today" : ""} ${iso ? "" : "pad"} ${iso && iso < today ? "past" : ""}`}>
              {iso && (
                <span className="day-head">
                  <span className="day-num">{Number(iso.slice(8))}</span>
                  {worked[iso] > 0 && <span className="day-worked" title={`${worked[iso]} h worked (timer and logged hours)`}>⏱ {worked[iso]}h</span>}
                </span>
              )}
              {ap.slice(0, 2).map((e, k) => (
                <span key={`a${k}`} className="ev apple" title={`From your calendar: ${e.title}${e.location ? ` (${e.location})` : ""}`}>
                  {!e.allDay && <span className="ev-time">{e.start}</span>}{e.title}
                </span>
              ))}
              {list.slice(0, room).map((it) => (
                <a key={it.id} href={it.url || "#"} target="_blank" rel="noreferrer"
                  className={`ev a-${it.area} ${it.done ? "is-done" : ""}`}
                  title={`${it.title} (${cfg.areas[it.area]?.option || it.area})`}>
                  {it.priority === "P0" && !it.done && <span className="ev-flag" aria-label="P0">!</span>}{it.meta?.time && <span className="ev-time">{it.meta.time}</span>}{it.title}
                </a>
              ))}
              {list.length + ap.length > room + Math.min(ap.length, 2) && <span className="more">{list.length + ap.length - room - Math.min(ap.length, 2)} more</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}

"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { scheduleAction } from "@/app/actions";
import { Tape, Prio, Due, TaskLink } from "@/components/ui";
import TimerButton from "@/components/TimerButton";
import { layoutBlocks, minutes, hm, suggestToday, DAY_START, DAY_END } from "@/lib/core";

const START = minutes(DAY_START), END = minutes(DAY_END);
const PX_PER_MIN = 1; // 60 px per hour
const SNAP = 15;
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240];

function nowMinutes(tz) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return minutes(p);
}

export default function TodayPlanner({ today, queue: q0, scheduled: s0, worked = [], apple, appleError, appleOn, tz }) {
  const [queue, setQueue] = useState(q0);
  const [scheduled, setScheduled] = useState(s0);
  const [error, setError] = useState("");
  const [dragId, setDragId] = useState(null);
  const [ghost, setGhost] = useState(null); // minute the dragged task would land on
  const [now, setNow] = useState(null); // set after mount (server and browser clocks differ)
  const [, start] = useTransition();
  const grid = useRef(null);

  useEffect(() => { setQueue(q0); setScheduled(s0); }, [q0, s0]);
  useEffect(() => {
    const n = nowMinutes(tz);
    setNow(n);
    // Scroll the timeline to an hour before now (or the morning).
    if (grid.current) grid.current.scrollTop = Math.max(0, (Math.min(Math.max(n, START), END) - START - 60) * PX_PER_MIN);
    const t = setInterval(() => setNow(nowMinutes(tz)), 60_000);
    return () => clearInterval(t);
  }, []);

  const allDay = apple.filter((e) => e.allDay);
  const blocks = useMemo(() => layoutBlocks([
    ...scheduled.map((t) => ({ kind: "task", ...t, startMin: t.startMin, endMin: t.startMin + t.lenMin })),
    ...apple.filter((e) => !e.allDay).map((e, i) => ({ kind: "apple", id: `apple-${i}`, title: e.title, location: e.location,
      startMin: minutes(e.start), endMin: Math.max(minutes(e.end), minutes(e.start) + 15) })),
  ].filter((b) => b.endMin > START && b.startMin < END)), [scheduled, apple]);

  const find = (id) => queue.find((t) => t.id === id) || scheduled.find((t) => t.id === id);

  // A block's length IS the task's estimate (the same number Sprint shows), so changing one changes the other.
  // Only tasks without an estimate, or with a multi-day one (over 10 h), keep a separate length.
  // Where a task lands and what the server stores for its length.
  const landing = (t, startMin, lenMin, resize) => {
    const est = Number(t.estimate);
    const len = lenMin || t.lenMin || (est > 0 && est <= 10 ? Math.max(15, Math.round((est * 60) / 15) * 15) : 60);
    const s = Math.max(START, Math.min(startMin, END - SNAP));
    const bigEstimate = est > 10;
    let length; // what the server stores
    let next = { ...t };
    if (resize && !bigEstimate) {
      length = { estimateH: len / 60 };
      next = { ...t, estimate: len / 60 };
    } else if (!resize && est > 0 && !bigEstimate) {
      length = { durationMin: 0 }; // follow the estimate
    } else {
      length = { durationMin: len };
    }
    const placed = { ...next, startMin: s, lenMin: len, due: today,
      meta: { ...t.meta, time: hm(s), duration_min: length.durationMin > 0 ? len : null } };
    return { placed, length, s };
  };

  const place = (id, startMin, lenMin, { resize = false } = {}) => placeMany([{ id, startMin, lenMin }], { resize });

  /** Put one or more tasks on the timeline at once (the suggestions' "Place all"); saved one after another. */
  const placeMany = (list, { resize = false } = {}) => {
    const moves = list.map(({ id, startMin, lenMin }) => {
      const t = find(id);
      return t && { t, ...landing(t, startMin, lenMin, resize) };
    }).filter(Boolean);
    if (!moves.length) return;
    const before = { queue, scheduled };
    const ids = new Set(moves.map((m) => m.t.id));
    setQueue(queue.filter((x) => !ids.has(x.id)));
    setScheduled([...scheduled.filter((x) => !ids.has(x.id)), ...moves.map((m) => m.placed)]);
    setError("");
    start(async () => {
      for (const m of moves) {
        const r = await scheduleAction(m.t.id, { due: today, time: hm(m.s), ...m.length });
        if (r?.error) { setQueue(before.queue); setScheduled(before.scheduled); setError(`Couldn't schedule "${m.t.title}": ${r.error}`); return; }
      }
    });
  };

  const unplace = (id) => {
    const t = scheduled.find((x) => x.id === id);
    if (!t) return;
    const before = { queue, scheduled };
    setScheduled(scheduled.filter((x) => x.id !== id));
    setQueue([{ ...t, startMin: null, meta: { ...t.meta, time: null } }, ...queue]);
    start(async () => {
      const r = await scheduleAction(id, { due: t.due || today, time: "" });
      if (r?.error) { setQueue(before.queue); setScheduled(before.scheduled); setError(`Couldn't remove "${t.title}" from today: ${r.error}`); }
    });
  };

  // Where in the task you grabbed it (minutes from its top), so the landing spot stays under your pointer:
  // grab a block by its middle and the ghost moves with that middle, like the picture the browser drags.
  const grab = useRef(0);

  /** The start minute for a pointer position, keeping the grab point under the pointer. */
  const minuteAt = (clientY) => {
    const rect = grid.current.querySelector(".tl-canvas").getBoundingClientRect();
    const m = START + (clientY - rect.top) / PX_PER_MIN - grab.current;
    return Math.max(START, Math.min(END - SNAP, Math.round(m / SNAP) * SNAP));
  };

  const dragProps = (id) => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.setData("text/hq-item", id);
      e.dataTransfer.effectAllowed = "move";
      const t = find(id);
      const box = e.currentTarget.getBoundingClientRect();
      // Blocks on the timeline are drawn to scale; a card from the list isn't, so only its top part counts.
      const off = (e.clientY - box.top) / PX_PER_MIN;
      grab.current = Math.max(0, Math.min(off, (t?.lenMin || 60) - SNAP));
      setDragId(id);
    },
    onDragEnd: () => { setDragId(null); setGhost(null); grab.current = 0; },
  });

  const dragged = dragId ? find(dragId) : null;

  // Suggested times: today's most urgent unplanned tasks in the free gaps from now on (after mount: needs the clock).
  const suggestions = useMemo(() => (now == null ? [] : suggestToday(queue, blocks, { nowMin: now, today, dayStart: START, dayEnd: END })),
    [queue, blocks, now, today]);

  return (
    <div className="planner">
      <section
        className={`queue ${dragId && scheduled.some((s) => s.id === dragId) ? "drop-back" : ""}`}
        aria-label="To plan today"
        onDragOver={(e) => { if (dragId && scheduled.some((s) => s.id === dragId)) e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/hq-item"); if (id) unplace(id); }}
      >
        <h2>To plan <span className="count">{queue.length}</span></h2>
        <p className="muted small">Overdue, due today, in progress, and this week&apos;s sprint.</p>
        {suggestions.length > 0 && (
          <div className="suggest-today" role="group" aria-label="Suggested times">
            <div className="st-head">
              <b>Suggested</b>
              <button className="btn small" onClick={() => placeMany(suggestions.map((x) => ({ id: x.item.id, startMin: x.startMin, lenMin: x.lenMin })))}>
                Place all
              </button>
            </div>
            <p className="muted small st-note">Free time from now on, most urgent first.</p>
            <ul>
              {suggestions.map((x) => (
                <li key={x.item.id}>
                  <span className="st-time">{hm(x.startMin)}–{hm(x.startMin + x.lenMin)}</span>
                  <span className="st-main"><span className="st-title">{x.item.title}</span><span className="st-why">{x.reason}</span></span>
                  <button className="btn quiet small" aria-label={`Place ${x.item.title} at ${hm(x.startMin)}`}
                    onClick={() => place(x.item.id, x.startMin, x.lenMin)}>Place</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {queue.length === 0 && <p className="column-empty">Nothing left to plan. Nice.</p>}
        {queue.map((t) => (
          <article key={t.id} className={`qcard ${dragId === t.id ? "dragging" : ""}`} {...dragProps(t.id)}>
            <div className="card-top"><Tape area={t.area} small /><Prio p={t.priority} />{t.number && <span className="num">#{t.number}</span>}</div>
            <h3 className="card-title"><TaskLink item={t} /></h3>
            <div className="card-foot">
              <Due item={t} today={today} />
              {t.estimate != null && <span className="hours">{t.estimate}h</span>}
              <span className="card-actions">
                <TimerButton item={t} compact />
                <label className="sr-only" htmlFor={`at-${t.id}`}>Time for {t.title}</label>
                <input id={`at-${t.id}`} type="time" step="900" className="at"
                  onKeyDown={(e) => { if (e.key === "Enter" && e.currentTarget.value) place(t.id, minutes(e.currentTarget.value)); }}
                  onBlur={(e) => { if (e.currentTarget.value) place(t.id, minutes(e.currentTarget.value)); }} />
              </span>
            </div>
          </article>
        ))}
      </section>

      <section className="timeline" aria-label="Today's timeline">
        {error && <p className="field-error column-error" role="alert">{error}</p>}
        {appleError && <p className="notice">{appleError}</p>}
        {allDay.length > 0 && (
          <div className="allday">{allDay.map((e, i) => <span key={i} className="apple-chip" title="From your calendar">{e.title}</span>)}</div>
        )}
        <div className="tl-scroll" ref={grid}>
          <div
            className="tl-canvas"
            style={{ height: (END - START) * PX_PER_MIN }}
            onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setGhost(minuteAt(e.clientY)); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setGhost(null); }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/hq-item");
              const m = minuteAt(e.clientY);
              setGhost(null);
              if (id) place(id, m, find(id)?.lenMin);
            }}
          >
            {Array.from({ length: (END - START) / 60 }, (_, i) => START + i * 60).map((m) => (
              <div key={m} className="hour" style={{ top: (m - START) * PX_PER_MIN }}><span>{hm(m)}</span></div>
            ))}
            {now != null && now >= START && now <= END && <div className="now-line" style={{ top: (now - START) * PX_PER_MIN }} aria-label={`Now, ${hm(now)}`} />}
            {ghost != null && dragged && (
              <div className={`ghost a-${dragged.area}`} style={{ top: (ghost - START) * PX_PER_MIN, height: (dragged.lenMin || 60) * PX_PER_MIN }}>
                {hm(ghost)}–{hm(ghost + (dragged.lenMin || 60))}
              </div>
            )}
            {/* The "worked" lane on the right: when the timer actually ran today (live while it runs). */}
            {worked.map((w, i) => {
              const end = w.running && now != null ? Math.max(w.startMin + 1, now) : w.endMin;
              const s0 = Math.max(w.startMin, START), e0 = Math.min(end, END);
              if (e0 <= s0) return null;
              const label = `Worked ${hm(w.startMin)}–${hm(end)}: ${w.title}`;
              return (
                <div key={i} className={`worked-bar a-${w.area} ${w.running ? "running" : ""}`} title={label} aria-label={label}
                  style={{ top: (s0 - START) * PX_PER_MIN, height: Math.max(3, (e0 - s0) * PX_PER_MIN) }} />
              );
            })}
            {blocks.map((b) => {
              const style = {
                top: (Math.max(b.startMin, START) - START) * PX_PER_MIN,
                height: Math.max((Math.min(b.endMin, END) - Math.max(b.startMin, START)) * PX_PER_MIN - 2, 18),
                left: `calc(56px + (100% - 84px) * ${b.col / b.cols})`,
                width: `calc((100% - 84px) / ${b.cols} - 4px)`,
              };
              if (b.kind === "apple") {
                return (
                  <div key={b.id} className="block apple" style={style} title={`From your calendar: ${b.title}`}>
                    <span className="block-time">{hm(b.startMin)}–{hm(b.endMin)}</span> {b.title}
                  </div>
                );
              }
              return (
                <div key={b.id} className={`block task a-${b.area} ${b.done ? "is-done" : ""} ${b.meta?.timer ? "timing" : ""} ${dragId === b.id ? "dragging" : ""}`}
                  style={style} {...dragProps(b.id)}>
                  <div className="block-head">
                    <span className="block-time">{hm(b.startMin)}–{hm(b.endMin)}</span>
                    <TaskLink item={b} />
                  </div>
                  <div className="block-tools">
                    <TimerButton item={b} compact />
                    <select aria-label={`Length of ${b.title}`} value={b.lenMin} onChange={(e) => place(b.id, b.startMin, Number(e.target.value), { resize: true })}>
                      {[...new Set([...LENGTHS, b.lenMin])].sort((x, y) => x - y).map((l) => <option key={l} value={l}>{l < 60 ? `${l}m` : `${l / 60}h`}</option>)}
                    </select>
                    <button type="button" className="x" aria-label={`Remove ${b.title} from today's timeline`} onClick={() => unplace(b.id)}>×</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        {worked.length > 0 && <p className="tl-legend"><i aria-hidden="true" />Bars on the right: when you actually worked (timer)</p>}
        {!appleOn && <p className="muted small">Tip: link your Apple, Google or Outlook calendar in <a href="/settings">Settings</a> to see its events here.</p>}
      </section>
    </div>
  );
}

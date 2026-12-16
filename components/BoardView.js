"use client";
import { useEffect, useState, useTransition } from "react";
import { statusAction } from "@/app/actions";
import { Tape, Prio, Due, TaskLink } from "@/components/ui";
import TimerButton from "@/components/TimerButton";
import { wipView } from "@/lib/core";

const DONE_SHOWN = 5;

/**
 * Kanban board with drag and drop. Moves show at once and roll back if GitHub refuses.
 * WIP limits (hq.config.json "wip_limits") show as "2/3" for the whole column, or per area if the limit is
 * written per area. Going over is allowed; the counter and column turn red.
 */
export default function BoardView({ columns, statuses, limits, areas, area: onlyArea, allAreas, doneStatus, today, empty }) {
  const AREA_LABEL = Object.fromEntries(Object.entries(areas || {}).map(([k, a]) => [k, a.option]));
  const [cols, setCols] = useState(columns);
  const [errors, setErrors] = useState({});
  const [over, setOver] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [showAllDone, setShowAllDone] = useState(false);
  const [, start] = useTransition();

  useEffect(() => { setCols(columns); }, [columns]);

  const move = (itemId, to) => {
    const from = cols.find((c) => c.items.some((i) => i.id === itemId));
    if (!from || from.status === to) return;
    const item = from.items.find((i) => i.id === itemId);
    const before = cols;
    const moved = { ...item, status: to, done: to === doneStatus, closedAt: to === doneStatus ? new Date().toISOString() : null };
    setCols(cols.map((c) =>
      c.status === from.status ? { ...c, items: c.items.filter((i) => i.id !== itemId) }
      : c.status === to ? { ...c, items: [moved, ...c.items] }
      : c));
    setErrors((e) => ({ ...e, [to]: "" }));
    start(async () => {
      const r = await statusAction(itemId, item.number, to);
      if (r?.error) { setCols(before); setErrors((e) => ({ ...e, [to]: `Couldn't move "${item.title}": ${r.error}` })); }
    });
  };

  return (
    <div className="board">
      {cols.map(({ status, items }) => {
        // With an area filter on, count the whole column (from the server), not just the visible cards.
        const counted = onlyArea ? (allAreas?.[status] || []).map((a) => ({ area: a })) : items;
        const wv = wipView(counted, limits?.[status], areas);
        const w = wv?.mode === "area" ? wv.areas.filter((x) => !onlyArea || x.area === onlyArea) : [];
        const anyOver = wv?.mode === "total" ? wv.over : w.some((x) => x.over);
        const isDone = status === doneStatus;
        const shown = isDone && !showAllDone ? items.slice(0, DONE_SHOWN) : items;
        return (
          <section
            key={status}
            aria-label={status}
            className={`column ${over === status ? "drop" : ""} ${anyOver ? "over" : ""}`}
            onDragOver={(e) => { if (dragId) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== status) setOver(status); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData("text/hq-item"); if (id) move(id, status); }}
          >
            <h2>
              {status}
              {wv?.mode !== "total" && <span className="count">{items.length}</span>}
              {wv?.mode === "total" && (
                <span className={`wip total ${wv.over ? "over" : wv.full ? "full" : ""}`} title={`Work-in-progress limit: ${wv.limit}`}
                  aria-label={`${wv.count} of ${wv.limit}${wv.over ? ", over the limit" : ""}`}>
                  {wv.mix.length > 0 && (
                    <span className="mix" aria-hidden="true">
                      {wv.mix.flatMap((m) => Array.from({ length: m.count }, (_, i) => <i key={`${m.area}${i}`} className={`dot a-${m.area}`} />))}
                    </span>
                  )}
                  {wv.count}/{wv.limit}
                </span>
              )}
              {w.length > 0 && (
                <span className="wips" role="list" aria-label="Work-in-progress limits per area">
                  {w.map((x) => (
                    <span key={x.area} role="listitem" className={`wip a-${x.area} ${x.over ? "over" : x.full ? "full" : ""}`}
                      title={`${AREA_LABEL[x.area]}: ${x.count} of ${x.limit}${x.over ? " (over the limit)" : ""}`}
                      aria-label={`${AREA_LABEL[x.area]} ${x.count} of ${x.limit}${x.over ? ", over the limit" : ""}`}>
                      {x.count}/{x.limit}
                    </span>
                  ))}
                </span>
              )}
            </h2>
            {anyOver && (
              <p className="wip-note">
                {wv?.mode === "total"
                  ? "Over the limit. Finish something before starting more."
                  : `Over the limit for ${w.filter((x) => x.over).map((x) => AREA_LABEL[x.area]).join(" and ")}. Finish something there before starting more.`}
              </p>
            )}
            {errors[status] && <p className="field-error column-error" role="alert">{errors[status]}</p>}
            {items.length === 0 && <p className="column-empty">{empty?.[status] || "Empty."}</p>}
            {shown.map((it) => (
              <article
                key={it.id}
                className={`card ${it.done ? "is-done" : ""} ${dragId === it.id ? "dragging" : ""} ${it.meta?.timer ? "timing" : ""}`}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData("text/hq-item", it.id); e.dataTransfer.effectAllowed = "move"; setDragId(it.id); }}
                onDragEnd={() => { setDragId(null); setOver(null); }}
              >
                <div className="card-top">
                  <Tape area={it.area} small />
                  <Prio p={it.priority} />
                  {it.number && <span className="num">#{it.number}</span>}
                </div>
                <h3 className="card-title"><TaskLink item={it} /></h3>
                <div className="card-foot">
                  <Due item={it} today={today} />
                  {(it.estimate != null || it.spent != null) && (
                    <span className="hours" title="Spent / estimate">
                      {it.spent != null ? `${it.spent}` : "0"}{it.estimate != null ? `/${it.estimate}` : ""}h
                    </span>
                  )}
                  <span className="card-actions">
                    {!it.done && <TimerButton item={it} compact />}
                    <select
                      className={`status s-${(it.status || "none").replace(/\s+/g, "-").toLowerCase()}`}
                      value={it.done ? doneStatus : it.status || ""}
                      aria-label={`Status of ${it.title}`}
                      onChange={(e) => move(it.id, e.target.value)}
                    >
                      {!it.status && !it.done && <option value="">No status</option>}
                      {statuses.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </span>
                </div>
              </article>
            ))}
            {isDone && items.length > DONE_SHOWN && (
              <button type="button" className="btn quiet small fold" aria-expanded={showAllDone} onClick={() => setShowAllDone(!showAllDone)}>
                {showAllDone ? "Show fewer" : `Show ${items.length - DONE_SHOWN} more`}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

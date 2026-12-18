"use client";
import { useState, useTransition } from "react";
import { sprintManyAction } from "@/app/actions";
import { Tape, Prio, TaskLink } from "@/components/ui";

/** "Suggested for this week": backlog tasks picked by suggestSprint(), each with why; add the checked ones at once. */
export default function SprintSuggestions({ picks, iterationId, label, intro }) {
  const [checked, setChecked] = useState(() => new Set(picks.map((p) => p.item.id)));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState(null);
  const n = picks.filter((p) => checked.has(p.item.id)).length;
  const toggle = (id) => setChecked((s) => { const t = new Set(s); t.has(id) ? t.delete(id) : t.add(id); return t; });
  return (
    <section className="suggest" aria-labelledby="suggest-title">
      <div className="suggest-head">
        <h2 id="suggest-title" className="section-title">Suggested for {label}</h2>
        <p className="muted small">{intro}</p>
      </div>
      <ul className="suggest-list">
        {picks.map((p) => (
          <li key={p.item.id} className={p.over ? "over" : ""}>
            <label className="suggest-check">
              <input type="checkbox" checked={checked.has(p.item.id)} onChange={() => toggle(p.item.id)}
                aria-label={`Suggest ${p.item.title}`} />
            </label>
            <span className="suggest-task"><Prio p={p.item.priority} /> <TaskLink item={p.item} /></span>
            <Tape area={p.item.area} small />
            <span className="suggest-h">{p.hours} h{p.guessed ? <span className="muted" title="No estimate yet: counted as 1 h"> ?</span> : ""}</span>
            <span className="suggest-why">{p.reasons.join(", ")}{p.over ? ". Over your usual week" : ""}</span>
          </li>
        ))}
      </ul>
      <p className="suggest-actions">
        <button className="btn primary" disabled={pending || n === 0}
          onClick={() => start(async () => {
            setMsg(null);
            const ids = picks.filter((p) => checked.has(p.item.id)).map((p) => p.item.id);
            const r = await sprintManyAction(ids, iterationId);
            setMsg(r?.error ? { error: r.error } : { ok: `Added ${r.moved} to ${label}.` });
          })}>
          {pending ? "Adding…" : `Add ${n} to ${label}`}
        </button>
        {msg?.error && <span className="field-error" role="alert">{msg.error}</span>}
        {msg?.ok && <span className="saved" role="status">{msg.ok}</span>}
      </p>
    </section>
  );
}

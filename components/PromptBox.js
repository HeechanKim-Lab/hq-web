"use client";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { parseAction, addAction, changeAction } from "@/app/actions";

const MAX_H = 240; // px; the box grows with the text up to this, then scrolls

function ArrowUp() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

const fmtD = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "none");

/** "In progress → Done", "Due Dec 17 → Dec 19", … for one change. */
function diffText(c) {
  const f = c.from, t = c.to, out = [];
  if (t.status) out.push(`${f.status} → ${t.status}`);
  if (t.due) out.push(`Due ${fmtD(f.due)} → ${fmtD(t.due)}`);
  if (t.time) out.push(`At ${t.time}`);
  if (t.estimate != null) out.push(`Estimate ${f.estimate ?? "–"} → ${t.estimate} h`);
  if (t.priority) out.push(`${f.priority || "–"} → ${t.priority}`);
  if (t.sprint) out.push(`Sprint → ${t.sprint.title.split(" · ")[0]}`);
  return out;
}

export default function PromptBox({ areas = [], ai = true }) {
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState(null);
  const [changes, setChanges] = useState([]); // changes to existing tasks, each with .on (checked)
  const [raw, setRaw] = useState("");
  const [msg, setMsg] = useState(null);
  const [pending, start] = useTransition();
  const ta = useRef(null);

  // "/" anywhere (outside a text field) jumps to the prompt, like most quick-add tools.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t.closest?.("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      ta.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Grow the textarea with its content.
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_H)}px`;
    el.style.overflowY = el.scrollHeight > MAX_H ? "auto" : "hidden";
  }, [text]);

  const send = () => {
    if (!text.trim() || pending) return;
    start(async () => {
      setMsg(null);
      const r = await parseAction(text);
      if (r.error) setMsg({ error: r.error });
      else { setDrafts(r.drafts || []); setChanges((r.changes || []).map((c) => ({ ...c, on: true }))); setRaw(r.raw || ""); }
    });
  };

  const close = () => { setDrafts(null); setChanges([]); setRaw(""); };

  // New tasks first, then the changes; one message for both.
  const apply = () => start(async () => {
    const out = { added: [], changed: [] };
    const toAdd = drafts.filter((d) => d.area !== "none");
    if (toAdd.length) {
      const r = await addAction(toAdd);
      out.added = r.added || [];
      if (r.error) { setMsg({ ...out, error: r.error }); return; }
    }
    const toChange = changes.filter((c) => c.on).map(({ id, number, to }) => ({ id, number, to }));
    if (toChange.length) {
      const r = await changeAction(toChange);
      out.changed = r.changed || [];
      if (r.error) { setMsg({ ...out, error: r.error }); return; }
    }
    setMsg(out);
    close();
    setText("");
  });

  const onKeyDown = (e) => {
    // Enter sends; Shift+Enter is a new line. Ignore Enter while composing Korean (IME).
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
    if (e.key === "Escape" && drafts && !pending) close();
  };

  const edit = (i, k, v) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  const hqCount = drafts?.filter((d) => d.area !== "none").length || 0;
  const chCount = changes.filter((c) => c.on).length;
  const applyLabel = [hqCount && `add ${hqCount} task${hqCount === 1 ? "" : "s"}`, chCount && `change ${chCount}`].filter(Boolean).join(", ");

  return (
    <div className="dock">
      <div className="dock-inner">
        {drafts && (
          <div className="drafts-panel">
            {drafts.length === 0 && changes.length === 0 && <p className="muted">No task or change found in that. Try saying what to do and when, or "#22 done".</p>}
            {changes.length > 0 && (
              <div className="changes" role="group" aria-label="Changes to existing tasks">
                {changes.map((c, i) => (
                  <label key={c.id} className={`change a-${c.area || "none"} ${c.on ? "" : "off"}`}>
                    <input type="checkbox" checked={c.on} aria-label={`Apply change to #${c.number}`}
                      onChange={() => setChanges(changes.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} />
                    <span className="change-task"><b>#{c.number}</b> {c.title}</span>
                    <span className="change-diff">{diffText(c).map((d) => <span key={d} className="diff">{d}</span>)}</span>
                  </label>
                ))}
              </div>
            )}
            {drafts.map((d, i) => (
              <div key={i} className={`draft a-${d.area} ${d.area === "none" ? "skipped" : ""}`}
                title={d.area === "none" ? "Doesn't fit an area, so it won't be added. Pick an area to add it." : undefined}>
                <input className="grow" value={d.title} aria-label="Title" maxLength={256} onChange={(e) => edit(i, "title", e.target.value)} />
                <select value={d.area} aria-label="Area" onChange={(e) => edit(i, "area", e.target.value)}>
                  {areas.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  <option value="none">Skip</option>
                </select>
                <input type="date" value={d.due} aria-label="Due date" onChange={(e) => edit(i, "due", e.target.value)} />
                <input type="time" value={d.time} aria-label="Time" onChange={(e) => edit(i, "time", e.target.value)} />
                <label className="est-in" title="Estimate in hours (also the block's length on Today)">
                  <input inputMode="decimal" value={d.estimate ?? ""} placeholder="–" aria-label="Estimate hours" size={3}
                    onChange={(e) => edit(i, "estimate", e.target.value.replace(/[^0-9.]/g, ""))} />
                  <span aria-hidden="true">h</span>
                </label>
                <select value={d.priority} aria-label="Priority" onChange={(e) => edit(i, "priority", e.target.value)}>
                  {["P0", "P1", "P2"].map((p) => <option key={p}>{p}</option>)}
                </select>
                {(d.type || d.proj || d.course) && (
                  <span className="muted small">{[d.type, d.proj, d.course].filter(Boolean).join(" · ")}</span>
                )}
                {d.assumptions && <span className="muted small full">{d.assumptions}</span>}
              </div>
            ))}
            <div className="draft-actions">
              <button className="btn primary" onClick={apply} disabled={pending || !applyLabel}>
                {pending ? "Saving…" : applyLabel ? applyLabel[0].toUpperCase() + applyLabel.slice(1) : "Add 0 tasks"}
              </button>
              <button className="btn quiet" onClick={close} disabled={pending}>Cancel</button>
              {raw && (
                <details className="raw">
                  <summary className="muted small">Gemini's answer</summary>
                  <pre>{(() => { try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; } })()}</pre>
                </details>
              )}
            </div>
          </div>
        )}

        {(msg?.added?.length > 0 || msg?.changed?.length > 0) && (
          <p className="dock-msg ok">
            {msg.added?.length > 0 && <>Added {msg.added.map((a) => <a key={a.number} href={a.url} target="_blank">#{a.number} </a>)}</>}
            {msg.changed?.length > 0 && <>Changed {msg.changed.map((n) => `#${n}`).join(" ")}</>}
          </p>
        )}
        {msg?.error && <p className="dock-msg error">{msg.error}</p>}

        <div className={`composer ${pending ? "busy" : ""}`} onClick={() => ta.current?.focus()}>
          <textarea
            ref={ta}
            rows={1}
            value={text}
            placeholder="Add or update tasks, e.g. Report draft Fri 2pm, or #22 done"
            aria-label="Describe tasks to add or change"
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button className="send" onClick={send} disabled={pending || !text.trim()} aria-label="Send" title="Send (Enter)">
            {pending && !drafts ? <span className="spinner" /> : <ArrowUp />}
          </button>
        </div>
        <p className="hint">
          Press / to start typing. Enter sends, Shift+Enter adds a line{ai ? "" : " (one task per line; \u201ctomorrow 3pm\u201d sets the date)"}.{" "}
          Shortcuts: p0, p1{areas.map(([k]) => `, #${k}`).join("")}, and &ldquo;#22 done&rdquo; to change a task.
        </p>
      </div>
    </div>
  );
}

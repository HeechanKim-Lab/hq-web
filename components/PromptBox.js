"use client";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { parseAction, addAction } from "@/app/actions";

const MAX_H = 240; // px; the box grows with the text up to this, then scrolls

function ArrowUp() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

export default function PromptBox({ areas = [], ai = true }) {
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState(null);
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
      else { setDrafts(r.drafts); setRaw(r.raw || ""); }
    });
  };

  const add = () => start(async () => {
    const r = await addAction(drafts.filter((d) => d.area !== "none"));
    setMsg(r.error ? { error: r.error, added: r.added } : { added: r.added });
    if (!r.error) { setDrafts(null); setRaw(""); setText(""); }
  });

  const onKeyDown = (e) => {
    // Enter sends; Shift+Enter is a new line. Ignore Enter while composing Korean (IME).
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
    if (e.key === "Escape" && drafts && !pending) { setDrafts(null); setRaw(""); }
  };

  const edit = (i, k, v) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  const hqCount = drafts?.filter((d) => d.area !== "none").length || 0;

  return (
    <div className="dock">
      <div className="dock-inner">
        {drafts && (
          <div className="drafts-panel">
            {drafts.length === 0 && <p className="muted">Gemini found no task in that. Try saying what to do and when.</p>}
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
              <button className="btn primary" onClick={add} disabled={pending || hqCount === 0}>{pending ? "Adding…" : `Add ${hqCount} task${hqCount === 1 ? "" : "s"}`}</button>
              <button className="btn quiet" onClick={() => { setDrafts(null); setRaw(""); }} disabled={pending}>Cancel</button>
              {raw && (
                <details className="raw">
                  <summary className="muted small">Gemini's answer</summary>
                  <pre>{(() => { try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; } })()}</pre>
                </details>
              )}
            </div>
          </div>
        )}

        {msg?.added?.length > 0 && (
          <p className="dock-msg ok">Added {msg.added.map((a) => <a key={a.number} href={a.url} target="_blank">#{a.number} </a>)}</p>
        )}
        {msg?.error && <p className="dock-msg error">{msg.error}</p>}

        <div className={`composer ${pending ? "busy" : ""}`} onClick={() => ta.current?.focus()}>
          <textarea
            ref={ta}
            rows={1}
            value={text}
            placeholder="Add a task, e.g. Report draft Fri 2pm"
            aria-label="Describe tasks to add"
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button className="send" onClick={send} disabled={pending || !text.trim()} aria-label="Send" title="Send (Enter)">
            {pending && !drafts ? <span className="spinner" /> : <ArrowUp />}
          </button>
        </div>
        <p className="hint">
          Press / to start typing. {ai ? "Enter sends, Shift+Enter adds a line." : "Enter adds one task; \u201ctomorrow 3pm\u201d sets its date."}{" "}
          Shortcuts: p0, p1{areas.map(([k]) => `, #${k}`).join("")}
        </p>
      </div>
    </div>
  );
}

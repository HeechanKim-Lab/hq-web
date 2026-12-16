"use client";
import { useActionState, useEffect, useState } from "react";
import { setupAction } from "./actions";

const COLORS = ["BLUE", "PURPLE", "GREEN", "ORANGE", "RED", "PINK", "YELLOW", "GRAY"];
const START = [
  { name: "Work", color: "BLUE", description: "Job, projects, research" },
  { name: "Study", color: "PURPLE", description: "Classes, exams, reading" },
  { name: "Life", color: "GREEN", description: "Health, home, people, errands" },
  { name: "", color: "ORANGE", description: "" },
  { name: "", color: "PINK", description: "" },
];
const swatch = (c) => ({ "--c": `var(--c-${c.toLowerCase()})`, "--t": `color-mix(in srgb, var(--c-${c.toLowerCase()}) 14%, var(--surface))` });

/** The first-run form. `fresh` = no settings yet, so ask for areas, time zone and week start. */
export default function SetupForm({ fresh, repoName, willCreateRepo }) {
  const [state, action, pending] = useActionState(setupAction, null);
  const [rows, setRows] = useState(START);
  const [tz, setTz] = useState("UTC");
  useEffect(() => {
    try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"); } catch { /* keep UTC */ }
  }, []);

  if (state?.log) {
    return (
      <section className="panel" aria-live="polite">
        <h2>Your board is ready</h2>
        <ul className="setup-log">{state.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        <p>
          One more thing on GitHub, if you like: in the project&apos;s <b>Workflows</b>, turn on <i>Item closed</i> and
          <i> Auto-close issue</i> so the board and issues stay in step when you work on GitHub directly.
        </p>
        <p><a className="btn primary" href="/today">Open HQ</a> {state.url && <a className="subtle-link" href={state.url} target="_blank" rel="noreferrer">See the project on GitHub</a>}</p>
      </section>
    );
  }

  return (
    <form action={action} className="setup">
      {fresh && (
        <>
          <section className="panel">
            <h2>Areas</h2>
            <p>Every task belongs to one area, and each area gets its own colour and its own calendar feed. Leave a row empty to skip it. You can rename them later in <code>hq.config.json</code>.</p>
            <div className="area-rows">
              {rows.map((r, i) => (
                <div className="area-row" key={i}>
                  <label className="sr-only" htmlFor={`an${i}`}>Area {i + 1} name</label>
                  <input id={`an${i}`} name={`area_name_${i}`} value={r.name} placeholder={`Area ${i + 1}`} maxLength={40}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  <label className="sr-only" htmlFor={`ac${i}`}>Area {i + 1} colour</label>
                  <select id={`ac${i}`} name={`area_color_${i}`} value={r.color} className="swatch" style={swatch(r.color)}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))}>
                    {COLORS.map((c) => <option key={c} value={c}>{c[0] + c.slice(1).toLowerCase()}</option>)}
                  </select>
                  <label className="sr-only" htmlFor={`ad${i}`}>Area {i + 1} description</label>
                  <input id={`ad${i}`} className="desc" name={`area_desc_${i}`} value={r.description} placeholder="What goes here (helps the AI sort tasks)" maxLength={100}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />
                </div>
              ))}
            </div>
            <p className="tapes-preview" aria-hidden="true">
              {rows.filter((r) => r.name.trim()).map((r, i) => <span key={i} className="tape" style={swatch(r.color)}>{r.name}</span>)}
            </p>
          </section>
          <section className="panel">
            <h2>Time</h2>
            <div className="form-grid">
              <label className="form-row"><span>Time zone</span>
                <input name="timezone" value={tz} onChange={(e) => setTz(e.target.value)} placeholder="Asia/Seoul" required />
              </label>
              <label className="form-row"><span>Weeks in the calendar start on</span>
                <select name="week_start" defaultValue="0"><option value="0">Sunday</option><option value="1">Monday</option></select>
              </label>
            </div>
            <p className="muted small">Sprints are one week long, Monday to Sunday.</p>
          </section>
        </>
      )}
      <section className="panel">
        <h2>{fresh ? "Create the board" : "Finish the board"}</h2>
        <ol className="steps">
          {willCreateRepo && <li>A new <b>private</b> repository, <code>{repoName}</code>, to hold your tasks as issues.</li>}
          {fresh && <li><code>hq.config.json</code> in that repository, with the settings above.</li>}
          <li>A GitHub Project named HQ with the fields HQ uses: Status, Area, Priority, Start, Due, Estimate, Spent and weekly sprints.</li>
          <li>Labels for your areas.</li>
        </ol>
        {state?.error && <p className="error" role="alert">{state.error}</p>}
        <p><button className="btn primary" disabled={pending}>{pending ? "Setting up… (about 20 seconds)" : fresh ? "Create my board" : "Finish setup"}</button></p>
      </section>
    </form>
  );
}

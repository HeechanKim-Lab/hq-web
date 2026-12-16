"use client";
import { useActionState, useState, useTransition } from "react";
import { saveSettings, repairBoard } from "./actions";

export function SettingsForm({ timezone, weekStart, wip, wipPerArea, calendars }) {
  const [state, action, pending] = useActionState(saveSettings, null);
  return (
    <form action={action} className="panel">
      <h2>Preferences</h2>
      <div className="form-grid">
        <label className="form-row"><span>Time zone</span>
          <input name="timezone" defaultValue={timezone} required />
        </label>
        <label className="form-row"><span>Weeks in the calendar start on</span>
          <select name="week_start" defaultValue={String(weekStart)}><option value="0">Sunday</option><option value="1">Monday</option></select>
        </label>
        <label className="form-row"><span>In-progress limit</span>
          {wipPerArea
            ? <input value="Set per area in hq.config.json" disabled />
            : <input name="wip" inputMode="numeric" defaultValue={wip ?? ""} placeholder="None" />}
        </label>
      </div>
      <label className="form-row"><span>Your calendars (one link per line)</span>
        <textarea name="calendars" className="links" defaultValue={calendars.join("\n")}
          placeholder={"webcal://p01-caldav.icloud.com/published/2/…\nhttps://calendar.google.com/calendar/ical/…/basic.ics"} />
      </label>
      <p className="muted small">
        Events from these show on Today and in Calendar, read-only. Apple Calendar: share a calendar as <i>Public Calendar</i> and copy its link.
        Google Calendar: <i>Settings → your calendar → Secret address in iCal format</i>. Outlook: <i>Publish a calendar → ICS</i>.
        The links are saved in <code>hq.config.json</code> in your private repository, so anyone who can read that repository can see them.
      </p>
      {state?.error && <p className="error" role="alert">{state.error}</p>}
      <p><button className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save"}</button> {state?.ok && <span className="saved" role="status">Saved</span>}</p>
    </form>
  );
}

export function RepairButton() {
  const [res, setRes] = useState(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <button className="btn" disabled={pending} onClick={() => start(async () => setRes(await repairBoard()))}>
        {pending ? "Checking…" : "Repair board"}
      </button>
      {res?.error && <p className="error" role="alert">{res.error}</p>}
      {res?.log && <ul className="setup-log">{res.log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
}

export function CopyField({ value, label }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} />
      <button type="button" className="btn small" onClick={async () => {
        try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* select instead */ }
      }}>{done ? "Copied" : "Copy"}</button>
    </>
  );
}

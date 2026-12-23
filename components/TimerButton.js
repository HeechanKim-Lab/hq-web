"use client";
import { useEffect, useState, useTransition } from "react";
import { timerAction } from "@/app/actions";

function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

/** Start/stop time tracking on a task. Only one timer runs at a time; starting another stops this one. */
export default function TimerButton({ item, compact = false }) {
  const startedAt = item.meta?.timer ? Date.parse(item.meta.timer) : null;
  const [running, setRunning] = useState(!!startedAt);
  const [since, setSince] = useState(startedAt);
  const [now, setNow] = useState(null); // set after mount, so server and browser render the same text
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();

  // The server saves the moment you pressed ▶ (sent along below), so its time and the clock here agree.
  // If the two still differ by a little (an older server), keep the earlier one so the clock never jumps back.
  useEffect(() => {
    setRunning(!!startedAt);
    setSince((s) => (startedAt && s && Math.abs(startedAt - s) < 120_000 ? Math.min(s, startedAt) : startedAt));
  }, [startedAt]);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  if (!item.number || item.done) return null;
  const toggle = () => {
    setMsg("");
    const next = !running;
    // Show the change at once. (State set inside a transition would only appear when GitHub has answered.)
    const at = Date.now();
    setRunning(next); setSince(next ? at : null);
    start(async () => {
      const r = await timerAction(item.id, next, at);
      if (r?.error) { setRunning(!next); setSince(startedAt); setMsg(r.error); }
      else if (!next && r?.capped) setMsg("Counted 12 h: the timer ran longer than that.");
    });
  };

  return (
    <span className="control">
      <button
        type="button"
        className={`timer ${running ? "on" : ""} ${compact ? "compact" : ""}`}
        onClick={toggle}
        disabled={pending}
        aria-pressed={running}
        aria-label={running ? `Stop timer for ${item.title}` : `Start timer for ${item.title}`}
        title={running ? "Stop and log the time" : "Start a timer (stops any other)"}
      >
        <span className="timer-icon" aria-hidden="true">{running ? "■" : "▶"}</span>
        {running ? <span className="timer-clock">{now == null ? "–:––" : clock(now - (since || now))}</span> : !compact && <span>Start</span>}
      </button>
      {msg && <span className="field-error" role="alert">{msg}</span>}
    </span>
  );
}

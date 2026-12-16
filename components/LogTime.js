"use client";
import { useState, useTransition } from "react";
import { addTimeAction } from "@/app/actions";

/** Log hours by hand when you forgot the timer ("1.5"), or correct a mistake ("-0.5"). Counts for today. */
export default function LogTime({ item }) {
  const [v, setV] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  if (!item.number) return null;
  // Enter saves and then blur would save again: clear the box first so each entry is sent once.
  const save = () => {
    const value = v.trim();
    if (!value || pending) return;
    setV("");
    start(async () => {
      setMsg("");
      const r = await addTimeAction(item.id, value);
      if (r?.error) { setMsg(r.error); setV(value); }
    });
  };
  return (
    <span className="control">
      <input
        className="logtime"
        inputMode="decimal"
        placeholder="+h"
        value={v}
        disabled={pending}
        aria-label={`Log hours worked today on ${item.title}`}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setV(""); }}
        onBlur={save}
      />
      {msg && <span className="field-error" role="alert">{msg}</span>}
    </span>
  );
}

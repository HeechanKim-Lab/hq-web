"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { estimateAction, sprintAction } from "@/app/actions";

export function EstimateInput({ item }) {
  const saved = item.estimate ?? "";
  const [v, setV] = useState(saved);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const focused = useRef(false);

  // Follow the server's value when it changes (e.g. edited elsewhere), unless you're typing.
  useEffect(() => { if (!focused.current) setV(saved); }, [saved]);

  const save = () => {
    focused.current = false;
    if (String(v) === String(saved)) return;
    start(async () => {
      setError("");
      const r = await estimateAction(item.id, v === "" ? "" : v, item.number ?? null);
      if (r?.error) { setError(r.error); setV(saved); }
      else if (r?.hours != null) setV(r.hours);
    });
  };

  return (
    <span className="control">
      <span className="est-wrap">
        <input
          className="est"
          type="number"
          inputMode="decimal"
          min="0"
          max="200"
          step="0.25"
          placeholder="–"
          value={v}
          disabled={pending}
          aria-label={`Estimate in hours for ${item.title}`}
          onFocus={() => { focused.current = true; }}
          onChange={(e) => setV(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") { setV(saved); focused.current = false; e.currentTarget.blur(); }
          }}
        />
        <span className="unit" aria-hidden="true">h</span>
      </span>
      {error && <span className="field-error" role="alert">{error}</span>}
    </span>
  );
}

export function MoveToSprint({ item, iterationId, label }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="control">
      <button
        className="btn quiet small"
        disabled={pending}
        onClick={() => start(async () => {
          setError("");
          const r = await sprintAction(item.id, iterationId);
          if (r?.error) setError(r.error);
        })}
      >
        {pending ? "Moving…" : label}
      </button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </span>
  );
}

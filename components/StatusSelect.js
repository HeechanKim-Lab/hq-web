"use client";
import { useOptimistic, useState, useTransition } from "react";
import { statusAction } from "@/app/actions";

/** Status dropdown: changes show at once, and roll back with a message if GitHub refuses. */
export default function StatusSelect({ item, statuses }) {
  const [pending, start] = useTransition();
  const [status, setOptimistic] = useOptimistic(item.status || "");
  const [error, setError] = useState("");
  const change = (value) => start(async () => {
    setError("");
    setOptimistic(value);
    const r = await statusAction(item.id, item.number, value);
    if (r?.error) setError(r.error);
  });
  return (
    <span className="control">
      <select
        className={`status s-${(status || "none").replace(/\s+/g, "-").toLowerCase()}`}
        value={status}
        disabled={pending}
        aria-label={`Status of ${item.title}`}
        aria-busy={pending}
        onChange={(e) => change(e.target.value)}
      >
        {!item.status && <option value="">No status</option>}
        {statuses.map((s) => <option key={s}>{s}</option>)}
      </select>
      {error && <span className="field-error" role="alert">{error}</span>}
    </span>
  );
}

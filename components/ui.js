import Link from "next/link";
import { dueLabel } from "@/lib/core";

export { Tape } from "./Areas";

export function Prio({ p }) {
  if (!p || p === "P2") return null;
  return <span className={`prio ${p}`} title={p === "P0" ? "Blocking, or due within 2 days" : "This week"}>{p}</span>;
}

export function Due({ item, today }) {
  const { text, tone } = dueLabel(item.due, today, item.done);
  if (!text) return null;
  return (
    <span className={`due ${tone}`} title={item.due}>
      {text}{item.meta?.time ? ` ${item.meta.time}` : ""}
    </span>
  );
}

export function TaskLink({ item }) {
  return item.url
    ? <a href={item.url} target="_blank" rel="noreferrer" className={`task-link ${item.done ? "done-title" : ""}`}>{item.title}</a>
    : <span className={item.done ? "done-title" : ""}>{item.title}</span>;
}

export function fmtDate(iso, withWeekday = true) {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withWeekday ? { weekday: "short" } : {}), timeZone: "UTC" });
}

/** Segmented area filter; keeps other query params (e.g. the calendar month). */
export function AreaFilter({ path, params = {}, current, areas = {} }) {
  const opts = [["", "All"], ...Object.entries(areas).map(([k, a]) => [k, a.option])];
  const href = (k) => {
    const q = new URLSearchParams({ ...params, ...(k ? { area: k } : {}) });
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <nav className="segmented" aria-label="Filter by area">
      {opts.map(([k, l]) => (
        <Link key={k || "all"} href={href(k)} className={(current || "") === k ? "on" : ""} aria-current={(current || "") === k ? "true" : undefined}>
          {k && <i className={`dot a-${k}`} aria-hidden="true" />}{l}
        </Link>
      ))}
    </nav>
  );
}

export function Empty({ children }) {
  return <p className="empty">{children}</p>;
}

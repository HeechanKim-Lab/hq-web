// Burn-up chart for one sprint (server-rendered SVG, no chart library).
// Lines: scope (planned hours), spent (hours worked, from the timer: the main line), done (estimates of finished tasks).
import { fmtDate } from "@/components/ui";

const W = 640, H = 220, PAD = { l: 36, r: 14, t: 14, b: 28 };

export default function BurnUp({ data, today }) {
  const { points, scope } = data;
  const maxY = Math.max(scope, ...points.map((p) => Math.max(p.done ?? 0, p.spent ?? 0)), 1);
  const niceMax = Math.ceil(maxY / 2) * 2;
  const x = (i) => PAD.l + (i * (W - PAD.l - PAD.r)) / Math.max(points.length - 1, 1);
  const y = (v) => H - PAD.b - (v / niceMax) * (H - PAD.t - PAD.b);
  const path = (key) => points.map((p, i) => (p[key] == null ? null : `${x(i)},${y(p[key])}`)).filter(Boolean).join(" ");
  const ticks = [0, niceMax / 2, niceMax];
  const ti = points.findIndex((p) => p.day === today);
  const last = [...points].reverse().find((p) => p.done != null);
  const summary = last
    ? `Planned ${scope} h. By ${fmtDate(last.day, false)}: ${last.spent} h worked, ${last.done} h of tasks finished.`
    : `Planned ${scope} h. The sprint hasn't started yet.`;

  return (
    <figure className="burnup">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Burn-up chart. ${summary}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" className="tick">{t}</text>
          </g>
        ))}
        {points.map((p, i) => (
          <text key={p.day} x={x(i)} y={H - 8} textAnchor="middle" className={`tick ${p.day === today ? "now" : ""}`}>
            {new Date(`${p.day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}
          </text>
        ))}
        {ti >= 0 && <line x1={x(ti)} x2={x(ti)} y1={PAD.t} y2={H - PAD.b} className="today-line" />}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(scope)} y2={y(scope)} className="scope" />
        <polyline points={path("done")} className="done" />
        <polyline points={path("spent")} className="spent" />
        {points.map((p, i) => p.spent != null && <circle key={p.day} cx={x(i)} cy={y(p.spent)} r="3" className="spent-dot" />)}
      </svg>
      <figcaption>
        <span><i className="key scope" />Planned</span>
        <span><i className="key spent" />Worked (timer)</span>
        <span><i className="key done" />Tasks finished (their estimates)</span>
        <span className="muted">{summary}</span>
      </figcaption>
    </figure>
  );
}

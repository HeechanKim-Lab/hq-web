import Link from "next/link";
import { loadBoard } from "@/lib/load";
import { todayISO } from "@/lib/hq";
import { sprintView, burnup, estimateAccuracy, suggestSprint } from "@/lib/core";
import SprintSuggestions from "@/components/SprintSuggestions";
import BurnUp from "@/components/BurnUp";
import TimerButton from "@/components/TimerButton";
import LogTime from "@/components/LogTime";
import StatusSelect from "@/components/StatusSelect";
import { EstimateInput, MoveToSprint } from "@/components/SprintControls";
import { Tape, Prio, Due, TaskLink, fmtDate, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sprint" };

const h = (n) => `${Math.round(n * 10) / 10}`;

export default async function Sprint({ searchParams }) {
  const { s: sParam } = await searchParams;
  const { project, items, cfg } = await loadBoard();
  const today = todayISO(cfg);
  const label = (k) => cfg.areas[k]?.option || k;
  const v = sprintView(items, project.iterations, { sprintId: sParam, today, areas: cfg.areas });
  if (!v.sprint) {
    return <Empty>The board has no sprints yet. Open <a href="/settings">Settings</a> and press Repair board, or add iterations to its Sprint field on GitHub.</Empty>;
  }
  const week = v.sprint.title.match(/W(\d+)/) ? String(Number(v.sprint.title.match(/W(\d+)/)[1])) : null; // "W01" → "1"
  const scale = Math.max(v.planned, v.prevFinished || 0, 1);
  const chart = burnup(items, v.sprint, today, cfg.timezone);
  const CAP = cfg.sprint?.capacity_h;
  const worked = chart.points.filter((p) => p.spent != null).at(-1)?.spent ?? 0;
  const acc = estimateAccuracy(v.done);
  // Suggestions from the backlog for this week or a later one: as many estimated hours as last week finished
  // (or the configured default), always including overdue, due-this-sprint and P0 tasks.
  const capacity = v.prevFinished > 0 ? v.prevFinished : Number(CAP) || 10;
  const sugg = v.sprint.startDate >= (v.current?.startDate || today) ? suggestSprint(v, { capacity, today }) : null;

  return (
    <>
      <section className="sprint-head">
        <div className="sprint-title">
          <h1><span className="week-word">Week</span> <span className="week-num">{week || v.sprint.title}</span></h1>
          <p className="sprint-dates">
            {fmtDate(v.sprint.startDate)} – {fmtDate(v.end)}{v.isCurrent && <span className="now-pill">This week</span>}
          </p>
          <nav className="sprint-nav" aria-label="Other sprints">
            {v.prev ? <Link href={`/sprint?s=${v.prev.id}`} rel="prev">Previous</Link> : <span />}
            {!v.isCurrent && v.current && <Link href="/sprint">This week</Link>}
            {v.next && <Link href={`/sprint?s=${v.next.id}`} rel="next">Next</Link>}
          </nav>
        </div>

        <div className="hours-panel">
          <p className="hours-big"><b>{h(worked)}</b><span> h worked</span></p>
          <p className="hours-sub"><b>{h(v.finished)}</b> of {h(v.planned)} h of planned tasks finished</p>
          <div className="tapebar" role="img" aria-label={`Planned hours by area: ${v.byArea.map((a) => `${label(a.area)} ${a.done} of ${a.planned}`).join(", ")}`}>
            {v.byArea.filter((a) => a.planned > 0).map((a) => (
              <span key={a.area} className={`seg a-${a.area}`} style={{ flexGrow: a.planned }}>
                <span className="fill" style={{ width: `${(a.done / a.planned) * 100}%` }} />
              </span>
            ))}
            {v.planned === 0 && <span className="seg none" style={{ flexGrow: 1 }} />}
          </div>
          <ul className="area-legend">
            {v.byArea.map((a) => (
              <li key={a.area}><i className={`dot a-${a.area}`} aria-hidden="true" />{label(a.area)} <b>{h(a.done)}</b>/{h(a.planned)} h</li>
            ))}
          </ul>
          {acc && (
            <p className="accuracy">
              Finished tasks took <b>{Math.round(acc.ratio * 100)}%</b> of their estimates ({h(acc.spent)} h for {h(acc.estimate)} h).
              {acc.n >= 2 && acc.ratio < 0.8 && " You tend to estimate high."}
              {acc.n >= 2 && acc.ratio > 1.25 && " Tasks take longer than you plan."}
            </p>
          )}
          {v.prevFinished != null && (
            <p className="capacity">
              Last week you finished <b>{h(v.prevFinished)} h</b>.
              {v.planned > v.prevFinished * 1.25 && v.prevFinished > 0 && " This week's plan is well above that."}
              <span className="capacity-bar" aria-hidden="true">
                <span style={{ width: `${(v.prevFinished / scale) * 100}%` }} />
              </span>
            </p>
          )}
        </div>
      </section>

      <BurnUp data={chart} today={today} />

      {v.missingEstimate > 0 && (
        <p className="notice">{v.missingEstimate} open task{v.missingEstimate > 1 ? "s have" : " has"} no estimate yet. Add hours while you plan.</p>
      )}

      <h2 className="section-title">In this sprint <span className="count">{v.inSprint.length}</span></h2>
      {v.inSprint.length === 0 ? (
        <Empty>Nothing planned for this week. Pull tasks in from the backlog below.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="tasks">
            <thead><tr><th>Task</th><th>Area</th><th>Due</th><th className="num-col">Estimate</th><th>Worked</th><th>Status</th></tr></thead>
            <tbody>
              {[...v.open, ...v.done].map((it) => (
                <tr key={it.id} className={it.done ? "is-done" : ""}>
                  <td className="task-cell"><Prio p={it.priority} /> <TaskLink item={it} /></td>
                  <td><Tape area={it.area} small /></td>
                  <td><Due item={it} today={today} /></td>
                  <td className="num-col"><EstimateInput item={it} /></td>
                  <td className="worked-cell"><div className="worked-grid"><span className="worked-h">{it.spent != null ? `${it.spent} h` : "–"}</span>{!it.done && <><TimerButton item={it} compact /><LogTime item={it} /></>}</div></td>
                  <td><StatusSelect item={it} statuses={cfg.statuses} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sugg && sugg.picks.length > 0 && (
        <SprintSuggestions
          key={v.sprint.id + sugg.picks.map((p) => p.item.id).join()}
          picks={sugg.picks.map((p) => ({ item: { id: p.item.id, number: p.item.number, title: p.item.title, url: p.item.url, area: p.item.area, priority: p.item.priority }, hours: p.hours, guessed: p.guessed, reasons: p.reasons, over: p.over }))}
          iterationId={v.sprint.id}
          label={v.isCurrent ? "this week" : `week ${week || ""}`}
          intro={v.prevFinished > 0
            ? `Last week you finished ${h(v.prevFinished)} h of tasks; this week has ${h(v.planned)} h planned, so about ${h(sugg.room)} h more fits. Overdue, due-this-week and P0 tasks are suggested anyway.`
            : `About ${h(capacity)} h of tasks fit a week; ${h(sugg.room)} h are still free. Overdue, due-this-week and P0 tasks are suggested anyway.`}
        />
      )}

      <h2 className="section-title">Backlog and leftovers <span className="count">{v.candidates.length}</span></h2>
      {v.candidates.length === 0 ? (
        <Empty>No open tasks outside this sprint.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="tasks">
            <thead><tr><th>Task</th><th>Area</th><th>Due</th><th>From</th><th /></tr></thead>
            <tbody>
              {v.candidates.map((it) => (
                <tr key={it.id}>
                  <td className="task-cell"><Prio p={it.priority} /> <TaskLink item={it} /></td>
                  <td><Tape area={it.area} small /></td>
                  <td><Due item={it} today={today} /></td>
                  <td className="muted">{it.sprint?.title || "Backlog"}</td>
                  <td className="action-col"><MoveToSprint item={it} iterationId={v.sprint.id} label={v.isCurrent ? "Add to this week" : `Add to week ${week || ""}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

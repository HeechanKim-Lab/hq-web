import { loadBoard } from "@/lib/load";
import { todayISO, addDays } from "@/lib/hq";
import { boardColumns } from "@/lib/core";
import BoardView from "@/components/BoardView";
import { AreaFilter } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Board" };


export default async function Board({ searchParams }) {
  let { area } = await searchParams;
  const { project, items, cfg } = await loadBoard();
  const STATUSES = cfg.statuses;
  const ST = cfg.status_roles;
  const EMPTY = {
    [ST.todo]: "Nothing waiting. Add a task below.",
    [ST.doing]: "Nothing in progress. Drag a task here to start it.",
    ...(ST.waiting ? { [ST.waiting]: "Nothing waiting on someone else." } : {}),
    [ST.done]: "Tasks you finish in the last two weeks show up here.",
  };
  if (area && !Object.hasOwn(cfg.areas, area)) area = undefined;
  const today = todayISO(cfg);
  const columns = boardColumns(items, { statuses: STATUSES, doneStatus: ST.done, todoStatus: ST.todo, area, today });
  const scoped = items.filter((it) => it.area && (!area || it.area === area));
  const open = scoped.filter((it) => !it.done);
  const doing = open.filter((it) => it.status === ST.doing).length;
  const late = open.filter((it) => it.due && it.due < today).length;
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const doneWeek = scoped.filter((it) => it.done && (it.closedAt || "").slice(0, 10) >= monday).length;
  const allAreas = area
    ? Object.fromEntries(boardColumns(items, { statuses: STATUSES, doneStatus: ST.done, todoStatus: ST.todo, today }).map((c) => [c.status, c.items.map((i) => i.area)]))
    : null;

  return (
    <>
      <div className="page-head">
        <h1>Board</h1>
        <AreaFilter path="/" params={{}} current={area} areas={cfg.areas} />
        {project.url && <a className="subtle-link" href={project.url} target="_blank" rel="noreferrer">Open on GitHub</a>}
        <p className="lede">
          <b>{open.length} open</b>, {doing} in progress
          {late > 0 ? <>, <span className="late">{late} overdue</span></> : ""}.
          {doneWeek > 0 && <> {doneWeek} finished this week.</>}
        </p>
      </div>
      <BoardView columns={columns} statuses={STATUSES} limits={cfg.wip_limits || {}} areas={cfg.areas} area={area} allAreas={allAreas} doneStatus={ST.done} today={today} empty={EMPTY} />
    </>
  );
}

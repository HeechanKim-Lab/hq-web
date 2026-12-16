import { loadBoard } from "@/lib/load";
import { todayISO, addDays } from "@/lib/hq";
import { mondayOf } from "@/lib/core";
import { TaskLink, AreaFilter, Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Roadmap" };

const WEEKS = 10;

export default async function Roadmap({ searchParams }) {
  let { area } = await searchParams;
  const { project, items, cfg } = await loadBoard();
  if (area && !Object.hasOwn(cfg.areas, area)) area = undefined;
  const today = todayISO(cfg);
  const order = Object.keys(cfg.areas);
  const from = addDays(mondayOf(today), -7); // start at last week's Monday
  const days = WEEKS * 7;
  const to = addDays(from, days - 1);
  const idx = (iso) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);

  const rows = items
    .filter((it) => it.due && it.area && (!area || it.area === area))
    .map((it) => ({ ...it, s: it.start && it.start <= it.due ? it.start : it.due }))
    .filter((it) => it.due >= from && it.s <= to)
    .sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area) || a.s.localeCompare(b.s));

  const weeks = Array.from({ length: WEEKS }, (_, w) => addDays(from, w * 7));
  const sprintTitle = (iso) => project.iterations.find((i) => i.startDate === iso)?.title;
  let lastArea = null;
  let row = 1;

  return (
    <>
      <div className="page-head">
        <h1>Roadmap</h1>
        <AreaFilter path="/roadmap" current={area} areas={cfg.areas} />
        <span className="subtle">Bars run from Start to Due</span>
      </div>
      {rows.length === 0 ? (
        <Empty>No dated tasks between {from} and {to}. Give tasks a due date (and a start date for longer work) to see them here.</Empty>
      ) : (
        <div className="roadmap-scroll">
          <div className="roadmap" style={{ gridTemplateColumns: `minmax(200px, 24%) repeat(${days}, minmax(9px, 1fr))` }}>
            {weeks.map((w) => (
              <div key={w} className={`rm-week ${w <= today && today < addDays(w, 7) ? "this" : ""}`} style={{ gridColumn: `${idx(w) + 2} / span 7`, gridRow: 1 }}>
                {sprintTitle(w) || w.slice(5)}
              </div>
            ))}
            {rows.flatMap((it) => {
              const out = [];
              if (it.area !== lastArea) {
                lastArea = it.area;
                row += 1;
                out.push(<div key={`h-${it.area}`} className={`rm-group a-${it.area}`} style={{ gridColumn: "1 / -1", gridRow: row }}>{cfg.areas[it.area]?.option}</div>);
              }
              row += 1;
              const a = Math.max(idx(it.s), 0) + 2;
              const b = Math.min(idx(it.due), days - 1) + 3;
              out.push(
                <div key={`l-${it.id}`} className="rm-label" style={{ gridColumn: 1, gridRow: row }}><TaskLink item={it} /></div>,
                <div key={`b-${it.id}`} className={`rm-bar a-${it.area} ${it.done ? "is-done" : ""}`} style={{ gridColumn: `${a} / ${b}`, gridRow: row }} title={`${it.title}: ${it.s} → ${it.due}`} />,
              );
              return out;
            })}
            <div className="rm-today" style={{ gridColumn: `${idx(today) + 2}`, gridRow: `2 / ${row + 1}` }} title="Today" />
          </div>
        </div>
      )}
    </>
  );
}

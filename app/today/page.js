import { loadBoard } from "@/lib/load";
import { todayISO } from "@/lib/hq";
import { todayPlan, sprintFor, minutes, blockMinutes, timeIn, hm, workedOn } from "@/lib/core";
import { appleEvents, appleConfigured } from "@/lib/apple";
import TodayPlanner from "@/components/TodayPlanner";
import AppleToggle from "@/components/AppleToggle";
import { showApple } from "@/lib/prefs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Today" };

export default async function Today() {
  const { project, items, cfg } = await loadBoard();
  const today = todayISO(cfg);
  const current = sprintFor(project.iterations, today);
  const plan = todayPlan(items, today, current?.id);
  const appleOn = await showApple();
  const apple = appleOn ? await appleEvents(cfg, today, today) : { events: [], error: "" };
  const nowMin = minutes(timeIn(cfg.timezone));
  const blocks = plan.scheduled.filter((t) => !t.done);
  const plannedH = Math.round(blocks.reduce((s, t) => s + (t.endMin - t.startMin), 0) / 6) / 10;
  const next = blocks.find((t) => t.endMin > nowMin);
  const late = plan.queue.filter((t) => t.due && t.due < today).length;

  // Only what the client needs, so the page stays small.
  const slim = (it) => ({
    id: it.id, number: it.number, title: it.title, url: it.url, area: it.area, priority: it.priority, status: it.status,
    due: it.due, done: it.done, estimate: it.estimate, spent: it.spent, meta: it.meta,
    startMin: it.meta?.time ? minutes(it.meta.time) : null, lenMin: blockMinutes(it),
  });

  return (
    <>
      <div className="page-head">
        <h1>Today</h1>
        {appleConfigured(cfg) && <AppleToggle on={appleOn} />}
        <span className="subtle-link drag-hint">Drag tasks onto the day. Blocks also show in your calendar feeds.</span>
        <p className="lede">
          {blocks.length === 0
            ? <>Nothing on the timeline yet. Drag a task onto it, or give one a time.</>
            : <><b>{blocks.length} block{blocks.length > 1 ? "s" : ""}</b> planned, <b>{plannedH} h</b>.{" "}
                {next ? <>Next: <b>{next.title}</b> at {hm(next.startMin)}.</> : "All blocks for today are behind you."}</>}
          {late > 0 && <> <span className="late">{late} overdue.</span></>}
        </p>
      </div>
      <TodayPlanner
        today={today}
        queue={plan.queue.map(slim)}
        scheduled={plan.scheduled.map(slim)}
        worked={workedOn(items, today, cfg.timezone)}
        apple={apple.events}
        appleError={apple.error}
        appleOn={appleConfigured(cfg)}
        tz={cfg.timezone}
      />
    </>
  );
}

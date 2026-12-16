// Demo mode (HQ_DEMO=1): sample data and no sign-in, for a public preview of the app.
// Nothing is ever written: every GitHub call throws in demo mode.
import { dateIn, plusDays, mondayOf } from "./core";
import { sprintTitle } from "./config";

export const DEMO = process.env.HQ_DEMO === "1";

export function demoData(cfg) {
  const t = dateIn(cfg.timezone || "UTC");
  const mon = mondayOf(t);
  const its = [-2, -1, 0, 1, 2, 3].map((w) => {
    const s = plusDays(mon, w * 7);
    return { id: `it${w}`, title: sprintTitle(s), startDate: s, duration: 7 };
  });
  const sp = (w) => its[w + 2];
  const yesterday = `${plusDays(t, -1)}T09:00:00Z`;
  const mk = (n, title, area, status, due, extra = {}) => ({
    id: `I${n}`, issueId: `X${n}`, number: n, title, url: null, done: status === "Done", closedAt: status === "Done" ? yesterday : null,
    labels: [`area:${area}`], area, status, priority: "P2", start: null, due, estimate: null, spent: null, sprint: null, meta: {}, ...extra,
  });
  const items = [
    mk(41, "Draft the Q1 project proposal", "work", "In progress", plusDays(mon, 3), { sprint: sp(0), estimate: 3, spent: 1.5, start: plusDays(mon, 1), meta: { log: { [plusDays(t, -1)]: 1.5 } } }),
    mk(42, "Review pull requests for the data pipeline", "work", "Todo", t, { sprint: sp(0), estimate: 2, priority: "P1", meta: { time: "14:00", duration_min: 90 } }),
    mk(51, "Team stand-up", "work", "Todo", t, { sprint: sp(0), estimate: 0.25, meta: { time: "10:00", duration_min: 15 } }),
    mk(43, "Send the weekly status update", "work", "Done", plusDays(mon, 1), { sprint: sp(0), estimate: 0.5 }),
    mk(44, "Statistics problem set 6", "study", "Todo", plusDays(mon, 2), { sprint: sp(0), estimate: 3, priority: "P0" }),
    mk(45, "Read chapter 9 and take notes", "study", "In review", plusDays(mon, 5), { sprint: sp(0), estimate: 1.5 }),
    mk(46, "Final exam: Linear Algebra", "study", "Todo", plusDays(mon, 16), { sprint: sp(2), start: plusDays(mon, 7), priority: "P1" }),
    mk(47, "Book a dentist appointment", "life", "Todo", plusDays(mon, -3), { sprint: sp(-1), priority: "P1" }),
    mk(48, "Run 5 km", "life", "Todo", t, { sprint: sp(0), estimate: 0.5, meta: { time: "07:30", duration_min: 40 } }),
    mk(49, "Plan the weekend trip", "life", "Todo", null),
    mk(50, "Submit the reimbursement form", "work", "Done", plusDays(mon, -2), { sprint: sp(-1), estimate: 1 }),
  ];
  return { project: { id: "P", url: null, fields: {}, iterations: its }, items };
}

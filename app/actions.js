"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireSession, WRITE_COOKIE, LOCAL, lastWrite } from "@/lib/session";
import { loadConfig } from "@/lib/repo-config";
import * as hq from "@/lib/hq";
import { parseTasks, MAX_TEXT } from "@/lib/gemini";
import { parseHours, validateDraft, normDate, normTime } from "@/lib/core";

// Every action checks the session, validates its input and returns {error} instead of throwing,
// so a failed change shows a message next to the control instead of replacing the page.

/** { token, cfg } for the signed-in user. Throws (→ {error}) when the board isn't set up. */
async function need() {
  const s = await requireSession();
  const c = await loadConfig(s.token, s.login);
  if (c.state !== "ready") throw new Error("Finish setting up HQ first (open /setup).");
  return { token: s.token, cfg: c.cfg };
}

async function wrote({ token }) {
  hq.invalidate(token);
  (await cookies()).set(WRITE_COOKIE, String(Date.now()), { httpOnly: true, secure: !LOCAL, sameSite: "lax", path: "/", maxAge: 3600 }); // not "secure" on the Mac: it runs on plain http://localhost
  for (const p of ["/", "/today", "/roadmap", "/calendar", "/sprint"]) revalidatePath(p);
}

const fail = (e) => {
  if (String(e?.digest || "").startsWith("NEXT_REDIRECT")) throw e; // a redirect to /login, not an error
  return { error: e?.message || String(e) };
};
const ID = /^[A-Za-z0-9_\-=]{1,100}$/; // GitHub node ids and iteration ids

export async function parseAction(text) {
  const t = String(text || "").trim();
  if (!t) return { drafts: [] };
  if (t.length > MAX_TEXT) return { error: `That's too long for one go (${MAX_TEXT} characters max).` };
  try {
    const ctx = await need();
    const { project, items } = await hq.loadAll(ctx, await lastWrite());
    return await parseTasks(ctx.cfg, t, { items, iterations: project.iterations });
  } catch (e) {
    return fail(e);
  }
}

/**
 * Applies reviewed changes to existing tasks: [{id, number, to: {status, due, time, estimate, priority, sprint}}].
 * Everything is checked again against the board, so a stale or edited request can't write nonsense.
 * Returns {changed: [numbers]} or {error, changed}.
 */
export async function changeAction(changes) {
  if (!Array.isArray(changes) || !changes.length) return { error: "Nothing to change." };
  if (changes.length > 20) return { error: "Change at most 20 tasks at once." };
  const changed = [];
  let ctx;
  try {
    ctx = await need();
    const { cfg } = ctx;
    const { project, items } = await hq.loadAll(ctx, await lastWrite());
    const today = hq.todayISO(cfg);
    const plan = changes.map((c) => {
      const it = items.find((x) => x.id === c?.id && x.number === c?.number);
      if (!it) throw new Error(`#${c?.number ?? "?"} isn't on the board any more.`);
      const to = c.to || {};
      const v = {};
      if (to.status != null) { if (!cfg.statuses.includes(to.status)) throw new Error(`#${it.number}: unknown status.`); v.status = to.status; }
      if (to.due != null && to.due !== "") { v.due = normDate(to.due); if (!v.due) throw new Error(`#${it.number}: "${to.due}" isn't a date.`); }
      if (to.time != null && to.time !== "") { v.time = normTime(to.time); if (!v.time) throw new Error(`#${it.number}: "${to.time}" isn't a time.`); }
      if (to.estimate != null) { v.estimate = parseHours(to.estimate); if (!(v.estimate > 0)) throw new Error(`#${it.number}: bad estimate.`); }
      if (to.priority != null) { if (!cfg.priorities.includes(to.priority)) throw new Error(`#${it.number}: unknown priority.`); v.priority = to.priority; }
      if (to.sprint != null) {
        const id = to.sprint.id ?? "";
        if (id && !project.iterations.some((x) => x.id === id)) throw new Error(`#${it.number}: that sprint doesn't exist.`);
        v.sprint = id;
      }
      return { it, v };
    });
    for (const { it, v } of plan) {
      if (v.status) await hq.setStatus(ctx, it.id, it.number, v.status);
      if (v.estimate) await hq.setEstimate(ctx, it.id, v.estimate, it.number);
      if (v.priority) await hq.setPriority(ctx, it.id, v.priority);
      if (v.time) await hq.schedule(ctx, it, { due: v.due || it.due || today, time: v.time });
      else if (v.due) await hq.setDue(ctx, it.id, v.due);
      if (v.sprint != null) await hq.setSprint(ctx, it.id, v.sprint || null); // after the due date, which may pick a sprint
      changed.push(it.number);
    }
    return { changed };
  } catch (e) {
    return { changed, ...fail(e) };
  } finally {
    if (changed.length) await wrote(ctx);
  }
}

export async function addAction(drafts) {
  if (!Array.isArray(drafts) || drafts.length === 0) return { error: "Nothing to add." };
  if (drafts.length > 20) return { error: "Add at most 20 tasks at once." };
  let clean, ctx;
  try {
    ctx = await need();
    clean = drafts.map((d) => validateDraft(d, ctx.cfg));
  } catch (e) {
    return fail(e);
  }
  const added = [];
  try {
    for (const d of clean) added.push(await hq.addTask(ctx, d, { refresh: false }));
    return { added };
  } catch (e) {
    return { added, ...fail(e) };
  } finally {
    if (added.length) {
      await hq.refreshCalendar(ctx); // once for the whole batch
      await wrote(ctx);
    }
  }
}

export async function statusAction(itemId, number, status) {
  if (!ID.test(itemId || "")) return { error: "Unknown task." };
  if (number != null && !(Number.isInteger(number) && number > 0)) return { error: "Bad issue number." };
  try {
    const ctx = await need();
    if (!ctx.cfg.statuses.includes(status)) return { error: `Status must be one of ${ctx.cfg.statuses.join(", ")}.` };
    await hq.setStatus(ctx, itemId, number, status);
    await wrote(ctx);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function estimateAction(itemId, hours, number = null) {
  if (!ID.test(itemId || "")) return { error: "Unknown task." };
  if (number != null && !(Number.isInteger(number) && number > 0)) return { error: "Bad issue number." };
  try {
    const h = parseHours(hours);
    const ctx = await need();
    await hq.setEstimate(ctx, itemId, h, number);
    await wrote(ctx);
    return { ok: true, hours: h };
  } catch (e) {
    return fail(e);
  }
}

export async function sprintAction(itemId, iterationId) {
  if (!ID.test(itemId || "")) return { error: "Unknown task." };
  if (iterationId && !ID.test(iterationId)) return { error: "Unknown sprint." };
  try {
    const ctx = await need();
    await hq.setSprint(ctx, itemId, iterationId || null);
    await wrote(ctx);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Several tasks into one sprint (the sprint suggestions). Returns {moved} or {error, moved}. */
export async function sprintManyAction(itemIds, iterationId) {
  if (!Array.isArray(itemIds) || !itemIds.length || itemIds.length > 20 || !itemIds.every((id) => ID.test(id || ""))) return { error: "Pick 1 to 20 tasks." };
  if (!ID.test(iterationId || "")) return { error: "Unknown sprint." };
  let moved = 0;
  let ctx;
  try {
    ctx = await need();
    for (const id of itemIds) { await hq.setSprint(ctx, id, iterationId); moved++; }
    return { moved };
  } catch (e) {
    return { moved, ...fail(e) };
  } finally {
    if (moved) await wrote(ctx);
  }
}

export async function dueAction(itemId, due) {
  if (!ID.test(itemId || "")) return { error: "Unknown task." };
  const d = due ? normDate(due) : "";
  if (due && !d) return { error: `"${due}" isn't a valid date.` };
  try {
    const ctx = await need();
    await hq.setDue(ctx, itemId, d);
    await wrote(ctx);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ time tracking + Today planner
async function freshItem(ctx, itemId) {
  if (!ID.test(itemId || "")) throw new Error("Unknown task.");
  // The board as of your last change (cached up to 20 s, never older than your own edits). Timer and metadata
  // changes re-read the issue itself before writing, so this only has to find the task.
  const { items } = await hq.loadAll(ctx, await lastWrite());
  const item = items.find((i) => i.id === itemId);
  if (!item) throw new Error("That task is no longer on the board.");
  return { item, items };
}

/** When the button was pressed, from the browser; the server's own clock if that's missing or more than 2 minutes off. */
function clickTime(at) {
  const t = Number(at);
  const now = Date.now();
  return Number.isFinite(t) && Math.abs(now - t) < 120_000 ? Math.min(t, now) : now;
}

export async function timerAction(itemId, run, at = null) {
  try {
    const ctx = await need();
    const { item, items } = await freshItem(ctx, itemId);
    let out = { ok: true };
    const when = clickTime(at);
    if (run) await hq.startTimer(ctx, item, items.filter((i) => i.meta?.timer), when);
    else out = { ok: true, ...(await hq.stopTimerFor(ctx, item, null, when)) }; // reads the issue itself: the cached board may not know the timer yet
    if (!run) await hq.refreshCalendar(ctx); // the worked session shows in the calendar feeds
    await wrote(ctx);
    return out;
  } catch (e) {
    return fail(e);
  }
}

export async function addTimeAction(itemId, hoursText) {
  const h = Number(hoursText);
  if (!Number.isFinite(h) || h === 0 || Math.abs(h) > 16) return { error: "Enter hours between -16 and 16, e.g. 1.5." };
  try {
    const ctx = await need();
    const { item } = await freshItem(ctx, itemId);
    await hq.addTime(ctx, item, Math.round(h * 4) / 4);
    await wrote(ctx);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function scheduleAction(itemId, { due, time, durationMin, estimateH } = {}) {
  const d = due ? normDate(due) : "";
  if (due && !d) return { error: `"${due}" isn't a valid date.` };
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: `"${time}" isn't a valid time.` };
  const dur = durationMin == null ? null : Number(durationMin);
  if (dur != null && !(Number.isInteger(dur) && (dur === 0 || (dur >= 15 && dur <= 720)))) return { error: "Length must be 15 minutes to 12 hours." };
  const est = estimateH == null ? null : Number(estimateH);
  if (est != null && !(est > 0 && est <= 10 && Number.isInteger(est * 4))) return { error: "Length must be 15 minutes to 10 hours, in quarter hours." };
  try {
    const ctx = await need();
    const { item } = await freshItem(ctx, itemId);
    await hq.schedule(ctx, item, { due: d, time: time || "", durationMin: dur, estimateH: est });
    await wrote(ctx);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

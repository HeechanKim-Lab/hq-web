"use server";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { loadConfig, writeConfig } from "@/lib/repo-config";
import { setupBoard } from "@/lib/setup";
import { allowedFeed } from "@/lib/apple";
import { repoFor } from "@/lib/config";
import { invalidate } from "@/lib/hq";

async function ready() {
  const s = await requireSession();
  if (s.demo) throw new Error("This is a demo: settings aren't saved.");
  const c = await loadConfig(s.token, s.login);
  if (c.state !== "ready") throw new Error("Finish setup first.");
  return { s, c };
}

const validTz = (tz) => {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
};

/** Time zone, week start, WIP limit and linked calendars → hq.config.json. */
export async function saveSettings(_prev, form) {
  try {
    const { s, c } = await ready();
    const tz = String(form.get("timezone") || "").trim();
    if (!validTz(tz)) return { error: `"${tz}" isn't a time zone name. Use one like Asia/Seoul.` };
    const links = String(form.get("calendars") || "").split(/\s+/).map((x) => x.trim()).filter(Boolean);
    if (links.length > 10) return { error: "Link at most 10 calendars." };
    const bad = links.filter((u) => !allowedFeed(u));
    if (bad.length) return { error: `HQ can only read Apple (iCloud), Google Calendar and Outlook links. Not: ${bad[0].slice(0, 60)}` };
    const wipText = String(form.get("wip") || "").trim();
    const wipN = wipText === "" ? null : Number(wipText);
    if (wipN != null && !(Number.isInteger(wipN) && wipN >= 1 && wipN <= 50)) return { error: "The in-progress limit must be a whole number from 1 to 50, or empty." };
    const doing = c.cfg.status_roles.doing;
    await writeConfig(s.token, c.repo, (raw) => {
      const next = { ...raw, timezone: tz, week_start: form.get("week_start") === "1" ? 1 : 0, apple_calendars: links };
      const w = { ...(raw.wip_limits && typeof raw.wip_limits === "object" ? raw.wip_limits : {}) };
      // A per-area limit (an object) is left as it is: it can only be edited in the file.
      if (typeof w[doing] !== "object") {
        if (wipN == null) delete w[doing];
        else w[doing] = wipN;
      }
      next.wip_limits = w;
      return next;
    }, "HQ: settings");
    invalidate(s.token);
    for (const p of ["/", "/today", "/calendar", "/sprint", "/roadmap", "/settings"]) revalidatePath(p);
    return { ok: true };
  } catch (e) {
    return { error: e?.message || String(e) };
  }
}

/** Re-run setup on an existing board: adds whatever fields or labels are missing. */
export async function repairBoard() {
  try {
    const { s } = await ready();
    const out = await setupBoard(s.token, s.login, repoFor(s.login), null);
    invalidate(s.token);
    return out;
  } catch (e) {
    return { error: e?.message || String(e) };
  }
}

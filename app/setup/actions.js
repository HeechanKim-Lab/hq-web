"use server";
import { requireSession } from "@/lib/session";
import { repoFor } from "@/lib/config";
import { setupBoard, areasFromForm } from "@/lib/setup";
import { invalidate } from "@/lib/hq";

const validTz = (tz) => {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
};

/** Form → a ready board. Returns {log, url} or {error}. */
export async function setupAction(_prev, form) {
  const s = await requireSession();
  if (s.demo) return { error: "This is a demo: nothing is set up." };
  try {
    const rows = [];
    for (let i = 0; i < 8; i++) {
      if (!form.has(`area_name_${i}`)) break;
      rows.push({ name: form.get(`area_name_${i}`), color: form.get(`area_color_${i}`), description: form.get(`area_desc_${i}`) });
    }
    const tz = String(form.get("timezone") || "UTC").trim();
    if (!validTz(tz)) return { error: `"${tz}" isn't a time zone name. Use one like Asia/Seoul or America/New_York.` };
    const fresh = rows.length
      ? { areas: areasFromForm(rows), timezone: tz, week_start: form.get("week_start") === "1" ? 1 : 0 }
      : null;
    const out = await setupBoard(s.token, s.login, repoFor(s.login), fresh);
    invalidate(s.token);
    return out;
  } catch (e) {
    return { error: e?.message || String(e) };
  }
}

import { feedSetup, keyMatches, feedLogin } from "@/lib/feed-owner";
import { loadConfig } from "@/lib/repo-config";
import { loadAll, todayISO } from "@/lib/hq";
import { buildIcs, feedFile } from "@/lib/feeds";

export const dynamic = "force-dynamic";

const notFound = () => new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain" } });

// GET /feed/<CALENDAR_KEY>/hq-<area>.ics: one area's tasks for Apple Calendar, Google Calendar, Outlook…
export async function GET(_req, { params }) {
  const own = feedSetup();
  const { key, file } = await params;
  if (!own || !keyMatches(key, own.key) || !/^[a-z0-9-]{1,60}\.ics$/.test(file)) return notFound();
  try {
    const login = await feedLogin(own.token);
    const c = await loadConfig(own.token, login);
    if (c.state !== "ready") return notFound();
    const cfg = c.cfg;
    const area = Object.keys(cfg.areas).find((k) => feedFile(cfg, k) === file);
    if (!area) return notFound();
    const { items } = await loadAll({ token: own.token, cfg });
    return new Response(buildIcs(items, cfg, area, { today: todayISO(cfg) }), {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "private, max-age=300",
        "Content-Disposition": `inline; filename="${file}"`,
      },
    });
  } catch (e) {
    console.error("feed failed:", e.message);
    return new Response("The board couldn't be read right now.\n", { status: 503, headers: { "Content-Type": "text/plain", "Retry-After": "300" } });
  }
}

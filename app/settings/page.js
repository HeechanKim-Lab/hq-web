import { headers } from "next/headers";
import { loadCtx } from "@/lib/load";
import { feedSetup, feedLogin } from "@/lib/feed-owner";
import { feedFile } from "@/lib/feeds";
import { geminiConfigured } from "@/lib/gemini";
import { Tape } from "@/components/ui";
import { SettingsForm, RepairButton, CopyField } from "./SettingsForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function Settings() {
  const { session, cfg } = await loadCtx();
  const doing = cfg.status_roles.doing;
  const wip = cfg.wip_limits?.[doing];
  const repoUrl = `https://github.com/${cfg.owner}/${cfg.repo}`;

  // Calendar feeds: only for the owner of the server's CALENDAR_TOKEN.
  const own = feedSetup();
  let feedsFor = null;
  if (own) feedsFor = await feedLogin(own.token).catch(() => null);
  const mine = feedsFor && feedsFor.toLowerCase() === session.login.toLowerCase();
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") || (session.local ? "http" : "https")}://${h.get("host")}`;

  return (
    <div className="setup">
      <div className="page-head">
        <h1>Settings</h1>
        <p className="lede">
          Your board lives in <a href={repoUrl} target="_blank" rel="noreferrer">{cfg.owner}/{cfg.repo}</a>.
          Everything here is saved in its <a href={`${repoUrl}/blob/HEAD/hq.config.json`} target="_blank" rel="noreferrer">hq.config.json</a>.
        </p>
      </div>

      <SettingsForm timezone={cfg.timezone} weekStart={cfg.week_start} wip={typeof wip === "number" ? wip : null}
        wipPerArea={wip != null && typeof wip === "object"} calendars={cfg.apple_calendars} />

      <section className="panel">
        <h2>Subscribe in your calendar</h2>
        {mine ? (
          <>
            <p>One feed per area, so each gets its own colour. In Apple Calendar: <i>File → New Calendar Subscription</i>, paste a link, set auto-refresh to every hour. Google Calendar: <i>Other calendars → From URL</i>. Keep these links private: they show your tasks to anyone who has them.</p>
            <ul className="feed-list">
              {Object.keys(cfg.areas).map((k) => (
                <li key={k}><Tape area={k} small /><CopyField label={`${cfg.areas[k].option} feed`} value={`${origin}/feed/${own.key}/${feedFile(cfg, k)}`} /></li>
              ))}
            </ul>
          </>
        ) : cfg.calendar?.gist_id ? (
          <p>Your feeds are published by the hq command-line tool to a secret gist (see its README).</p>
        ) : (
          <p>
            Calendar feeds need two settings on the server: <code>CALENDAR_TOKEN</code> (a GitHub token that can read your board)
            and <code>CALENDAR_KEY</code> (a long random secret). The README explains how. {own && feedsFor && <>Right now they belong to <b>{feedsFor}</b>, not you.</>}
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Board</h2>
        <p>Areas, statuses and sprint length are set in <code>hq.config.json</code>. After changing them, or if a field went missing on GitHub, repair the board: HQ adds what&apos;s missing and never deletes anything.</p>
        <RepairButton />
      </section>

      <section className="panel">
        <h2>AI</h2>
        <p>{geminiConfigured()
          ? "The task box uses Gemini to turn notes into tasks: several tasks at once, dates and times in plain words, in any language."
          : "The task box adds one task per message. To let it understand notes with several tasks, dates and times in plain words, the server owner adds a GEMINI_API_KEY."}</p>
      </section>
    </div>
  );
}

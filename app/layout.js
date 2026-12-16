import "./globals.css";
import { Suspense } from "react";
import Link from "next/link";
import { getSession } from "@/lib/session";
import { loadConfig } from "@/lib/repo-config";
import { areaCss } from "@/lib/config";
import { isoWeek, dateIn } from "@/lib/core";
import { geminiConfigured } from "@/lib/gemini";
import { AreasProvider } from "@/components/Areas";
import PromptBox from "@/components/PromptBox";
import NavLinks from "@/components/NavLinks";
import NavProgress from "@/components/NavProgress";

export const metadata = {
  title: { default: "HQ", template: "%s · HQ" },
  description: "Tasks, sprints and calendar on top of GitHub Projects",
  robots: { index: false, follow: false }, // personal app: keep it out of search engines
};

export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eef2f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1513" },
  ],
};

export default async function RootLayout({ children }) {
  const s = await getSession();
  // The user's settings (areas, time zone). Before setup, or if GitHub can't be reached, the header still renders.
  const c = s ? await loadConfig(s.token, s.login).catch(() => null) : null;
  const cfg = c?.state === "ready" ? c.cfg : null;
  const today = dateIn(cfg?.timezone || "UTC");
  const areas = cfg ? Object.fromEntries(Object.entries(cfg.areas).map(([k, a]) => [k, { option: a.option, color: a.color }])) : {};
  const d = new Date(`${today}T12:00:00Z`);
  const fmt = (o) => d.toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
  const dateText = fmt({ weekday: "long", month: "long", day: "numeric" });
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
      </head>
      <body>
        {cfg && <style>{areaCss(cfg.areas)}</style>}
        <a href="#main" className="skip">Skip to content</a>
        <Suspense fallback={null}><NavProgress /></Suspense>
        <AreasProvider areas={areas}>
        {s && (
          <header className="top">
            <div className="bar">
              <Link href="/" className="brand" aria-label="HQ home">HQ</Link>
              <div className="masthead" aria-label={dateText}>
                <span className="md-num" aria-hidden="true">{d.getUTCDate()}</span>
                <span className="md-text" aria-hidden="true">
                  <b>{fmt({ weekday: "long" })}</b>
                  <span>{fmt({ month: "long", year: "numeric" })}</span>
                </span>
                <Link href="/sprint" className="week-tape" title="This week's sprint">Week {isoWeek(today)}</Link>
              </div>
              {cfg ? <NavLinks /> : <span />}
              {cfg && !s.demo && (
                <Link href="/settings" className="gear" aria-label="Settings" title="Settings">
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4L10.6 6a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1l.3 2.6h4l.4-2.6a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>
                </Link>
              )}
              {s.demo ? (
                <span className="who demo-pill" title="Sample data. Nothing you change is saved.">Demo</span>
              ) : s.local ? (
                <span className="who" title="Running on this Mac with your own GitHub token">{s.login}</span>
              ) : (
                <form action="/api/auth/logout" method="post" className="who">
                  <span>{s.login}</span>
                  <button className="btn quiet small">Sign out</button>
                </form>
              )}
            </div>
          </header>
        )}
        <main id="main" className={s && cfg ? "with-dock" : ""}>{children}</main>
        {s && cfg && <PromptBox areas={Object.entries(areas).map(([k, a]) => [k, a.option])} ai={geminiConfigured()} />}
        </AreasProvider>
      </body>
    </html>
  );
}

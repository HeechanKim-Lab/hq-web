import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";
import { loadConfig } from "@/lib/repo-config";
import SetupForm from "./SetupForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up" };

export default async function Setup() {
  const s = await requireSession();
  const c = await loadConfig(s.token, s.login);
  if (c.state === "ready") redirect("/today");
  const name = `${c.repo.owner}/${c.repo.repo}`;
  const fileUrl = `https://github.com/${name}/blob/${c.repo.branch || "main"}/hq.config.json`;
  return (
    <div className="setup">
      <div className="page-head">
        <h1>Welcome to HQ</h1>
        <p className="lede">
          {c.state === "no-repo" && <>Let&apos;s make your board. It lives in your own GitHub account, in <code>{name}</code>.</>}
          {c.state === "no-config" && <>Your repository <code>{name}</code> is there. Pick your areas and HQ will set up the board in it.</>}
          {c.state === "no-project" && <>Found your settings in <code>{name}</code>. One step left: the project board.</>}
          {c.state === "bad-config" && <>HQ couldn&apos;t read the settings in <code>{name}</code>.</>}
        </p>
      </div>
      {c.state === "bad-config" ? (
        <section className="panel">
          <p className="error" role="alert">{c.error}</p>
          <p>Fix the file on GitHub, then reload this page: <a href={fileUrl} target="_blank" rel="noreferrer">hq.config.json</a></p>
        </section>
      ) : (
        <SetupForm fresh={c.state === "no-repo" || c.state === "no-config"} repoName={name} willCreateRepo={c.state === "no-repo"} />
      )}
    </div>
  );
}

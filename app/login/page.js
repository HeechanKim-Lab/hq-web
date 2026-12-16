import { redirect } from "next/navigation";
import { getSession, LOCAL } from "@/lib/session";

export const metadata = { title: "Sign in" };

const tape = (name) => ({ "--c": `var(--c-${name})`, "--t": `color-mix(in srgb, var(--c-${name}) 14%, var(--surface))` });

export default async function Login({ searchParams }) {
  if (await getSession()) redirect("/");
  const { error } = await searchParams;
  return (
    <div className="login">
      <p className="login-mark" aria-hidden="true">
        <span className="tape" style={tape("blue")}>Work</span>
        <span className="tape" style={tape("purple")}>Study</span>
        <span className="tape" style={tape("green")}>Life</span>
      </p>
      <h1>HQ</h1>
      <p className="login-lede">Plan your day and your week on top of GitHub Projects: a board, weekly sprints, a calendar and a time tracker. Your tasks stay in a private repository of your own.</p>
      {LOCAL ? (
        <p className="muted">This local app only answers at <code>http://localhost</code>. Open it from there.</p>
      ) : (
        <>
          {error && <p className="error" role="alert">{error}</p>}
          <a className="btn primary" href="/api/auth/login">Sign in with GitHub</a>
          <p className="muted small login-fine">
            GitHub will ask for access to your repositories and projects: HQ keeps tasks as issues in a private
            repository (<code>hq</code> by default) and its board as a GitHub Project. Your sign-in is kept only in an
            encrypted cookie in this browser.
          </p>
        </>
      )}
    </div>
  );
}

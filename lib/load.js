import "server-only";
import { redirect } from "next/navigation";
import { requireSession, lastWrite } from "./session";
import { loadConfig } from "./repo-config";
import { loadAll } from "./hq";

const expired = (e, session) => e?.status === 401 && !session.local;

/** Session + the user's config. Not set up yet → /setup. A revoked GitHub token → sign in again. */
export async function loadCtx() {
  const session = await requireSession();
  let c;
  try {
    c = await loadConfig(session.token, session.login);
  } catch (e) {
    if (expired(e, session)) redirect("/api/auth/logout?expired=1");
    throw e;
  }
  if (c.state !== "ready") redirect("/setup");
  return { session, cfg: c.cfg, ctx: { token: session.token, cfg: c.cfg } };
}

/** What every board page needs: the session, the config and the board. */
export async function loadBoard() {
  const base = await loadCtx();
  try {
    return { ...base, ...(await loadAll(base.ctx, await lastWrite())) };
  } catch (e) {
    if (expired(e, base.session)) redirect("/api/auth/logout?expired=1");
    throw e;
  }
}

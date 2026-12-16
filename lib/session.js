import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO } from "./demo";

const COOKIE = "hq_session";
const MAX_AGE = 60 * 60 * 24 * 30; // 30 days

function key() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET is missing or shorter than 16 characters.");
  return createHash("sha256").update(s).digest();
}

export function seal(obj) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(JSON.stringify(obj), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function unseal(str) {
  try {
    const buf = Buffer.from(str, "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8"));
  } catch {
    return null;
  }
}

export const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: MAX_AGE };
export const SESSION_COOKIE = COOKIE;

/** Local mode (`npm run local` / the Mac app): no sign-in, the server uses your own token (HQ_TOKEN). Never on Vercel. */
export const LOCAL = process.env.HQ_LOCAL === "1" && !process.env.VERCEL;

// Mac mode has no sign-in, so it only answers requests addressed to this Mac by name. This blocks
// "DNS rebinding": a web page that points its own domain at 127.0.0.1 to reach your local HQ.
const LOCAL_HOSTS = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/** The signed-in session ({login, token, local?}) or null. */
export async function getSession() {
  if (DEMO) return { login: "demo", token: "", local: true, demo: true };
  if (LOCAL) {
    const host = (await headers()).get("host") || "";
    if (!LOCAL_HOSTS.test(host)) return null;
    if (!process.env.HQ_TOKEN) throw new Error("Local mode needs HQ_TOKEN (see README.md).");
    return { login: await localLogin(), token: process.env.HQ_TOKEN, local: true };
  }
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  const s = raw ? unseal(raw) : null;
  if (!s || !isAllowed(s.login)) return null;
  return s;
}

/**
 * ALLOWED_LOGIN: who may sign in. One GitHub login, several separated by commas, or "*" for anyone
 * (each person then works in their own repo with their own GitHub sign-in; the server stores nothing).
 */
export function isAllowed(login, env = process.env) {
  const list = String(env.ALLOWED_LOGIN || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!login || !list.length) return false;
  return list.includes("*") || list.includes(String(login).toLowerCase());
}

// Local mode: the GitHub login that owns HQ_TOKEN, looked up once.
let who = null;
async function localLogin() {
  const first = String(process.env.ALLOWED_LOGIN || "").split(",")[0].trim();
  if (first && first !== "*") return first;
  who ||= fetch(`${process.env.HQ_GITHUB_API || "https://api.github.com"}/user`, {
    headers: { Authorization: `Bearer ${process.env.HQ_TOKEN}`, Accept: "application/vnd.github+json" },
  }).then((r) => r.json()).then((j) => j.login || "local").catch(() => { who = null; return "local"; });
  return who;
}

/** For pages and server actions: the session, or a redirect to /login. */
export async function requireSession() {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

/** Time of your last change through the app (see loadAll's cache). */
export const WRITE_COOKIE = "hq_w";
export async function lastWrite() {
  return Number((await cookies()).get(WRITE_COOKIE)?.value || 0) || 0;
}

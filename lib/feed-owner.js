import "server-only";
import { timingSafeEqual, createHash } from "node:crypto";
import { LOCAL } from "./session";

// Calendar apps fetch feeds without signing in, so the server reads the board with a token of its own:
// CALENDAR_TOKEN (or, in local mode, HQ_TOKEN). The feed URLs carry CALENDAR_KEY, a long random secret.
// Feeds are for the owner of that token, so on a shared server other people's boards have none.

export function feedSetup() {
  const token = process.env.CALENDAR_TOKEN || (LOCAL ? process.env.HQ_TOKEN : "");
  const key = process.env.CALENDAR_KEY || "";
  if (!token || key.length < 16) return null;
  return { token, key };
}

const h = (s) => createHash("sha256").update(String(s)).digest();
export const keyMatches = (given, key) => timingSafeEqual(h(given), h(key));

let owner = null; // the token's login, looked up once
export async function feedLogin(token) {
  owner ||= fetch(`${process.env.HQ_GITHUB_API || "https://api.github.com"}/user`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(10_000),
  }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`GitHub ${r.status}`)))).then((j) => j.login)
    .catch((e) => { owner = null; throw e; });
  return owner;
}

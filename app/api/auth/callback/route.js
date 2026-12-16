import { NextResponse } from "next/server";
import { seal, cookieOptions, SESSION_COOKIE, isAllowed } from "@/lib/session";

export async function GET(req) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = req.cookies.get("hq_oauth_state")?.value;
  const fail = (msg) => NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(msg)}`, url.origin));
  if (!code || !state || state !== expected) return fail("Sign-in expired. Try again.");

  const tok = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${url.origin}/api/auth/callback`,
    }),
  }).then((r) => r.json());
  if (!tok.access_token) return fail("GitHub didn't return a token.");

  const me = await fetch(`${process.env.HQ_GITHUB_API || "https://api.github.com"}/user`, {
    headers: { Authorization: `Bearer ${tok.access_token}`, Accept: "application/vnd.github+json" },
  }).then((r) => r.json());
  if (!isAllowed(me.login)) {
    return fail(`${me.login || "This account"} isn't allowed to sign in here (ALLOWED_LOGIN).`);
  }

  const res = NextResponse.redirect(new URL("/", url.origin));
  res.cookies.set(SESSION_COOKIE, seal({ login: me.login, token: tok.access_token }), cookieOptions);
  res.cookies.delete("hq_oauth_state");
  return res;
}

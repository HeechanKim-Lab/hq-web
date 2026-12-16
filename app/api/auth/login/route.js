import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";

// Scopes: repo (issues and hq.config.json in your private data repo; GitHub has no narrower scope for private
// repos with OAuth apps), project (the Projects v2 board), read:user (your login).
const SCOPES = "repo project read:user";

export async function GET(req) {
  const state = randomBytes(16).toString("hex");
  const origin = new URL(req.url).origin;
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", process.env.GITHUB_CLIENT_ID || "");
  url.searchParams.set("redirect_uri", `${origin}/api/auth/callback`);
  url.searchParams.set("scope", SCOPES);
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "false");
  const res = NextResponse.redirect(url);
  res.cookies.set("hq_oauth_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}

import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/session";

function out(req, error) {
  const url = new URL("/login", req.url);
  if (error) url.searchParams.set("error", error);
  const res = NextResponse.redirect(url, 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

// Sign out button.
export async function POST(req) {
  return out(req);
}

// Used when GitHub rejects the saved token (revoked, or the OAuth app was changed).
export async function GET(req) {
  const expired = new URL(req.url).searchParams.get("expired");
  return out(req, expired ? "GitHub no longer accepts your sign-in. Sign in again." : "");
}

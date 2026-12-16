import "server-only";
import { DEMO } from "./demo";

// Thin GitHub REST + GraphQL client. HQ_GITHUB_API only exists so the end-to-end tests can point
// the app at a fake GitHub.
const API = () => process.env.HQ_GITHUB_API || "https://api.github.com";
const TIMEOUT_MS = 20_000;

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const noAnswer = (e) => new GitHubError(`GitHub didn't answer (${e.name === "TimeoutError" ? "timed out" : e.message}).`, 0);

export async function gh(token, method, path, body) {
  if (DEMO) throw new Error("This is a demo: changes aren't saved.");
  const r = await fetch(`${API()}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((e) => { throw noAnswer(e); });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new GitHubError(`GitHub ${r.status}: ${j.message || r.statusText}`, r.status);
  }
  return r.status === 204 ? null : r.json();
}

export async function gql(token, query, variables = {}) {
  if (DEMO) throw new Error("This is a demo: changes aren't saved.");
  const r = await fetch(`${API()}/graphql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((e) => { throw noAnswer(e); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.data) {
    const why = j.errors?.map((e) => e.message).join("; ") || j.message || r.statusText;
    throw new GitHubError(`GitHub ${r.status}: ${why}${r.status === 401 ? " (token missing, expired or revoked)" : ""}`, r.status);
  }
  if (j.errors?.length) throw new GitHubError(`GitHub: ${j.errors.map((e) => e.message).join("; ")}`, 200);
  return j.data;
}

/** GraphQL root field for the repo owner: "user" or "organization". */
export const ownerField = (cfg) => (cfg.owner_type === "Organization" ? "organization" : "user");

import "server-only";
import { gh, GitHubError } from "./github";
import { normalizeConfig, repoFor, DEFAULTS } from "./config";
import { DEMO } from "./demo";

// Reads and writes hq.config.json in the user's data repo. Cached for a minute per token, and
// dropped whenever the app writes the file.
const FILE = "hq.config.json";
const TTL_MS = 60_000;
const cache = new Map(); // token -> { t, data: Promise }

export function forgetConfig(token) {
  cache.delete(token);
}

const decode = (b64) => Buffer.from(String(b64 || ""), "base64").toString("utf8");

/**
 * {state, cfg, repo, sha, error}
 * state: "ready" (config with a project), "no-repo", "no-config", "no-project" or "bad-config" (error says why).
 */
export async function loadConfig(token, login) {
  if (DEMO) return { state: "ready", cfg: normalizeConfig({ ...DEFAULTS, owner: "demo", repo: "hq", project_number: 1, timezone: process.env.HQ_DEMO_TZ || "UTC" }), repo: { owner: "demo", repo: "hq" } };
  const hit = cache.get(token);
  if (hit && Date.now() - hit.t < TTL_MS) return hit.data;
  const data = read(token, login);
  cache.set(token, { t: Date.now(), data });
  data.catch(() => cache.delete(token));
  return data;
}

async function read(token, login) {
  const where = repoFor(login);
  let info;
  try {
    info = await gh(token, "GET", `/repos/${where.owner}/${where.repo}`);
  } catch (e) {
    if (e.status === 404) return { state: "no-repo", repo: where };
    throw e;
  }
  const repo = { owner: info.owner.login, repo: info.name, private: info.private, ownerType: info.owner.type, nodeId: info.node_id, branch: info.default_branch };
  let file;
  try {
    file = await gh(token, "GET", `/repos/${repo.owner}/${repo.repo}/contents/${FILE}`);
  } catch (e) {
    if (e.status === 404) return { state: "no-config", repo };
    throw e;
  }
  let cfg;
  try {
    cfg = normalizeConfig(JSON.parse(decode(file.content)), { owner: repo.owner, repo: repo.repo });
  } catch (e) {
    return { state: "bad-config", repo, sha: file.sha, error: e instanceof SyntaxError ? `hq.config.json isn't valid JSON (${e.message}).` : e.message };
  }
  cfg.owner_type = repo.ownerType;
  return { state: Number.isInteger(cfg.project_number) ? "ready" : "no-project", cfg, repo, sha: file.sha };
}

/**
 * Writes hq.config.json. `edit(raw)` gets the file's current JSON (or {} when there's none) and returns the new JSON,
 * so keys this app doesn't know about (hq.py's) are kept. Retries once if the file changed in between.
 */
export async function writeConfig(token, repo, edit, message) {
  const path = `/repos/${repo.owner}/${repo.repo}/contents/${FILE}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw = {};
    let sha;
    try {
      const f = await gh(token, "GET", path);
      sha = f.sha;
      raw = JSON.parse(decode(f.content));
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const next = edit(structuredClone(raw));
    normalizeConfig(next, repo); // refuse to write a config the app couldn't read back
    const content = Buffer.from(`${JSON.stringify(next, null, 2)}\n`, "utf8").toString("base64");
    try {
      await gh(token, "PUT", path, { message, content, ...(sha ? { sha } : {}) });
      forgetConfig(token);
      return next;
    } catch (e) {
      if (!(e instanceof GitHubError) || (e.status !== 409 && e.status !== 422) || attempt) throw e;
    }
  }
}

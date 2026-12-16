// Local mode: runs the built app on this computer only (127.0.0.1), signed in as you with your own GitHub token.
// Token: HQ_TOKEN from the environment or .env.local, else `gh auth token` (GitHub CLI).
// Everything else (GEMINI_API_KEY, CALENDAR_KEY, …) comes from the same places.
import { existsSync, readFileSync } from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env };

for (const f of [join(web, ".env.local")]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
if (!env.HQ_TOKEN) {
  try {
    env.HQ_TOKEN = execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  } catch {}
}
if (!env.HQ_TOKEN) {
  console.error("No GitHub token. Put HQ_TOKEN=... in .env.local, or sign in to the GitHub CLI (`gh auth login`).");
  process.exit(1);
}
if (!env.GEMINI_API_KEY) console.warn("No GEMINI_API_KEY: the task box adds one task per message. Add the key to .env.local for AI parsing.");
if (!existsSync(join(web, ".next", "BUILD_ID"))) {
  console.error("Not built yet. Run `npm run build` first.");
  process.exit(1);
}

env.HQ_LOCAL = "1";
env.NODE_ENV = "production";
const port = env.PORT || "3000";
const next = join(web, "node_modules", "next", "dist", "bin", "next");
console.log(`HQ on http://localhost:${port} (this computer only)`);
const child = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", port], { cwd: web, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));

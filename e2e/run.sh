#!/bin/bash
# End-to-end tests: the production build against a fake GitHub, a fake Gemini and a fake calendar (e2e/mock.mjs).
# Needs: a build (`npm run build`), Python 3 with Playwright (`pip install playwright && playwright install chromium`).
# Nothing here talks to the real GitHub or Gemini.
set -uo pipefail
cd "$(dirname "$0")/.."

[ -f .next/BUILD_ID ] || npm run build

PIDS=()
cleanup() { kill "${PIDS[@]}" 2>/dev/null; }
trap cleanup EXIT

node e2e/mock.mjs 4010 > e2e/mock.log 2>&1 & PIDS+=($!)
COMMON="HQ_GITHUB_API=http://127.0.0.1:4010 HQ_APPLE_TEST_HOST=http://127.0.0.1:4010"

# Local mode (no sign-in, the server's own token) on :3200: ada's existing board, with Gemini and feeds.
env $COMMON HQ_TOKEN=test-token HQ_GEMINI_API=http://127.0.0.1:4010/gemini GEMINI_API_KEY=test-gemini \
  ALLOWED_LOGIN=ada PORT=3200 CALENDAR_KEY=feedkey-0123456789abcdef \
  APPLE_CALENDAR_ICS=http://127.0.0.1:4010/apple.ics \
  node scripts/local.mjs > e2e/local.log 2>&1 & PIDS+=($!)

# Hosted mode (GitHub sign-in, encrypted session cookie) on :3201: two users, no Gemini.
env $COMMON HQ_LOCAL= SESSION_SECRET=testsecret1234567890 ALLOWED_LOGIN="ada, bea" GITHUB_CLIENT_ID=x \
  CALENDAR_TOKEN=test-token CALENDAR_KEY=feedkey-0123456789abcdef NODE_ENV=production \
  node node_modules/next/dist/bin/next start -p 3201 -H 127.0.0.1 > e2e/cloud.log 2>&1 & PIDS+=($!)

# Demo mode on :3202
env HQ_DEMO=1 NODE_ENV=production node node_modules/next/dist/bin/next start -p 3202 -H 127.0.0.1 > e2e/demo.log 2>&1 & PIDS+=($!)

for port in 4010 3200 3201 3202; do
  for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 0.2; done
done

python3 e2e/run.py
